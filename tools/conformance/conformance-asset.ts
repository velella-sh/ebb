// Create the portable Ebb Lifecycle Format conformance release archive.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { buildScaleProfile } from "./conformance-scale.ts";

const BLOCK = 512;

function field(header: Buffer, offset: number, length: number, value: string): void {
  header.write(value, offset, length, "ascii");
}

function octal(header: Buffer, offset: number, length: number, value: number): void {
  field(header, offset, length, `${value.toString(8).padStart(length - 1, "0")}\0`);
}

export function tarEntry(name: string, data: Buffer): Buffer {
  if (Buffer.byteLength(name) > 100) throw new Error(`path too long for a plain tar header: ${name}`);
  const header = Buffer.alloc(BLOCK);
  field(header, 0, 100, name);
  octal(header, 100, 8, 0o644);
  octal(header, 108, 8, 0);
  octal(header, 116, 8, 0);
  octal(header, 124, 12, data.length);
  octal(header, 136, 12, 0);
  field(header, 148, 8, "        ");
  field(header, 156, 1, "0");
  field(header, 257, 6, "ustar\0");
  field(header, 263, 2, "00");
  octal(header, 329, 8, 0);
  octal(header, 337, 8, 0);
  let sum = 0;
  for (const byte of header) sum += byte;
  field(header, 148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
  const padding = Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK);
  return Buffer.concat([header, data, padding]);
}

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : entry.isFile() ? [path] : [];
  });
}

export function conformanceFiles(root: string): string[] {
  const schemas = join(root, "schemas/lifecycle");
  const files = [
    ...walk(join(root, "conformance")),
    ...readdirSync(schemas)
      .filter((name) => name.endsWith(".schema.json"))
      .map((name) => join(schemas, name)),
  ].filter((path) => statSync(path).isFile());
  return files.map((path) => relative(root, path).split("\\").join("/")).sort();
}

// The scale profile is built here from the seeded generator and is never committed.
export function scaleEntries(root: string): Buffer[] {
  const { registries, vectors } = buildScaleProfile(root);
  return [
    ...[...registries].map(([ecosystem, registry]) =>
      tarEntry(`conformance/profiles/scale/${ecosystem}.json`, Buffer.from(JSON.stringify(registry))),
    ),
    tarEntry("conformance/profiles/scale/vectors.json", Buffer.from(`${JSON.stringify(vectors, null, 1)}\n`)),
  ];
}

export function buildArchive(root: string, output: string, options: { scale?: boolean } = {}): string {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  mkdirSync(output, { recursive: true });
  const name = `ebb-conformance-${version}.tar.gz`;
  const archive = join(output, name);
  const entries = [
    ...conformanceFiles(root).map((path) => tarEntry(path, readFileSync(join(root, path)))),
    ...(options.scale === false ? [] : scaleEntries(root)),
  ];
  const tar = Buffer.concat([...entries, Buffer.alloc(BLOCK * 2)]);
  // Pad to a 10240-byte record, the tar default, so extractors see a conventional archive.
  const record = 20 * BLOCK;
  const padded = Buffer.concat([tar, Buffer.alloc((record - (tar.length % record)) % record)]);
  const bytes = gzipSync(padded, { level: 9 });
  bytes.writeUInt32LE(0, 4); // mtime
  bytes[8] = 2; // XFL: maximum compression
  bytes[9] = 255; // OS: unknown
  writeFileSync(archive, bytes);
  const checksum = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(`${archive}.sha256`, `${checksum}  ${name}\n`, "ascii");
  return archive;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [output, flag] = process.argv.slice(2);
  if (!output || (flag !== undefined && flag !== "--no-scale"))
    throw new Error("usage: conformance-asset <output-directory> [--no-scale]");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  buildArchive(root.endsWith("dist") ? resolve(root, "..") : root, output, { scale: flag !== "--no-scale" });
}
