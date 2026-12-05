import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const releaseDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../src-tauri/target/release",
);
const artifacts = [
  "bla-bla-squad.exe",
  "bundle/nsis/Bla-Bla Squad_0.1.1_x64-setup.exe",
];

async function artifactPath(relativePath) {
  const absolutePath = resolve(releaseDir, relativePath);
  let metadata;

  try {
    metadata = await stat(absolutePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(
        `Release artifact not found: ${relativePath}\nExpected: ${absolutePath}`,
      );
    }
    throw error;
  }

  if (!metadata.isFile()) {
    throw new Error(`Release artifact is not a file: ${absolutePath}`);
  }

  return absolutePath;
}

async function sha256(absolutePath) {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(absolutePath)) {
    hash.update(chunk);
  }

  return hash.digest("hex");
}

const checksums = [];

for (const relativePath of artifacts) {
  const absolutePath = await artifactPath(relativePath);
  checksums.push(`${await sha256(absolutePath)}  ./${relativePath}`);
}

const outputPath = resolve(releaseDir, "SHA256SUMS.txt");
await writeFile(outputPath, `${checksums.join("\n")}\n`, "utf8");
console.log(`Wrote ${outputPath}`);
