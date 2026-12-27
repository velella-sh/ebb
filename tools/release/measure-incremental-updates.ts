// Measures compressed delivery, bounded memory and reconstruction time for sparse, dense and unchanged inputs.
// Usage: node dist/tools/release/measure-incremental-updates.js --out metrics/incremental-data-updates/delivery.json
// Two published bundles: add --base <old.json> --target <new.json>, with <new.json>.sigstore.json beside the target.

import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import {
  buildDataBundle,
  canonicalJson,
  computeContentDigest,
  serializeDataBundle,
  sha256Hex,
  type DataBundle,
} from "../../src/data-bundle.js";
import {
  createDataDelta,
  LARGE_DELTA_MEMORY_BYTES,
  reconstructDataDelta,
  serializeDataDelta,
} from "../../src/data-update/delta.js";

function option(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

function retarget(
  bytes: Uint8Array,
  change: { version: string; createdAt: string; sequence: number; mutate?: (bundle: DataBundle) => void },
): Uint8Array {
  const bundle = JSON.parse(Buffer.from(bytes).toString("utf8")) as DataBundle;
  bundle.manifest.version = change.version;
  bundle.manifest.createdAt = change.createdAt;
  bundle.manifest.sequence = change.sequence;
  change.mutate?.(bundle);
  for (const entry of bundle.manifest.files) {
    const content = bundle.files[entry.path]!;
    entry.sha256 = sha256Hex(canonicalJson(content));
    entry.bytes = Buffer.byteLength(canonicalJson(content));
  }
  bundle.manifest.contentDigest = computeContentDigest(bundle.manifest.files);
  bundle.manifest.digestList = bundle.manifest.files.map((entry) => `${entry.path} ${entry.sha256}`);
  bundle.manifest.digests = Object.fromEntries(bundle.manifest.files.map((entry) => [entry.path, entry.sha256]));
  return Buffer.from(serializeDataBundle(bundle));
}

interface Measurement {
  inputBytes: number;
  fullCompressedBytes: number;
  deltaCompressedBytes: number | null;
  transferredBytes: number;
  savedBytes: number;
  deltaOmitted: boolean;
  operationCount: number;
  copyBytes: number;
  insertBytes: number;
  peakMemoryBytes: number;
  rebuildTimeMs: number;
}

function measure(
  label: string,
  baseBytes: Uint8Array,
  targetBytes: Uint8Array,
  signature: { name: string; bytes: Uint8Array },
): Measurement & { scenario: string } {
  const delta = createDataDelta(baseBytes, targetBytes, { signature });
  const fullCompressedBytes = gzipSync(targetBytes, { level: 9 }).length;
  if (!delta) {
    return {
      scenario: label,
      inputBytes: targetBytes.length,
      fullCompressedBytes,
      deltaCompressedBytes: null,
      transferredBytes: fullCompressedBytes,
      savedBytes: 0,
      deltaOmitted: true,
      operationCount: 0,
      copyBytes: 0,
      insertBytes: 0,
      peakMemoryBytes: Math.max(baseBytes.length, 0) + targetBytes.length,
      rebuildTimeMs: 0,
    };
  }
  const text = serializeDataDelta(delta);
  const deltaCompressedBytes = gzipSync(text, { level: 9 }).length;
  let rebuilt: Uint8Array = new Uint8Array();
  const started = performance.now();
  const runs = 5;
  for (let index = 0; index < runs; index++) rebuilt = reconstructDataDelta(delta, baseBytes, LARGE_DELTA_MEMORY_BYTES);
  const rebuildTimeMs = Number(((performance.now() - started) / runs).toFixed(3));
  if (sha256Hex(rebuilt) !== sha256Hex(targetBytes)) throw new Error(`${label}: reconstruction mismatch`);
  return {
    scenario: label,
    inputBytes: targetBytes.length,
    fullCompressedBytes,
    deltaCompressedBytes,
    transferredBytes: deltaCompressedBytes,
    savedBytes: fullCompressedBytes - deltaCompressedBytes,
    deltaOmitted: false,
    operationCount: delta.manifest.operationCount,
    copyBytes: delta.manifest.copyBytes,
    insertBytes: delta.manifest.insertBytes,
    peakMemoryBytes: baseBytes.length + targetBytes.length + Buffer.byteLength(text),
    rebuildTimeMs,
  };
}

function syntheticBundle(blob: string): Uint8Array {
  return Buffer.from(
    JSON.stringify({
      manifest: {
        schemaVersion: "ebb.data-bundle.v2",
        sequence: 1,
        version: "2099.03.01",
        createdAt: "2099-03-01T00:00:00Z",
        minimumEbbVersion: "0.2.10",
        contentDigest: `sha256:${"9".repeat(64)}`,
      },
      blob,
    }),
  );
}

export async function measureIncrementalUpdates(root = process.cwd()) {
  const temp = await mkdtemp(join(tmpdir(), "ebb-measure-incremental-"));
  try {
    const repo = join(temp, "repo");
    await cp(resolve(root, "registry"), join(repo, "registry"), { recursive: true });
    await writeFile(join(repo, "package.json"), await readFile(resolve(root, "package.json"), "utf8"));
    const version = (JSON.parse(await readFile(resolve(root, "package.json"), "utf8")) as { version: string }).version;
    const bundle = await buildDataBundle({
      root: repo,
      createdAt: "2099-02-01T00:00:00Z",
      minimumEbbVersion: version,
      sequence: 1,
    });
    const baseBytes = Buffer.from(serializeDataBundle(bundle));
    const signature = { name: "ebb-data-2099.02.02.json.sigstore.json", bytes: Buffer.from("measure-signature") };
    const sparseBytes = retarget(baseBytes, {
      version: "2099.02.02",
      createdAt: "2099-02-02T00:00:00Z",
      sequence: 2,
      mutate: (target) => {
        (target.files["registry/github-actions-shas.json"] as Record<string, unknown>)["measure-sparse"] = "a".repeat(
          64,
        );
      },
    });
    const denseBytes = retarget(baseBytes, {
      version: "2099.02.02",
      createdAt: "2099-02-02T00:00:00Z",
      sequence: 2,
      mutate: (target) => {
        const shas = target.files["registry/github-actions-shas.json"] as Record<string, unknown>;
        for (let index = 0; index < 1500; index++) shas[`measure-dense-${index}`] = sha256Hex(`measure-${index}`);
      },
    });
    const unchangedBytes = Buffer.from(baseBytes);
    const sparse = measure("sparse", baseBytes, sparseBytes, signature);
    const dense = measure("dense", baseBytes, denseBytes, signature);
    const unchanged = measure("unchanged", baseBytes, unchangedBytes, signature);
    const randomBase = syntheticBundle(sha256Hex("random-base").repeat(500));
    const randomTarget = syntheticBundle(sha256Hex("random-target").repeat(500));
    const omitted = measure("uneconomic-counterexample", randomBase, randomTarget, signature);
    const commit =
      process.env.GITHUB_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    return {
      schemaVersion: "ebb.incremental-updates.measurement.v1",
      measuredAt: new Date().toISOString(),
      commit,
      unit: { bytes: "bytes", time: "milliseconds" },
      measurements: { sparse, dense, unchanged, uneconomicCounterexample: omitted },
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function measurePublishedPair(basePath: string, targetPath: string) {
  const signaturePath = `${targetPath}.sigstore.json`;
  const [baseBytes, targetBytes, bytes] = await Promise.all([
    readFile(basePath),
    readFile(targetPath),
    readFile(signaturePath),
  ]);
  const label = `${basename(basePath)} -> ${basename(targetPath)}`;
  return measure(label, baseBytes, targetBytes, { name: basename(signaturePath), bytes });
}

async function main(argv: string[]): Promise<void> {
  const base = option(argv, "--base");
  const target = option(argv, "--target");
  const report = base && target ? await measurePublishedPair(base, target) : await measureIncrementalUpdates();
  const out = option(argv, "--out");
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (out) {
    const path = resolve(out);
    await writeFile(path, text);
    process.stderr.write(`wrote ${path}\n`);
  } else {
    process.stdout.write(text);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exit(1);
  });
}
