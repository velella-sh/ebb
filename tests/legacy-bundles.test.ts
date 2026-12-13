import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { gunzipSync } from "node:zlib";

import { asOf, check } from "../src/index.js";
import { DataBundleError, isLegacyBundle, normalizeLegacyBundle, sha256Hex } from "../src/data-bundle.js";
import type { DataBundle } from "../src/data-bundle.js";
import { BUNDLE_FILE, SIGNATURE_FILE, cachedBundleDirectory, configureActiveData } from "../src/data-source.js";
import { loadBundle, verifyDataBundle } from "../src/verify.js";

interface Expected {
  lookups: { purl: string; version: string }[];
  dates: string[];
  bundles: {
    version: string;
    publishedSha256: string;
    schemaVersion: string;
    minimumEbbVersion: string;
    contentDigest: string;
    legacy: boolean;
    rules: number;
    verdicts: Record<string, string[]>;
  }[];
}

const fixtures = "tests/fixtures/published-bundles";
const expected = JSON.parse(await readFile(join(fixtures, "expected.json"), "utf8")) as Expected;
const roots: string[] = [];
after(async () => {
  configureActiveData({});
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

const read = async (version: string) => ({
  gz: await readFile(join(fixtures, `ebb-data-${version}.json.gz`)),
  signature: await readFile(join(fixtures, `ebb-data-${version}.json.sigstore.json`), "utf8"),
});

describe("published bundles from 0.2.0 onward", () => {
  for (const published of expected.bundles) {
    it(`${published.version} verifies and replays its recorded verdicts`, async () => {
      const { gz, signature } = await read(published.version);
      assert.equal(`sha256:${sha256Hex(gunzipSync(gz))}`, published.publishedSha256, "fixture is the published asset");

      const loaded = loadBundle(gz, signature);
      assert.equal(loaded.legacy, published.legacy);
      assert.equal(loaded.bundle.manifest.schemaVersion, published.schemaVersion);
      assert.equal(loaded.bundle.manifest.minimumEbbVersion, published.minimumEbbVersion);
      assert.equal(loaded.bundle.manifest.contentDigest, published.contentDigest, "signed digests stay untouched");
      assert.equal(loaded.rules.length, published.rules);
      assert.equal(loaded.signer.issuer, "https://token.actions.githubusercontent.com");
      assert.ok(loaded.rules.every((rule) => ["manual", "imported", "upstream"].includes(rule.provenance.method)));

      for (const date of expected.dates) {
        const client = asOf(date, { rules: loaded.rules });
        const statuses = expected.lookups.map(({ purl, version }) => client.check(purl, version).status);
        assert.deepEqual(statuses, published.verdicts[date], `${published.version} as of ${date}`);
      }
    });
  }

  it("normalizes the oldest bundle to the current contract only after verification", async () => {
    const [oldest] = expected.bundles;
    const { gz, signature } = await read(oldest!.version);
    const verified = verifyDataBundle(gz, signature);
    assert.equal(verified.legacy, true);
    const original = JSON.parse(gunzipSync(gz).toString("utf8")) as DataBundle;
    const before = original.files["registry/go.json"]!.rules as { provenance: Record<string, string> }[];
    const after = verified.bundle.files["registry/go.json"]!.rules as { provenance: Record<string, string> }[];
    assert.equal(before[0]!.provenance.method, undefined);
    assert.equal(after[0]!.provenance.method, "manual");
    assert.equal(after[0]!.provenance.reviewer, before[0]!.provenance.reviewer);
    const imported = (
      verified.bundle.files["registry/java.json"]!.rules as { provenance: { importer?: string; method: string } }[]
    ).filter((rule) => rule.provenance.importer !== undefined);
    assert.ok(imported.length > 0 && imported.every((rule) => rule.provenance.method === "imported"));
  });

  it("rejects every published bundle whose bytes or signature were changed", async () => {
    for (const { version } of expected.bundles) {
      const { gz, signature } = await read(version);
      const bytes = new Uint8Array(gunzipSync(gz));
      const tampered = bytes.slice();
      const middle = tampered.length >> 1;
      tampered[middle] = (tampered[middle] ?? 0) ^ 0x01;
      assert.throws(() => loadBundle(tampered, signature), DataBundleError, `${version} tampered`);
      assert.throws(() => loadBundle(bytes, "{}"), DataBundleError, `${version} without a signature`);
      const other = expected.bundles.find((entry) => entry.version !== version)!;
      assert.throws(
        () => loadBundle(bytes, signatures.get(other.version) as string),
        DataBundleError,
        `${version} with another bundle's signature`,
      );
    }
  });

  it("does not normalize a legacy bundle that fails its digests, even with a valid shape", async () => {
    const { gz } = await read(expected.bundles[0]!.version);
    const bundle = JSON.parse(gunzipSync(gz).toString("utf8")) as DataBundle;
    const rules = bundle.files["registry/go.json"]!.rules as { summary: string }[];
    rules[0]!.summary = "changed after signing";
    const forged = Buffer.from(JSON.stringify(bundle));
    const { signature } = await read(expected.bundles[0]!.version);
    assert.throws(() => verifyDataBundle(forged, signature), DataBundleError);
    // The digest check alone also refuses it, with the signature stand-in.
    assert.throws(
      () => verifyDataBundle(forged, signature, { verifySignature: () => ({ identity: "test", issuer: "test" }) }),
      /does not match its digest/,
    );
  });
});

describe("legacy normalization", () => {
  const rule = (provenance: Record<string, unknown>) => ({ id: "x", provenance });
  const bundle = (minimumEbbVersion: string, provenance: Record<string, unknown>): DataBundle => ({
    manifest: { minimumEbbVersion } as DataBundle["manifest"],
    files: { "registry/x.json": { schemaVersion: "ebb.registry.v2", ecosystem: "x", rules: [rule(provenance)] } },
  });
  const methodOf = (value: DataBundle) =>
    (value.files["registry/x.json"]!.rules as { provenance: { method?: string } }[])[0]!.provenance.method;

  it("treats only bundles older than 0.2.1 as legacy", () => {
    assert.equal(isLegacyBundle({ minimumEbbVersion: "0.1.0" }), true);
    assert.equal(isLegacyBundle({ minimumEbbVersion: "0.2.0" }), true);
    assert.equal(isLegacyBundle({ minimumEbbVersion: "0.2.1" }), false);
    assert.equal(isLegacyBundle({ minimumEbbVersion: "not-semver" }), false);
  });

  it("fills only a missing method: imported with an importer, manual otherwise", () => {
    assert.equal(methodOf(normalizeLegacyBundle(bundle("0.2.0", { importer: "go-1" })).bundle), "imported");
    assert.equal(methodOf(normalizeLegacyBundle(bundle("0.2.0", {})).bundle), "manual");
    assert.equal(methodOf(normalizeLegacyBundle(bundle("0.2.0", { method: "upstream" })).bundle), "upstream");
  });

  it("leaves a current bundle untouched", () => {
    const current = bundle("0.2.1", {});
    const result = normalizeLegacyBundle(current);
    assert.equal(result.legacy, false);
    assert.equal(result.bundle, current);
    assert.equal(methodOf(result.bundle), undefined);
  });
});

describe("pinned historic data", () => {
  it("serves signed historical bundles, including the SHA map, from the cache", async () => {
    const cache = await mkdtemp(join(tmpdir(), "ebb-legacy-bundles-"));
    roots.push(cache);
    const checkoutV6 = "de0fac2e4500dabe0009e67214ff5f5447ce83dd";
    for (const { version } of expected.bundles) {
      const { gz, signature } = await read(version);
      const directory = cachedBundleDirectory(cache, version);
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, BUNDLE_FILE), gz);
      await writeFile(join(directory, SIGNATURE_FILE), signature);

      configureActiveData({ cacheDirectory: cache, pinnedVersion: version });
      const result = check(`pkg:github/actions/checkout@${checkoutV6}`);
      assert.equal(result.status, "ok", version);
      assert.equal(result.version, checkoutV6);
    }
  });
});

const signatures = new Map<string, string>(
  await Promise.all(
    expected.bundles.map(async ({ version }) => [version, (await read(version)).signature] as [string, string]),
  ),
);
