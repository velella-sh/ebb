import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const fixtures = "conformance/fixtures/distribution";
const destination = process.argv[2] ?? fixtures;
const manifest = JSON.parse(await readFile(join(fixtures, "capture.json"), "utf8")) as {
  files: Record<string, { url: string; sha256: string }>;
  tampered: { file: string; source: string; offset: number; fromByte: number; toByte: number; sha256: string };
};

function assertDigest(name: string, bytes: Uint8Array, expected: string): void {
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== expected) throw new Error(`${name}: expected SHA-256 ${expected}, received ${digest}`);
}

const captures = new Map<string, Uint8Array>();
for (const [name, { url, sha256 }] of Object.entries(manifest.files)) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${name}: download returned HTTP ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  assertDigest(name, data, sha256);
  captures.set(name, data);
}

const { file, source, offset, fromByte, toByte, sha256 } = manifest.tampered;
const original = captures.get(source);
if (original?.[offset] !== fromByte) throw new Error(`${source}: unexpected source byte at ${offset}`);
const tampered = original.slice();
tampered[offset] = toByte;
assertDigest(file, tampered, sha256);
captures.set(file, tampered);

await mkdir(destination, { recursive: true });
for (const [name, data] of captures) {
  await writeFile(join(destination, name), data);
}
