// Builds an offline reconstruction delta between two signed data bundles.
// Usage: node dist/tools/release/build-data-delta.js --base <old.json> --target <new.json> --out <delta.json>

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createDataDelta,
  LARGE_DELTA_MEMORY_BYTES,
  MAX_DELTA_MEMORY_BYTES,
  MAX_DELTA_OUTPUT_BYTES,
  serializeDataDelta,
} from "../../src/data-update/delta.js";
import { sha256Hex } from "../../src/data-bundle.js";

function option(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

export async function main(argv: string[]): Promise<void> {
  const basePath = option(argv, "--base");
  const targetPath = option(argv, "--target");
  if (!basePath || !targetPath) throw new Error("--base <bundle> and --target <bundle> are required.");
  const signaturePath = option(argv, "--signature") ?? `${targetPath}.sigstore.json`;
  const [baseBytes, targetBytes, signatureBytes] = await Promise.all([
    readFile(basePath),
    readFile(targetPath),
    readFile(signaturePath),
  ]);
  const delta = createDataDelta(baseBytes, targetBytes, {
    signature: { name: basename(signaturePath), bytes: signatureBytes },
  });
  if (!delta) {
    // The reader limits stop daily deltas for good once bundles outgrow them, so say that louder than one big change.
    const bytes = baseBytes.byteLength + targetBytes.byteLength;
    process.stderr.write(
      bytes > LARGE_DELTA_MEMORY_BYTES || targetBytes.byteLength > MAX_DELTA_OUTPUT_BYTES
        ? `::warning::delta omitted: ${basename(targetPath)} and its base (${bytes} bytes) exceed the reader limits\n`
        : `delta omitted: compressed delta is not smaller than the full bundle for ${basename(targetPath)}\n`,
    );
    return;
  }
  let out = option(argv, "--out");
  if (baseBytes.byteLength + targetBytes.byteLength > MAX_DELTA_MEMORY_BYTES)
    out = out?.replace(/\.delta\.json$/u, ".delta-large.json");
  const text = serializeDataDelta(delta);
  if (out) {
    await mkdir(dirname(resolve(out)), { recursive: true });
    await writeFile(resolve(out), text);
  } else {
    process.stdout.write(text);
  }
  process.stderr.write(
    `data delta ${delta.manifest.target.version} (${delta.manifest.schemaVersion}): ${delta.manifest.operationCount} operations, copy ${delta.manifest.copyBytes} B, insert ${delta.manifest.insertBytes} B, sha256:${sha256Hex(text)}${out ? `, wrote ${resolve(out)}` : ""}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exit(1);
  });
}
