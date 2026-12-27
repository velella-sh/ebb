import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { measureIncrementalUpdates, measurePublishedPair } from "../tools/release/measure-incremental-updates.js";
import { assertDownloadable } from "../tools/release/build-data-bundle.js";
import { main as buildDataDelta } from "../tools/release/build-data-delta.js";

import {
  buildDataBundle,
  canonicalJson,
  computeContentDigest,
  serializeDataBundle,
  sha256Hex,
  type DataBundle,
} from "../src/data-bundle.js";
import { resolveActiveData } from "../src/data-source.js";
import {
  DATA_DELTA_SCHEMA_VERSION,
  DataDeltaError,
  DataUpdateError,
  MAX_DELTA_MEMORY_BYTES,
  MAX_DELTA_OPERATIONS,
  checkDeltaTargetSignature,
  createDataDelta,
  parseDataDelta,
  reconstructDataDelta,
  serializeDataDelta,
  latestDataRelease,
  update,
  validateDataDeltaManifest,
} from "../src/data-update.js";
import { VERSION } from "../src/version.js";

const SIGNER = { identity: "ci@example.com", issuer: "https://token.actions.githubusercontent.com" };
const verifySignature = () => SIGNER;

let workspace = "";
let fixtureRepo = "";
let baseBundle: DataBundle;
let baseBytes: Uint8Array;
let baseSignature: string;
let targetBytes: Uint8Array;
let targetSignature: string;
const targetVersion = "2099.01.02";
const baseVersion = "2099.01.01";
const targetSigName = `ebb-data-${targetVersion}.json.sigstore.json`;

before(async () => {
  workspace = await mkdtemp(join(tmpdir(), "ebb-incremental-data-"));
  fixtureRepo = join(workspace, "repo");
  await cp(resolve("registry"), join(fixtureRepo, "registry"), { recursive: true });
  await writeFile(join(fixtureRepo, "package.json"), await readFile(resolve("package.json"), "utf8"));
  baseBundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-01-01T00:00:00Z",
    minimumEbbVersion: VERSION,
    sequence: 1,
  });
  baseBytes = Buffer.from(serializeDataBundle(baseBundle));
  targetBytes = retarget(baseBytes, {
    version: targetVersion,
    createdAt: "2099-01-02T00:00:00Z",
    sequence: 2,
    mutate: (files) => {
      const shas = files["registry/github-actions-shas.json"] as Record<string, unknown>;
      shas["target-only"] = "b".repeat(64);
    },
  });
  baseSignature = JSON.stringify({ signature: "base" });
  targetSignature = JSON.stringify({ signature: "target" });
});

after(async () => {
  if (workspace) await rm(workspace, { recursive: true, force: true });
});

function retarget(
  bytes: Uint8Array,
  change: {
    version: string;
    createdAt: string;
    sequence: number;
    mutate?: (files: Record<string, Record<string, unknown>>) => void;
  },
): Uint8Array {
  const bundle = JSON.parse(Buffer.from(bytes).toString("utf8")) as DataBundle;
  bundle.manifest.version = change.version;
  bundle.manifest.createdAt = change.createdAt;
  bundle.manifest.sequence = change.sequence;
  change.mutate?.(bundle.files);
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

function deltaFor(base: Uint8Array, target: Uint8Array, signature = targetSignature) {
  return createDataDelta(base, target, { signature: { name: targetSigName, bytes: Buffer.from(signature) } });
}

async function writeFixture(directory: string, name: string, bytes: Uint8Array | string): Promise<string> {
  await mkdir(directory, { recursive: true });
  const path = join(directory, name);
  await writeFile(path, bytes);
  return path;
}

async function installBase(cache: string, bytes = baseBytes, signature = baseSignature): Promise<void> {
  const dir = join(workspace, `fixture-${Math.random().toString(36).slice(2)}`);
  const bundlePath = await writeFixture(dir, `ebb-data-${baseVersion}.json`, bytes);
  const sigPath = await writeFixture(dir, `ebb-data-${baseVersion}.json.sigstore.json`, signature);
  const result = await update({
    cacheDirectory: cache,
    ebbVersion: VERSION,
    offline: true,
    from: bundlePath,
    signature: sigPath,
    verifySignature,
  });
  assert.equal(result.status, "updated");
}

function releaseAsset(name: string, baseUrl = "https://example.com"): { name: string; browser_download_url: string } {
  return { name, browser_download_url: `${baseUrl}/${name}` };
}

function releaseListing(options: { version: string; delta?: boolean; baseUrl?: string }) {
  const baseUrl = options.baseUrl ?? "https://example.com";
  return [
    {
      tag_name: `data-v${options.version}`,
      draft: false,
      prerelease: false,
      assets: [
        releaseAsset(`ebb-data-${options.version}.json`, baseUrl),
        releaseAsset(`ebb-data-${options.version}.json.sigstore.json`, baseUrl),
        ...(options.delta ? [releaseAsset(`ebb-data-${options.version}.delta.json`, baseUrl)] : []),
      ],
    },
  ];
}

function binaryResponse(bytes: Uint8Array | string, init?: ResponseInit): Response {
  return new Response(bytes as unknown as BodyInit, init);
}

type Handler = () => Response | Promise<Response>;
function mockFetch(routes: Record<string, Handler>, requested: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    requested.push(url);
    const handler = routes[url];
    if (!handler) throw new Error(`Unexpected URL: ${url}`);
    return await handler();
  }) as typeof fetch;
}

test("ELF-INCR-01 and ELF-INCR-02: deterministic bounded delta manifest binds exact base, target and signature", () => {
  const delta = deltaFor(baseBytes, targetBytes);
  assert.ok(delta, "sparse target must yield an economic delta");
  assert.equal(delta.manifest.schemaVersion, DATA_DELTA_SCHEMA_VERSION);
  assert.equal(delta.manifest.base.version, baseVersion);
  assert.equal(delta.manifest.target.version, targetVersion);
  assert.equal(delta.manifest.base.sha256, sha256Hex(baseBytes));
  assert.equal(delta.manifest.target.sha256, sha256Hex(targetBytes));
  assert.equal(delta.manifest.target.signature.name, targetSigName);
  assert.equal(delta.manifest.target.signature.sha256, sha256Hex(Buffer.from(targetSignature)));
  assert.equal(delta.manifest.copyBytes + delta.manifest.insertBytes, targetBytes.byteLength);
  assert.equal(delta.operations.length, delta.manifest.operationCount);
  assert.ok(delta.manifest.operationCount <= MAX_DELTA_OPERATIONS);
  assert.ok(delta.operations.every((operation) => operation.op === "copy" || operation.op === "insert"));
  assert.equal(serializeDataDelta(delta), serializeDataDelta(deltaFor(baseBytes, targetBytes)!));
  const reconstructed = reconstructDataDelta(delta, baseBytes);
  assert.deepEqual(Buffer.from(reconstructed), Buffer.from(targetBytes));
  assert.equal(sha256Hex(reconstructed), delta.manifest.target.sha256);
  checkDeltaTargetSignature(delta, Buffer.from(targetSignature), targetSigName);
});

test("ELF-INCR-02: unchanged input copies bytes and dense changed input omits an uneconomic delta", () => {
  const unchanged = deltaFor(baseBytes, baseBytes, baseSignature);
  assert.ok(unchanged);
  assert.equal(unchanged.manifest.insertBytes, 0);
  assert.equal(unchanged.manifest.copyBytes, baseBytes.byteLength);
  assert.equal(unchanged.manifest.operationCount, 1);
  assert.deepEqual(Buffer.from(reconstructDataDelta(unchanged, baseBytes)), Buffer.from(baseBytes));

  const synthetic = (version: string, sequence: number, createdAt: string, blob: string) =>
    Buffer.from(
      JSON.stringify({
        manifest: {
          schemaVersion: "ebb.data-bundle.v2",
          sequence,
          version,
          createdAt,
          minimumEbbVersion: "0.2.10",
          contentDigest: `sha256:${"1".repeat(64)}`,
        },
        blob,
      }),
    );
  const denseBase = synthetic("2099.02.01", 1, "2099-02-01T00:00:00Z", sha256Hex("left") + sha256Hex("base"));
  const denseTarget = synthetic("2099.02.02", 2, "2099-02-02T00:00:00Z", sha256Hex("right") + sha256Hex("target"));
  const dense = createDataDelta(denseBase, denseTarget, {
    signature: { name: targetSigName, bytes: Buffer.from(targetSignature) },
  });
  assert.equal(dense, undefined, "uncopyable dense target must not publish a larger compressed delta");
});

test("ELF-INCR-03: bounds, budget, schema and base identity are rejected before reconstruction", () => {
  const delta = deltaFor(baseBytes, targetBytes)!;
  const clone = () => JSON.parse(JSON.stringify(delta)) as typeof delta;

  const unknown = clone() as unknown as { manifest: { schemaVersion: string } };
  unknown.manifest.schemaVersion = "ebb.data-delta.v2";
  assert.throws(() => parseDataDelta(JSON.stringify(unknown)), /Unsupported schema/u);

  const copyRange = clone();
  const copy = copyRange.operations.find((operation) => operation.op === "copy")!;
  if (copy.op === "copy") copy.to = baseBytes.byteLength + 1;
  assert.throws(() => reconstructDataDelta(copyRange, baseBytes), /copy range/u);

  const count = clone();
  count.manifest.operationCount += 1;
  assert.throws(() => reconstructDataDelta(count, baseBytes), /operation count/u);

  const base64 = clone();
  const insert = base64.operations.find((operation) => operation.op === "insert");
  if (insert) insert.data = "!!!!";
  assert.throws(() => reconstructDataDelta(base64, baseBytes), /base64/u);

  const overflow = clone();
  overflow.manifest.target.bytes += 1;
  assert.throws(() => reconstructDataDelta(overflow, baseBytes), /byte counters/u);

  const missing = clone();
  missing.operations.pop();
  assert.throws(() => reconstructDataDelta(missing, baseBytes), /operation count/u);

  const memory = clone();
  memory.manifest.base.bytes = 17 * 1024 * 1024;
  memory.manifest.target.bytes = 17 * 1024 * 1024;
  memory.manifest.copyBytes = 17 * 1024 * 1024;
  memory.manifest.insertBytes = 0;
  memory.operations = [];
  memory.manifest.operationCount = 0;
  assert.throws(() => validateDataDeltaManifest(memory.manifest, baseBytes.byteLength), /memory budget/u);

  assert.throws(
    () =>
      reconstructDataDelta(
        delta,
        Buffer.from(serializeDataBundle({ ...baseBundle, manifest: { ...baseBundle.manifest, sequence: 9 } })),
      ),
    /base bundle/u,
  );
  assert.throws(() => checkDeltaTargetSignature(delta, Buffer.from("wrong-signature")), /Signature mismatch/u);
  assert.ok(MAX_DELTA_MEMORY_BYTES > 0);
});

test("ELF-INCR-04: offline delta update reconstructs and installs the exact verified target", async () => {
  const cache = await mkdtemp(join(workspace, "offline-delta-"));
  const delta = deltaFor(baseBytes, targetBytes)!;
  const dir = join(workspace, "offline-delta-fixture");
  const deltaPath = await writeFixture(dir, `ebb-data-${targetVersion}.delta.json`, serializeDataDelta(delta));
  const basePath = await writeFixture(dir, `ebb-data-${baseVersion}.json`, baseBytes);
  const sigPath = await writeFixture(dir, targetSigName, targetSignature);
  const result = await update({
    cacheDirectory: cache,
    ebbVersion: VERSION,
    offline: true,
    delta: deltaPath,
    base: basePath,
    signature: sigPath,
    verifySignature,
  });
  assert.equal(result.status, "updated");
  assert.equal(result.to.version, targetVersion);
  const storedBytes = await readFile(join(cache, "data", targetVersion, "bundle.json"));
  assert.deepEqual(Buffer.from(storedBytes), Buffer.from(targetBytes));
  const active = await resolveActiveData({
    cacheDirectory: cache,
    ebbVersion: VERSION,
    verifySignature,
  } as never);
  assert.equal(active.info.source, "cache");
  assert.equal(active.info.version, targetVersion);

  // Active base now reconstructs using the default cached base without --base.
  const cache2 = await mkdtemp(join(workspace, "offline-delta-cache-"));
  await installBase(cache2);
  const result2 = await update({
    cacheDirectory: cache2,
    ebbVersion: VERSION,
    offline: true,
    delta: deltaPath,
    signature: sigPath,
    verifySignature,
  });
  assert.equal(result2.status, "updated");
  assert.equal(
    (await readFile(join(cache2, "data", targetVersion, "bundle.json"))).equals(Buffer.from(targetBytes)),
    true,
  );

  // The reconstruction cannot be overridden by a target signature that differs from the manifest reference.
  const wrongSigPath = await writeFixture(dir, "wrong.sigstore.json", "{}");
  await assert.rejects(
    () =>
      update({
        cacheDirectory: cache2,
        ebbVersion: VERSION,
        offline: true,
        delta: deltaPath,
        base: basePath,
        signature: wrongSigPath,
        verifySignature,
      }),
    (error: unknown) => error instanceof DataDeltaError && /Signature mismatch/u.test(error.message),
  );
});

test("ELF-INCR-03 and ELF-INCR-04: stale base, corruption, failure and rollback leave active cache untouched", async () => {
  const cache = await mkdtemp(join(workspace, "failure-cache-"));
  await installBase(cache);
  const activePath = join(cache, "data", "active.json");
  const baseStoredPath = join(cache, "data", baseVersion, "bundle.json");
  const dir = join(workspace, "failure-fixture");
  const delta = deltaFor(baseBytes, targetBytes)!;
  const basePath = await writeFixture(dir, `ebb-data-${baseVersion}.json`, baseBytes);
  const sigPath = await writeFixture(dir, targetSigName, targetSignature);
  const badSigPath = await writeFixture(dir, "bad.sigstore.json", "{}");

  const corrupt = JSON.parse(serializeDataDelta(delta)) as typeof delta;
  const insert = corrupt.operations.find((operation) => operation.op === "insert");
  assert.ok(insert && insert.op === "insert");
  insert.data = Buffer.from("corrupted").toString("base64");
  const corruptPath = await writeFixture(dir, "corrupt.delta.json", JSON.stringify(corrupt));
  await assert.rejects(
    () =>
      update({
        cacheDirectory: cache,
        ebbVersion: VERSION,
        offline: true,
        delta: corruptPath,
        base: basePath,
        signature: sigPath,
        verifySignature,
      }),
    (error: unknown) => error instanceof DataDeltaError,
  );
  assert.equal(await readFile(activePath, "utf8"), `{"version":"${baseVersion}"}\n`);
  assert.deepEqual(await readFile(baseStoredPath), Buffer.from(baseBytes));

  const deltaPath = await writeFixture(dir, `ebb-data-${targetVersion}.delta.json`, serializeDataDelta(delta));
  const base2 = retarget(baseBytes, {
    version: baseVersion,
    createdAt: "2099-01-01T00:00:00Z",
    sequence: 1,
    mutate: (files) => {
      (files["registry/github-actions-shas.json"] as Record<string, unknown>)["alternate"] = "c".repeat(64);
    },
  });
  const wrongBasePath = await writeFixture(dir, "wrong-base.json", base2);
  await assert.rejects(
    () =>
      update({
        cacheDirectory: cache,
        ebbVersion: VERSION,
        offline: true,
        delta: deltaPath,
        base: wrongBasePath,
        signature: sigPath,
        verifySignature,
      }),
    (error: unknown) => error instanceof DataUpdateError && /base bundle/u.test(error.message),
  );
  await assert.rejects(
    () =>
      update({
        cacheDirectory: cache,
        ebbVersion: VERSION,
        offline: true,
        delta: deltaPath,
        base: basePath,
        signature: badSigPath,
        verifySignature,
      }),
    (error: unknown) => error instanceof DataDeltaError && /Signature mismatch/u.test(error.message),
  );
  assert.deepEqual(await readFile(baseStoredPath), Buffer.from(baseBytes));

  if (process.platform !== "win32") {
    const dataDir = join(cache, "data");
    await chmod(dataDir, 0o500);
    try {
      await assert.rejects(
        () =>
          update({
            cacheDirectory: cache,
            ebbVersion: VERSION,
            offline: true,
            delta: deltaPath,
            base: basePath,
            signature: sigPath,
            verifySignature,
          }),
        (error: unknown) => error instanceof DataUpdateError && error.code === "cache-read-only",
      );
    } finally {
      await chmod(dataDir, 0o700);
    }
    assert.equal(await readFile(activePath, "utf8"), `{"version":"${baseVersion}"}\n`);
    assert.deepEqual(await readFile(baseStoredPath), Buffer.from(baseBytes));
  }

  // Apply target, then verify that a delta trying to roll back to the older base is refused.
  await update({
    cacheDirectory: cache,
    ebbVersion: VERSION,
    offline: true,
    delta: deltaPath,
    base: basePath,
    signature: sigPath,
    verifySignature,
  });
  const targetStoredPath = join(cache, "data", targetVersion, "bundle.json");
  assert.deepEqual(await readFile(targetStoredPath), Buffer.from(targetBytes));
  assert.deepEqual(await readFile(baseStoredPath), Buffer.from(baseBytes), "previous snapshot stays intact");
  const reverse = createDataDelta(targetBytes, baseBytes, {
    signature: { name: `ebb-data-${baseVersion}.json.sigstore.json`, bytes: Buffer.from(baseSignature) },
  })!;
  const targetPath = await writeFixture(dir, `ebb-data-${targetVersion}.json`, targetBytes);
  const reversePath = await writeFixture(dir, "reverse.delta.json", serializeDataDelta(reverse));
  const reverseSig = await writeFixture(dir, `ebb-data-${baseVersion}.json.sigstore.json`, baseSignature);
  await assert.rejects(
    () =>
      update({
        cacheDirectory: cache,
        ebbVersion: VERSION,
        offline: true,
        delta: reversePath,
        base: targetPath,
        signature: reverseSig,
        verifySignature,
      }),
    (error: unknown) => error instanceof DataUpdateError && /Refusing data bundle/u.test(error.message),
  );
  assert.equal(await readFile(activePath, "utf8"), `{"version":"${targetVersion}"}\n`);
  assert.deepEqual(await readFile(targetStoredPath), Buffer.from(targetBytes));
  assert.deepEqual(await readFile(baseStoredPath), Buffer.from(baseBytes));
});

test("ELF-INCR-04: online update uses a matching delta and falls back to the full signed bundle when needed", async () => {
  const delta = deltaFor(baseBytes, targetBytes)!;
  const deltaText = serializeDataDelta(delta);
  const releasesUrl = "https://example.com/releases.json";
  const localDeltaURL = `https://example.com/ebb-data-${targetVersion}.delta.json`;
  const localSigURL = `https://example.com/${targetSigName}`;
  const localBundleURL = `https://example.com/ebb-data-${targetVersion}.json`;

  const cache = await mkdtemp(join(workspace, "online-delta-cache-"));
  await installBase(cache);
  const requested: string[] = [];
  let releaseDelta: (() => void) | undefined;
  let deltaRequested: (() => void) | undefined;
  const deltaGate = new Promise<void>((resolve) => {
    deltaRequested = resolve;
  });
  const fetchImpl = mockFetch(
    {
      [releasesUrl]: () => binaryResponse(JSON.stringify(releaseListing({ version: targetVersion, delta: true }))),
      [localDeltaURL]: async () => {
        deltaRequested?.();
        await new Promise<void>((resolve) => {
          releaseDelta = resolve;
        });
        return binaryResponse(deltaText);
      },
      [localSigURL]: () => binaryResponse(targetSignature),
      [localBundleURL]: () => binaryResponse(targetBytes),
    },
    requested,
  );
  const pending = update({
    cacheDirectory: cache,
    ebbVersion: VERSION,
    releasesUrl,
    fetch: fetchImpl,
    verifySignature,
  });
  await deltaGate;
  const during = await resolveActiveData({
    cacheDirectory: cache,
    ebbVersion: VERSION,
    verifySignature,
  } as never);
  assert.equal(during.info.version, baseVersion, "active snapshot remains readable while delta downloads");
  assert.deepEqual(await readFile(join(cache, "data", baseVersion, "bundle.json")), Buffer.from(baseBytes));
  releaseDelta?.();
  const result = await pending;
  assert.equal(result.status, "updated");
  assert.equal(result.to.version, targetVersion);
  assert.ok(requested.includes(localDeltaURL));
  assert.ok(!requested.includes(localBundleURL), "matching delta must avoid the full bundle download");
  assert.deepEqual(await readFile(join(cache, "data", targetVersion, "bundle.json")), Buffer.from(targetBytes));

  // Absent delta falls back to full bundle.
  const cache2 = await mkdtemp(join(workspace, "online-full-cache-"));
  await installBase(cache2);
  const requested2: string[] = [];
  const result2 = await update({
    cacheDirectory: cache2,
    ebbVersion: VERSION,
    releasesUrl,
    fetch: mockFetch(
      {
        [releasesUrl]: () => binaryResponse(JSON.stringify(releaseListing({ version: targetVersion }))),
        [localBundleURL]: () => binaryResponse(targetBytes),
        [localSigURL]: () => binaryResponse(targetSignature),
      },
      requested2,
    ),
    verifySignature,
  });
  assert.equal(result2.status, "updated");
  assert.ok(requested2.includes(localBundleURL));
  assert.ok(!requested2.includes(localDeltaURL));

  // Incompatible active base falls back to full bundle.
  const cache3 = await mkdtemp(join(workspace, "online-fallback-cache-"));
  const alternateBase = retarget(baseBytes, {
    version: baseVersion,
    createdAt: "2099-01-01T00:00:00Z",
    sequence: 1,
    mutate: (files) => {
      (files["registry/github-actions-shas.json"] as Record<string, unknown>)["alternate"] = "d".repeat(64);
    },
  });
  await installBase(cache3, alternateBase);
  const requested3: string[] = [];
  const result3 = await update({
    cacheDirectory: cache3,
    ebbVersion: VERSION,
    releasesUrl,
    fetch: mockFetch(
      {
        [releasesUrl]: () => binaryResponse(JSON.stringify(releaseListing({ version: targetVersion, delta: true }))),
        [localDeltaURL]: () => binaryResponse(deltaText),
        [localBundleURL]: () => binaryResponse(targetBytes),
        [localSigURL]: () => binaryResponse(targetSignature),
      },
      requested3,
    ),
    verifySignature,
  });
  assert.equal(result3.status, "updated");
  assert.ok(requested3.includes(localDeltaURL));
  assert.ok(requested3.includes(localBundleURL), "changed base must use verified full fallback");

  // Corrupt delta with matching base refuses and leaves the cache untouched, without full fallback.
  const cache4 = await mkdtemp(join(workspace, "online-corrupt-cache-"));
  await installBase(cache4);
  const corruptDelta = JSON.parse(deltaText) as typeof delta;
  const firstInsert = corruptDelta.operations.find((operation) => operation.op === "insert");
  if (firstInsert?.op === "insert") firstInsert.data = Buffer.from("corrupt").toString("base64");
  const requested4: string[] = [];
  await assert.rejects(
    () =>
      update({
        cacheDirectory: cache4,
        ebbVersion: VERSION,
        releasesUrl,
        fetch: mockFetch(
          {
            [releasesUrl]: () =>
              binaryResponse(JSON.stringify(releaseListing({ version: targetVersion, delta: true }))),
            [localDeltaURL]: () => binaryResponse(JSON.stringify(corruptDelta)),
            [localBundleURL]: () => binaryResponse(targetBytes),
            [localSigURL]: () => binaryResponse(targetSignature),
          },
          requested4,
        ),
        verifySignature,
      }),
    (error: unknown) => error instanceof DataDeltaError,
  );
  assert.ok(!requested4.includes(localBundleURL));
  assert.deepEqual(await readFile(join(cache4, "data", baseVersion, "bundle.json")), Buffer.from(baseBytes));
  assert.equal(await readFile(join(cache4, "data", "active.json"), "utf8"), `{"version":"${baseVersion}"}\n`);
});

test("ELF-INCR-01 to ELF-INCR-04: standalone vectors validate positive, negative and uncertain cases", async () => {
  const schema = JSON.parse(await readFile("schemas/data-delta.v1.schema.json", "utf8"));
  const validateSchema = new Ajv2020({ allErrors: true }).compile(schema);
  const vectors = JSON.parse(await readFile("conformance/vectors/incremental-data-updates.json", "utf8")) as Array<{
    id: string;
    spec: string[];
    category: "positive" | "negative" | "uncertain";
    input: { delta: unknown; baseBase64: string; signatureBase64: string };
    expected: { valid: boolean; reason?: string; targetSha256?: string };
  }>;
  assert.ok(vectors.some((vector) => vector.category === "positive"));
  assert.ok(vectors.some((vector) => vector.category === "negative"));
  assert.ok(vectors.some((vector) => vector.category === "uncertain"));
  for (const vector of vectors) {
    assert.ok(vector.spec.length > 0, vector.id);
    for (const id of vector.spec) assert.match(id, /^ELF-INCR-0[1-4]$/u);
    const base = Buffer.from(vector.input.baseBase64, "base64");
    const signature = Buffer.from(vector.input.signatureBase64, "base64");
    let output: Uint8Array | undefined;
    let error: Error | undefined;
    try {
      const delta = parseDataDelta(JSON.stringify(vector.input.delta));
      output = reconstructDataDelta(delta, base);
      checkDeltaTargetSignature(delta, signature);
    } catch (err) {
      error = err as Error;
    }
    if (vector.expected.valid) {
      assert.equal(error, undefined, `${vector.id}: ${error?.message}`);
      assert.ok(validateSchema(vector.input.delta), `${vector.id}: ${JSON.stringify(validateSchema.errors)}`);
      assert.equal(sha256Hex(output!), vector.expected.targetSha256, vector.id);
    } else {
      assert.ok(error, `${vector.id} should be rejected`);
      assert.match(error.message.toLowerCase(), new RegExp(vector.expected.reason!.toLowerCase(), "u"), vector.id);
    }
  }
});

test("a published pair is measured from its files", async () => {
  const dir = join(workspace, "measure-pair");
  const base = await writeFixture(dir, `ebb-data-${baseVersion}.json`, baseBytes);
  const target = await writeFixture(dir, `ebb-data-${targetVersion}.json`, targetBytes);
  await writeFixture(dir, targetSigName, targetSignature);
  const row = await measurePublishedPair(base, target);
  assert.equal(row.scenario, `ebb-data-${baseVersion}.json -> ebb-data-${targetVersion}.json`);
  assert.equal(row.inputBytes, targetBytes.byteLength);
  assert.equal(row.deltaOmitted, false);
});

test("ELF-INCR-02: delivery measurements cover sparse, dense, unchanged and the uneconomic counterexample", async () => {
  const report = await measureIncrementalUpdates();
  const { sparse, dense, unchanged, uneconomicCounterexample } = report.measurements;
  for (const row of [sparse, dense, unchanged]) {
    assert.ok(row.inputBytes > 0);
    assert.ok(row.fullCompressedBytes > 0);
    assert.ok(row.peakMemoryBytes >= row.inputBytes);
    assert.ok(row.rebuildTimeMs >= 0);
    assert.equal(row.deltaOmitted, false);
  }
  assert.ok(sparse.savedBytes > 0, "sparse change should transfer fewer compressed bytes");
  assert.ok(dense.insertBytes > 0);
  assert.ok(unchanged.copyBytes === unchanged.inputBytes);
  assert.equal(uneconomicCounterexample.deltaOmitted, true);
  assert.equal(uneconomicCounterexample.transferredBytes, uneconomicCounterexample.fullCompressedBytes);
  assert.equal(uneconomicCounterexample.savedBytes, 0);
});

test("a delta over the 0.3.x memory budget is published under a name those readers ignore", async () => {
  const dir = join(workspace, "large-delta");
  const padded = (bytes: Uint8Array) =>
    retarget(bytes, {
      ...(JSON.parse(Buffer.from(bytes).toString("utf8")) as DataBundle).manifest,
      mutate: (files) => {
        files["registry/github-actions-shas.json"]!.padding = "x".repeat(17 * 1024 * 1024 - baseBytes.byteLength);
      },
    });
  const large = padded(targetBytes);
  const basePath = await writeFixture(dir, "base.json", padded(baseBytes));
  const targetPath = await writeFixture(dir, "target.json", large);
  const signaturePath = await writeFixture(dir, targetSigName, targetSignature);
  const out = join(dir, `ebb-data-${targetVersion}.delta.json`);
  await buildDataDelta(["--base", basePath, "--target", targetPath, "--signature", signaturePath, "--out", out]);

  await assert.rejects(readFile(out), /ENOENT/u);
  const largePath = out.replace(".delta.json", ".delta-large.json");
  await assert.rejects(async () => parseDataDelta(await readFile(largePath)), /memory budget/u);
  const result = await update({
    cacheDirectory: await mkdtemp(join(workspace, "large-delta-cache-")),
    ebbVersion: VERSION,
    offline: true,
    delta: largePath,
    base: basePath,
    signature: signaturePath,
    verifySignature,
  });
  assert.equal(result.status, "updated");

  const listing = releaseListing({ version: targetVersion });
  listing[0]!.assets.push(releaseAsset(`ebb-data-${targetVersion}.delta-large.json`));
  assert.match(latestDataRelease(listing)!.deltaUrl!, /\.delta-large\.json$/u);
});

test("a bundle that released readers cannot download is not published", () => {
  assert.doesNotThrow(() => assertDownloadable(20 * 1024 * 1024));
  assert.throws(() => assertDownloadable(20 * 1024 * 1024 + 1), /released readers/u);
});
