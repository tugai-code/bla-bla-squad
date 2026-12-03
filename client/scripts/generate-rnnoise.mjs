import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const clientRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const packageJson = require.resolve('@jitsi/rnnoise-wasm/package.json');
const packageRoot = dirname(packageJson);
const syncModule = await readFile(join(packageRoot, 'dist', 'rnnoise-sync.js'), 'utf8');
const processor = await readFile(join(clientRoot, 'audio', 'rnnoise-processor.js'), 'utf8');
const outputDirectory = join(clientRoot, 'public', 'generated');

await mkdir(outputDirectory, { recursive: true });
await writeFile(
  join(outputDirectory, 'rnnoise-worklet.js'),
  `${syncModule}\n\n${processor}\n`,
  'utf8',
);
