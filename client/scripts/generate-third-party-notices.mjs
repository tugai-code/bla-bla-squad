import { spawnSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outputPath = join(repositoryRoot, 'THIRD_PARTY_NOTICES.md');
const rnnoiseCopyingUrl = 'https://raw.githubusercontent.com/xiph/rnnoise/master/COPYING';
const licenseFilePattern = /^(?:licen[sc]e|notice|copying|copyright)(?:$|[-_.])/i;
const npmLicenseOverrides = new Map([
  ['@jitsi/rnnoise-wasm', 'Apache-2.0; historical MIT notices'],
  ['xmlhttprequest-ssl', 'MIT (see license text)'],
]);

function normalizeText(text) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd();
}

function comparePackages(left, right) {
  return left.name.localeCompare(right.name) || left.version.localeCompare(right.version);
}

function resolveLockedDependency(lock, fromPath, dependencyName) {
  for (let basePath = fromPath; ; ) {
    const candidate = `${basePath ? `${basePath}/` : ''}node_modules/${dependencyName}`;
    if (lock.packages[candidate]) return candidate;
    if (!basePath) return null;

    const lastNodeModules = basePath.lastIndexOf('node_modules/');
    basePath = lastNodeModules === -1 ? '' : basePath.slice(0, lastNodeModules).replace(/\/$/, '');
  }
}

function productionNpmPackagePaths(lock) {
  const queue = Object.keys(lock.packages).filter((packagePath) => !packagePath.includes('node_modules/'));
  const visited = new Set();

  while (queue.length > 0) {
    const packagePath = queue.shift();
    if (visited.has(packagePath)) continue;
    visited.add(packagePath);

    const packageEntry = lock.packages[packagePath];
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      for (const dependencyName of Object.keys(packageEntry?.[field] ?? {})) {
        const dependencyPath = resolveLockedDependency(lock, packagePath, dependencyName);
        if (dependencyPath && !visited.has(dependencyPath)) queue.push(dependencyPath);
      }
    }
  }

  return [...visited].filter((packagePath) => {
    const packageEntry = lock.packages[packagePath];
    return packagePath.includes('node_modules/') && !packageEntry.link;
  });
}

async function licenseFiles(packageDirectory, declaredLicenseFile = null) {
  const entries = await readdir(packageDirectory, { withFileTypes: true });
  const files = entries
    .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && licenseFilePattern.test(entry.name))
    .map((entry) => ({ name: entry.name, path: join(packageDirectory, entry.name) }));

  if (declaredLicenseFile) {
    const declaredPath = resolve(packageDirectory, declaredLicenseFile);
    if (!files.some((file) => file.path === declaredPath)) {
      files.push({
        name: relative(packageDirectory, declaredPath).replaceAll('\\', '/'),
        path: declaredPath,
      });
    }
  }

  return files.sort((left, right) => left.name.localeCompare(right.name));
}

async function collectNpmPackages() {
  const lock = JSON.parse(await readFile(join(repositoryRoot, 'package-lock.json'), 'utf8'));
  const packages = [];

  for (const packagePath of productionNpmPackagePaths(lock)) {
    const locked = lock.packages[packagePath];
    const packageDirectory = join(repositoryRoot, packagePath);
    const manifest = JSON.parse(await readFile(join(packageDirectory, 'package.json'), 'utf8'));
    const name = manifest.name ?? packagePath.slice(packagePath.lastIndexOf('node_modules/') + 13);

    packages.push({
      ecosystem: 'npm',
      name,
      version: manifest.version ?? locked.version ?? 'unknown',
      license: npmLicenseOverrides.get(name) ?? manifest.license ?? locked.license ?? 'Not declared',
      directory: packageDirectory,
      files: await licenseFiles(packageDirectory),
      notices: [],
    });
  }

  return packages.sort(comparePackages);
}

function loadCargoMetadata() {
  const cargo = process.env.CARGO || 'cargo';
  const result = spawnSync(
    cargo,
    [
      'metadata',
      '--format-version',
      '1',
      '--manifest-path',
      join(repositoryRoot, 'client', 'src-tauri', 'Cargo.toml'),
    ],
    {
      cwd: repositoryRoot,
      env: process.env,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );

  if (result.error) {
    throw new Error(`Unable to run ${cargo}: ${result.error.message}`, { cause: result.error });
  }
  if (result.status !== 0) {
    throw new Error(`cargo metadata failed with exit code ${result.status}:\n${result.stderr}`);
  }

  return JSON.parse(result.stdout);
}

function nonDevCargoPackageIds(metadata) {
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const queue = [...metadata.workspace_default_members];
  const visited = new Set();

  while (queue.length > 0) {
    const packageId = queue.shift();
    if (visited.has(packageId)) continue;
    visited.add(packageId);

    const node = nodes.get(packageId);
    for (const dependency of node?.deps ?? []) {
      const isProductionDependency =
        dependency.dep_kinds.length === 0 || dependency.dep_kinds.some((kind) => kind.kind !== 'dev');
      if (isProductionDependency && !visited.has(dependency.pkg)) queue.push(dependency.pkg);
    }
  }

  return visited;
}

async function collectCargoPackages() {
  const metadata = loadCargoMetadata();
  const packageIds = nonDevCargoPackageIds(metadata);
  const packages = [];

  for (const manifest of metadata.packages) {
    if (!manifest.source || !packageIds.has(manifest.id)) continue;

    const directory = dirname(manifest.manifest_path);
    packages.push({
      ecosystem: 'cargo',
      name: manifest.name,
      version: manifest.version,
      license: manifest.license ?? 'Not declared',
      directory,
      files: await licenseFiles(directory, manifest.license_file),
      notices: [],
    });
  }

  return packages.sort(comparePackages);
}

async function fetchRnnoiseCopying() {
  const response = await fetch(rnnoiseCopyingUrl);
  if (!response.ok) {
    throw new Error(`Unable to download RNNoise COPYING: HTTP ${response.status} ${response.statusText}`);
  }

  const text = normalizeText(await response.text());
  if (!text.includes('Jean-Marc Valin') || !text.includes('Redistribution and use in source and binary forms')) {
    throw new Error(`Unexpected RNNoise COPYING content received from ${rnnoiseCopyingUrl}`);
  }
  return text;
}

async function readOptional(path) {
  try {
    return normalizeText(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function markdownText(value) {
  return String(value).replaceAll('|', '\\|');
}

function codeBlock(text) {
  const longestRun = Math.max(0, ...(text.match(/`{3,}/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(4, longestRun + 1));
  return `${fence}text\n${text}\n${fence}`;
}

const notices = [];
const noticesByText = new Map();

function addNotice(text, source) {
  let notice = noticesByText.get(text);
  if (!notice) {
    notice = { id: notices.length + 1, text, sources: [] };
    noticesByText.set(text, notice);
    notices.push(notice);
  }
  if (!notice.sources.includes(source)) notice.sources.push(source);
  return notice;
}

async function registerPackageNotices(pkg) {
  for (const file of pkg.files) {
    const text = normalizeText(await readFile(file.path, 'utf8'));
    const source = `${pkg.ecosystem}: ${pkg.name}@${pkg.version} — ${file.name}`;
    pkg.notices.push({ fileName: file.name, notice: addNotice(text, source) });
  }
}

function noticeLinks(entries) {
  if (entries.length === 0) return '—';
  return entries
    .map(({ fileName, notice }) => `[\`${markdownText(fileName)}\`](#notice-${notice.id})`)
    .join('<br>');
}

function packageTable(packages) {
  const rows = packages.map(
    (pkg) =>
      `| \`${markdownText(pkg.name)}\` | ${markdownText(pkg.version)} | ${markdownText(pkg.license)} | ${noticeLinks(pkg.notices)} |`,
  );
  return [
    '| Package | Version | Declared license | Installed license/notice files |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

const [npmPackages, cargoPackages, rnnoiseCopying, ubuntuFontLicense] = await Promise.all([
  collectNpmPackages(),
  collectCargoPackages(),
  fetchRnnoiseCopying(),
  readOptional(join(repositoryRoot, 'client', 'public', 'fonts', 'UBUNTU-LICENSE.txt')),
]);

const jitsiPackage = npmPackages.find((pkg) => pkg.name === '@jitsi/rnnoise-wasm');
if (!jitsiPackage) throw new Error('@jitsi/rnnoise-wasm is missing from the npm production dependency graph');

await registerPackageNotices(jitsiPackage);
const rnnoiseNotice = addNotice(rnnoiseCopying, 'RNNoise upstream — COPYING');
const ubuntuFontNotice = ubuntuFontLicense
  ? addNotice(ubuntuFontLicense, 'client/public/fonts/UBUNTU-LICENSE.txt')
  : null;

for (const pkg of npmPackages) {
  if (pkg !== jitsiPackage) await registerPackageNotices(pkg);
}
for (const pkg of cargoPackages) await registerPackageNotices(pkg);

const document = [];
document.push(
  '# Third-Party Notices',
  '',
  'Bla-Bla Squad is distributed under the MIT License in `LICENSE`. This document preserves license and attribution notices for third-party software and font assets included in the source distribution and Windows binary. It does not replace or modify the terms of any third-party license.',
  '',
  'This file is generated. From the repository root, run:',
  '',
  '```sh',
  'node client/scripts/generate-third-party-notices.mjs',
  '```',
  '',
  'The npm index covers installed production dependencies reachable from the workspaces, including installed optional and peer dependencies. The Cargo index covers non-dev registry dependencies resolved by `cargo metadata`, conservatively including build dependencies and all target platforms; not every listed crate is necessarily linked into every binary. Set the `CARGO` environment variable when `cargo` is not on `PATH`.',
  '',
  'License expressions are reproduced from package metadata. Alternative licenses joined by `OR` or `/` remain alternatives. License texts below are copied from the indicated installed files, with only line-ending and final-whitespace normalization; byte-identical texts are deduplicated and list every source. An em dash in an index means that the package did not ship a matching top-level license/notice file.',
  '',
  '## Bundled RNNoise and font components',
  '',
  `### @jitsi/rnnoise-wasm ${jitsiPackage.version}`,
  '',
  'The distribution includes the RNNoise WebAssembly module and `client/public/generated/rnnoise-worklet.js`, which incorporates this package. Its installed `LICENSE` contains Apache License 2.0 and historical MIT notices for ESTOS GmbH and BlueJimp SARL.',
  '',
  `License/notice files: ${noticeLinks(jitsiPackage.notices)}`,
  '',
  '### RNNoise upstream',
  '',
  '- Project: <https://github.com/xiph/rnnoise>',
  '- License: BSD-3-Clause',
  `- Upstream \`COPYING\`: [Notice ${rnnoiseNotice.id}](#notice-${rnnoiseNotice.id})`,
  `- Official source of the included text: <${rnnoiseCopyingUrl}>`,
  '',
);

if (ubuntuFontNotice) {
  document.push(
    '### Ubuntu Font Licence',
    '',
    'The Ubuntu font asset is accompanied by `client/public/fonts/UBUNTU-LICENSE.txt`.',
    '',
    `Full text: [Notice ${ubuntuFontNotice.id}](#notice-${ubuntuFontNotice.id})`,
    '',
  );
}

document.push(
  '## npm package index',
  '',
  packageTable(npmPackages),
  '',
  '## Cargo package index',
  '',
  packageTable(cargoPackages),
  '',
  '## Full license and notice texts',
  '',
);

for (const notice of notices) {
  document.push(`<a id="notice-${notice.id}"></a>`, '', `### Notice ${notice.id}`, '', 'Sources:', '');
  for (const source of notice.sources) document.push(`- ${markdownText(source)}`);
  document.push('', codeBlock(notice.text), '');
}

await writeFile(outputPath, `${document.join('\n').trimEnd()}\n`, 'utf8');

const packagesWithoutFiles = [...npmPackages, ...cargoPackages].filter((pkg) => pkg.files.length === 0).length;
console.log(
  `Wrote ${relative(repositoryRoot, outputPath)}: ${npmPackages.length} npm packages, ${cargoPackages.length} Cargo packages, ${notices.length} unique license texts.`,
);
console.log(`Packages without an installed top-level license/notice file: ${packagesWithoutFiles}.`);
console.log(`Ubuntu Font Licence: ${ubuntuFontNotice ? 'included' : 'file not present; skipped'}.`);
