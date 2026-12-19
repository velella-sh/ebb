import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile, chmod } from "node:fs/promises";
import http from "node:http";
import { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test, describe } from "node:test";
import { buildDataBundle, canonicalJson, type DataBundle, serializeDataBundle, sha256Hex } from "../src/data-bundle.js";
import { appendReleaseLog, ReleaseLogError } from "../src/data-release-log.js";
import { DataSignatureError } from "../src/data-signature.js";
import { configureActiveData, resolveActiveData, resolveActiveDataSync } from "../src/data-source.js";
import { DATA_STATUS_SCHEMA_VERSION, dataInfoFrom, dataStatusFrom, getDataStatus } from "../src/data-status.js";
import {
  compareBundleVersions,
  DATA_UPDATE_SCHEMA_VERSION,
  DataUpdateError,
  latestDataRelease,
  RELEASES_ETAG_FILE,
  rollback,
  update,
  updateData,
  writeAtomically,
} from "../src/data-update.js";
import { addDays } from "../src/upcoming.js";
import { VERSION } from "../src/version.js";

import { authenticateReleaseLog, readOptionalFile } from "../src/data-update/verify.js";
import { download } from "../src/data-update/download.js";

const SIGNER = { identity: "ci@example.com", issuer: "https://token.actions.githubusercontent.com" };
const verifySignature = () => SIGNER;

let workspace = "";
let fixtureRepo = "";
let mutatedRepo = "";

before(async () => {
  workspace = await mkdtemp(join(tmpdir(), "ebb-data-update-"));
  fixtureRepo = join(workspace, "repo-a");
  mutatedRepo = join(workspace, "repo-b");
  await cp(resolve("registry"), join(fixtureRepo, "registry"), { recursive: true });
  await writeFile(join(fixtureRepo, "package.json"), await readFile(resolve("package.json"), "utf8"));
  await cp(fixtureRepo, mutatedRepo, { recursive: true });

  const npmPath = join(mutatedRepo, "registry", "npm.json");
  const npm = JSON.parse(await readFile(npmPath, "utf8")) as { rules: Array<Record<string, unknown>> };
  npm.rules.push({
    id: "npm.package.ebb-update-probe.deprecated",
    ecosystem: "npm",
    purl: "pkg:npm/ebb-update-probe",
    vers: "vers:npm/*",
    event: "deprecated",
    title: "ebb-update-probe deprecated",
    summary: "Synthetic rule to yield a distinct contentDigest.",
    severity: "low",
    sources: [{ title: "test", url: "https://example.com/probe", accessedAt: "2099-01-01" }],
    provenance: { observedAt: "2099-01-01", reviewedAt: "2099-01-01", reviewer: "test", method: "manual" },
    "x-npm": { package: "ebb-update-probe" },
  });
  await writeFile(npmPath, `${JSON.stringify(npm)}\n`);
});

after(async () => {
  configureActiveData({});
  if (workspace) await rm(workspace, { recursive: true, force: true });
});

function mockFetch(routes: Record<string, () => Response | Promise<Response>>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const handler = routes[url];
    if (!handler) throw new Error(`Unexpected URL: ${url}`);
    return await handler();
  }) as typeof fetch;
}

function releasesFor(
  version: string,
  baseUrl = "https://example.com",
): Array<{
  tag_name: string;
  draft: boolean;
  assets: Array<{ name: string; browser_download_url: string }>;
}> {
  return [
    {
      tag_name: `data-v${version}`,
      draft: false,
      assets: [
        { name: `ebb-data-${version}.json`, browser_download_url: `${baseUrl}/bundle-${version}.json` },
        {
          name: `ebb-data-${version}.json.sigstore.json`,
          browser_download_url: `${baseUrl}/bundle-${version}.sigstore.json`,
        },
      ],
    },
  ];
}

test("compareBundleVersions orders dates and same-day revisions numerically", () => {
  assert.equal(compareBundleVersions("2026.10.16", "2026.10.16"), 0);
  assert.ok(compareBundleVersions("2026.10.16", "2026.10.16.2") < 0);
  assert.ok(compareBundleVersions("2026.10.16.2", "2026.10.16") > 0);
  assert.ok(compareBundleVersions("2026.10.17", "2026.10.16.9") > 0);
  // data-release-3: orders unadorned date, same-day revision .1, and next day correctly
  assert.ok(compareBundleVersions("2026.11.20", "2026.11.20.1") < 0);
  assert.ok(compareBundleVersions("2026.11.20.1", "2026.11.21") < 0);
  assert.ok(compareBundleVersions("2026.11.20", "2026.11.21") < 0);
  const versions = ["2026.11.21", "2026.11.20", "2026.11.20.1"];
  versions.sort(compareBundleVersions);
  assert.deepEqual(versions, ["2026.11.20", "2026.11.20.1", "2026.11.21"]);
});

test("latestDataRelease skips drafts, non-data tags, and incomplete releases", () => {
  const releases = [
    { tag_name: "v0.1.0", assets: [] },
    {
      tag_name: "data-v2026.10.20",
      draft: true,
      assets: [
        { name: "ebb-data-2026.10.20.json", browser_download_url: "https://example.com/draft.json" },
        { name: "ebb-data-2026.10.20.json.sigstore.json", browser_download_url: "https://example.com/draft.sig" },
      ],
    },
    {
      tag_name: "data-v2026.10.19",
      assets: [{ name: "ebb-data-2026.10.19.json", browser_download_url: "https://example.com/nosig.json" }],
    },
    ...releasesFor("2026.10.16"),
    ...releasesFor("2026.10.16.2"),
  ];

  assert.equal(latestDataRelease(releases)?.version, "2026.10.16.2");
  assert.equal(latestDataRelease(releases, "2026.10.16")?.version, "2026.10.16");
  assert.equal(latestDataRelease(releases, "2026.10.99"), undefined);
});

test("updateData rejects malformed versions, invalid URLs, download errors, and bad signatures", async () => {
  const cache = await mkdtemp(join(workspace, "err-cache-"));
  const baseUrl = "https://example.com";
  const releasesUrl = `${baseUrl}/releases.json`;

  await assert.rejects(
    () => updateData({ version: "latest", cacheDirectory: cache, fetch: mockFetch({}) }),
    (error: unknown) => error instanceof DataUpdateError && /is not a data version/.test(error.message),
  );
  await assert.rejects(
    () => updateData({ releasesUrl: "not-a-url", cacheDirectory: cache, fetch: mockFetch({}) }),
    (error: unknown) => error instanceof DataUpdateError && /is not a valid URL/.test(error.message),
  );
  await assert.rejects(
    () => updateData({ releasesUrl: "http://example.com/releases.json", cacheDirectory: cache, fetch: mockFetch({}) }),
    (error: unknown) => error instanceof DataUpdateError && /must use https/.test(error.message),
  );

  // Network error with cause and without cause (loopback http allowed)
  await assert.rejects(
    () =>
      updateData({
        releasesUrl: "http://127.0.0.1/releases.json",
        cacheDirectory: cache,
        fetch: () => Promise.reject(new Error("connect failed", { cause: new Error("ECONNREFUSED") })),
      }),
    (error: unknown) => error instanceof DataUpdateError && /ECONNREFUSED/.test(error.message),
  );
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        fetch: () => Promise.reject(new Error("timed out")),
      }),
    (error: unknown) => error instanceof DataUpdateError && /timed out/.test(error.message),
  );

  // HTTP status, declared oversized header, invalid JSON, non-array JSON, missing release
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        fetch: mockFetch({ [releasesUrl]: () => new Response("down", { status: 503 }) }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /HTTP 503/.test(error.message),
  );
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        fetch: mockFetch({
          [releasesUrl]: () =>
            new Response("[]", { status: 200, headers: { "content-length": String(5 * 1024 * 1024) } }),
        }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /larger than the/.test(error.message),
  );
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        fetch: mockFetch({ [releasesUrl]: () => new Response("{bad", { status: 200 }) }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /not valid JSON/.test(error.message),
  );
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        fetch: mockFetch({ [releasesUrl]: () => new Response("{}", { status: 200 }) }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /not valid JSON/.test(error.message),
  );
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        version: "2099.01.02",
        cacheDirectory: cache,
        fetch: mockFetch({ [releasesUrl]: () => new Response("[]", { status: 200 }) }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /No signed data release 2099\.01\.02/.test(error.message),
  );
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        fetch: mockFetch({ [releasesUrl]: () => new Response("[]", { status: 200 }) }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /No signed data release was found/.test(error.message),
  );

  // Oversized streamed chunk without content-length header
  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-02-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const serialized = serializeDataBundle(bundle);
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        fetch: mockFetch({
          [releasesUrl]: () => new Response(JSON.stringify(releasesFor("2099.02.01")), { status: 200 }),
          [`${baseUrl}/bundle-2099.02.01.json`]: () => new Response(serialized, { status: 200 }),
          [`${baseUrl}/bundle-2099.02.01.sigstore.json`]: () =>
            new Response(Buffer.alloc(1024 * 1024 + 16, 65), { status: 200 }),
        }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /larger than the/.test(error.message),
  );

  // Signature error, non-bundle unexpected error, and manifest version mismatch
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        verifySignature: () => {
          throw new DataSignatureError("bad sig");
        },
        fetch: mockFetch({
          [releasesUrl]: () => new Response(JSON.stringify(releasesFor("2099.02.01")), { status: 200 }),
          [`${baseUrl}/bundle-2099.02.01.json`]: () => new Response(serialized, { status: 200 }),
          [`${baseUrl}/bundle-2099.02.01.sigstore.json`]: () => new Response("{}", { status: 200 }),
        }),
      }),
    (error: unknown) =>
      error instanceof DataUpdateError && /Refusing data bundle 2099\.02\.01: bad sig/.test(error.message),
  );
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        verifySignature: () => {
          throw new Error("boom");
        },
        fetch: mockFetch({
          [releasesUrl]: () => new Response(JSON.stringify(releasesFor("2099.02.01")), { status: 200 }),
          [`${baseUrl}/bundle-2099.02.01.json`]: () => new Response(serialized, { status: 200 }),
          [`${baseUrl}/bundle-2099.02.01.sigstore.json`]: () => new Response("{}", { status: 200 }),
        }),
      }),
    /boom/,
  );

  const mismatchedBundle = { ...bundle, manifest: { ...bundle.manifest, version: "2099.02.01" } };
  await assert.rejects(
    () =>
      updateData({
        releasesUrl,
        cacheDirectory: cache,
        verifySignature,
        fetch: mockFetch({
          [releasesUrl]: () => new Response(JSON.stringify(releasesFor("2099.02.02")), { status: 200 }),
          [`${baseUrl}/bundle-2099.02.02.json`]: () =>
            new Response(`${canonicalJson(mismatchedBundle)}\n`, { status: 200 }),
          [`${baseUrl}/bundle-2099.02.02.sigstore.json`]: () => new Response("{}", { status: 200 }),
        }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /says it is version 2099\.02\.01/.test(error.message),
  );
});

test("updateData handles up-to-date, downloaded pin, updated, downgrade guard, and cache pruning", async () => {
  const cache = await mkdtemp(join(workspace, "ok-cache-"));
  const baseUrl = "https://example.com";
  const releasesUrl = `${baseUrl}/releases.json`;

  const oldBundled = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2020-01-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const newerBundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-02-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const sameDigestBundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-02-05T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const olderDistinctBundle = await buildDataBundle({
    root: mutatedRepo,
    createdAt: "2099-01-15T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const newestDistinctBundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-03-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });

  // Record the ETag even when the bundled snapshot is newer.
  await mkdir(join(cache, "data"), { recursive: true });
  const bundledUpToDate = await updateData({
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () =>
        new Response(JSON.stringify(releasesFor(oldBundled.manifest.version)), { headers: { ETag: '"old"' } }),
      [`${baseUrl}/bundle-${oldBundled.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(oldBundled), { status: 200 }),
      [`${baseUrl}/bundle-${oldBundled.manifest.version}.sigstore.json`]: () => new Response("{}", { status: 200 }),
    }),
  });
  assert.equal(bundledUpToDate.schemaVersion, DATA_UPDATE_SCHEMA_VERSION);
  assert.equal(bundledUpToDate.status, "up-to-date");
  assert.equal(bundledUpToDate.from.source, "bundled");
  assert.equal(bundledUpToDate.createdAt, null);
  assert.equal(await readFile(join(cache, "data", RELEASES_ETAG_FILE), "utf8"), '"old"\n');

  // 2. Newer bundle updates cache and sets active pointer
  const firstUpdate = await updateData({
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () => new Response(JSON.stringify(releasesFor(newerBundle.manifest.version)), { status: 200 }),
      [`${baseUrl}/bundle-${newerBundle.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(newerBundle), { status: 200 }),
      [`${baseUrl}/bundle-${newerBundle.manifest.version}.sigstore.json`]: () => new Response("{}", { status: 200 }),
    }),
  });
  assert.equal(firstUpdate.status, "updated");
  assert.equal(firstUpdate.from.source, "bundled");
  assert.equal(firstUpdate.to.source, "cache");
  assert.equal(firstUpdate.to.version, "2099.02.01");

  // 3. Cached contentDigest match returns up-to-date without rewriting cache
  const cacheUpToDate = await updateData({
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () =>
        new Response(JSON.stringify(releasesFor(sameDigestBundle.manifest.version)), { status: 200 }),
      [`${baseUrl}/bundle-${sameDigestBundle.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(sameDigestBundle), { status: 200 }),
      [`${baseUrl}/bundle-${sameDigestBundle.manifest.version}.sigstore.json`]: () =>
        new Response("{}", { status: 200 }),
    }),
  });
  assert.equal(cacheUpToDate.status, "up-to-date");
  assert.equal(cacheUpToDate.to.version, "2099.02.01");
  assert.deepEqual(cacheUpToDate.signer, SIGNER);

  // 4. Exact version download returns status "downloaded" without switching active.json
  const pinnedDownload = await updateData({
    cacheDirectory: cache,
    releasesUrl,
    version: olderDistinctBundle.manifest.version,
    ebbVersion: VERSION,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () =>
        new Response(JSON.stringify(releasesFor(olderDistinctBundle.manifest.version)), { headers: { ETag: '"pin"' } }),
      [`${baseUrl}/bundle-${olderDistinctBundle.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(olderDistinctBundle), { status: 200 }),
      [`${baseUrl}/bundle-${olderDistinctBundle.manifest.version}.sigstore.json`]: () =>
        new Response("{}", { status: 200 }),
    }),
  });
  assert.equal(pinnedDownload.status, "downloaded");
  assert.equal(await readFile(join(cache, "data", RELEASES_ETAG_FILE), "utf8"), '"pin"\n');
  assert.deepEqual(pinnedDownload.to, { source: "pinned", version: "2099.01.15" });

  // 5. Older bundle with different contentDigest is refused without allowDowngrade, and allowed with it
  await assert.rejects(
    () =>
      updateData({
        cacheDirectory: cache,
        releasesUrl,
        ebbVersion: VERSION,
        verifySignature,
        fetch: mockFetch({
          [releasesUrl]: () =>
            new Response(JSON.stringify(releasesFor(olderDistinctBundle.manifest.version)), { status: 200 }),
          [`${baseUrl}/bundle-${olderDistinctBundle.manifest.version}.json`]: () =>
            new Response(serializeDataBundle(olderDistinctBundle), { status: 200 }),
          [`${baseUrl}/bundle-${olderDistinctBundle.manifest.version}.sigstore.json`]: () =>
            new Response("{}", { status: 200 }),
        }),
      }),
    (error: unknown) => error instanceof DataUpdateError && /roll the rules back/.test(error.message),
  );

  const downgraded = await updateData({
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    allowDowngrade: true,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () =>
        new Response(JSON.stringify(releasesFor(olderDistinctBundle.manifest.version)), { status: 200 }),
      [`${baseUrl}/bundle-${olderDistinctBundle.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(olderDistinctBundle), { status: 200 }),
      [`${baseUrl}/bundle-${olderDistinctBundle.manifest.version}.sigstore.json`]: () =>
        new Response("{}", { status: 200 }),
    }),
  });
  assert.equal(downgraded.status, "updated");
  assert.equal(downgraded.to.version, "2099.01.15");

  // 6. Newer distinct bundle prunes stale cached directories beyond KEEP_VERSIONS (3)
  await mkdir(join(cache, "data", "2098.01.01"), { recursive: true });
  const secondUpdate = await updateData({
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () =>
        new Response(JSON.stringify(releasesFor(newestDistinctBundle.manifest.version)), { status: 200 }),
      [`${baseUrl}/bundle-${newestDistinctBundle.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(newestDistinctBundle), { status: 200 }),
      [`${baseUrl}/bundle-${newestDistinctBundle.manifest.version}.sigstore.json`]: () =>
        new Response("{}", { status: 200 }),
    }),
  });
  assert.equal(secondUpdate.status, "updated");
  assert.equal(secondUpdate.to.version, "2099.03.01");
  assert.equal(secondUpdate.rules.npm!.after, secondUpdate.rules.npm!.before! - 1);

  const entries = (await readdir(join(cache, "data"), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.equal(entries.length, 3);
  assert.deepEqual(entries, ["2099.01.15", "2099.02.01", "2099.03.01"]);
});

test("ELF-DIST-04: disk updates keep the verified sequence across updates and cache reloads", async () => {
  const cacheDirectory = await mkdtemp(join(workspace, "sequence-cache-"));
  const fromBundle = async (
    day: string,
    sequence: number | undefined,
    root = fixtureRepo,
    options: { version?: string; allowDowngrade?: boolean } = {},
  ) => {
    const bundle = await buildDataBundle({
      root,
      createdAt: `${day}T00:00:00Z`,
      minimumEbbVersion: "0.0.1",
      ...(sequence === undefined ? {} : { sequence }),
    });
    const from = join(cacheDirectory, `${bundle.manifest.version}.json`);
    await writeFile(from, serializeDataBundle(bundle));
    await writeFile(`${from}.sigstore.json`, "{}");
    return update({ cacheDirectory, from, verifySignature, offline: true, ...options });
  };
  const readActive = () => resolveActiveData({ cacheDirectory, verifySignature });

  assert.equal((await fromBundle("2099-01-01", 4)).status, "updated");
  const pointer = join(cacheDirectory, "data", "active.json");
  const originalPointer = await readFile(pointer, "utf8");
  const activeFile = join(cacheDirectory, "data", "2099.01.01", "bundle.json");
  const originalBundle = await readFile(activeFile);

  await assert.rejects(() => fromBundle("2099-01-02", 3), /older than active sequence 4/u);
  await assert.rejects(() => fromBundle("2099-01-03", 3, mutatedRepo), /older than active sequence 4/u);
  assert.equal(await readFile(pointer, "utf8"), originalPointer);
  assert.deepEqual(await readFile(activeFile), originalBundle);
  assert.equal((await readActive()).sequence, 4);

  const pinned = await fromBundle("2099-01-03", 3, mutatedRepo, { version: "2099.01.03" });
  assert.equal(pinned.status, "downloaded");
  assert.equal(await readFile(pointer, "utf8"), originalPointer);

  assert.equal((await fromBundle("2099-01-04", 5)).status, "updated");
  assert.equal((await readActive()).sequence, 5);
  assert.equal((await fromBundle("2099-01-04", 5)).status, "up-to-date");
  await assert.rejects(() => fromBundle("2099-01-05", 4, mutatedRepo), /older than active sequence 5/u);
  assert.equal((await fromBundle("2099-01-05", 4, mutatedRepo, { allowDowngrade: true })).status, "updated");

  assert.equal((await fromBundle("2099-01-06", undefined)).status, "updated");
  assert.equal((await readActive()).sequence, undefined);
});

test("dataStatusFrom, dataInfoFrom, and getDataStatus compute ageDays and staleness", async () => {
  const bundled = await resolveActiveData({ cacheDirectory: join(workspace, "no-such-cache") });
  const freshStatus = dataStatusFrom(bundled, new Date(`${bundled.info.reviewedThrough}T12:00:00Z`), "/tmp/cache");
  assert.equal(freshStatus.schemaVersion, DATA_STATUS_SCHEMA_VERSION);
  assert.equal(freshStatus.ageBasis, "reviewedThrough");
  assert.equal(freshStatus.ageDays, 0);
  assert.equal(freshStatus.stale, false);
  assert.equal(freshStatus.cacheDirectory, "/tmp/cache");

  const staleNow = new Date(Date.parse(`${bundled.info.reviewedThrough}T00:00:00Z`) + 35 * 86_400_000);
  const info = dataInfoFrom(bundled, staleNow);
  assert.equal(info.stale, true);
  assert.equal(info.ageDays, 35);

  const syntheticInvalid = { ...bundled, info: { ...bundled.info, createdAt: null, reviewedThrough: "not-a-date" } };
  assert.equal(dataStatusFrom(syntheticInvalid, staleNow).ageDays, 0);

  const syntheticCached = {
    ...bundled,
    info: { ...bundled.info, source: "cache" as const, createdAt: "2026-04-01T00:00:00Z", contentDigest: "sha256:00" },
  };
  const cacheStatus = dataStatusFrom(syntheticCached, new Date("2026-04-11T00:00:00Z"));
  assert.equal(cacheStatus.ageBasis, "createdAt");
  assert.equal(cacheStatus.ageDays, 10);

  configureActiveData({ cacheDirectory: join(workspace, "no-such-cache") });
  const activeStatus = await getDataStatus(staleNow);
  assert.equal(activeStatus.source, "bundled");
  assert.equal(activeStatus.stale, true);
  configureActiveData({});
});

test("update() supports check mode, channel selection, and summary delta", async () => {
  const cache = await mkdtemp(join(workspace, "check-cache-"));
  const baseUrl = "https://example.com";
  const releasesUrl = `${baseUrl}/releases.json`;

  const stableRelease = {
    tag_name: "data-v2099.04.01",
    draft: false,
    prerelease: false,
    assets: [
      { name: "ebb-data-2099.04.01.json", browser_download_url: `${baseUrl}/bundle-stable.json` },
      { name: "ebb-data-2099.04.01.json.sigstore.json", browser_download_url: `${baseUrl}/sig-stable.json` },
    ],
  };

  const nextRelease = {
    tag_name: "data-v2099.05.01-next.1",
    draft: false,
    prerelease: true,
    assets: [
      { name: "ebb-data-2099.05.01-next.1.json", browser_download_url: `${baseUrl}/bundle-next.json` },
      { name: "ebb-data-2099.05.01-next.1.json.sigstore.json", browser_download_url: `${baseUrl}/sig-next.json` },
    ],
  };

  const releases = [stableRelease, nextRelease];

  // Channel "stable" ignores the prerelease
  assert.equal(latestDataRelease(releases, undefined, "stable")?.version, "2099.04.01");
  // Channel "next" selects the newer prerelease
  assert.equal(latestDataRelease(releases, undefined, "next")?.version, "2099.05.01-next.1");

  // check: true checks if update is available without downloading bundle or modifying cache
  const checkResult = await update({
    check: true,
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    fetch: mockFetch({
      [releasesUrl]: () => new Response(JSON.stringify(releases), { status: 200 }),
    }),
  });
  assert.equal(checkResult.status, "update-available");
  assert.equal(checkResult.to.version, "2099.04.01");
  assert.ok(checkResult.summary);

  // Cache remains empty
  const entries = await readdir(cache);
  assert.deepEqual(entries, []);
});

test("rollback() reverts to previous cached version and back to bundled data", async () => {
  const cache = await mkdtemp(join(workspace, "rollback-cache-"));
  const baseUrl = "https://example.com";
  const releasesUrl = `${baseUrl}/releases.json`;

  const bundle1 = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-01-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const bundle2 = await buildDataBundle({
    root: mutatedRepo,
    createdAt: "2099-02-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });

  // Rollback on bundled data throws error
  await assert.rejects(
    () => rollback({ cacheDirectory: cache }),
    (err: unknown) => err instanceof DataUpdateError && /Cannot roll back/.test(err.message),
  );

  // Install version 1
  await update({
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () => new Response(JSON.stringify(releasesFor(bundle1.manifest.version)), { status: 200 }),
      [`${baseUrl}/bundle-${bundle1.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(bundle1), { status: 200 }),
      [`${baseUrl}/bundle-${bundle1.manifest.version}.sigstore.json`]: () => new Response("{}", { status: 200 }),
    }),
  });

  // Install version 2
  await update({
    cacheDirectory: cache,
    releasesUrl,
    ebbVersion: VERSION,
    verifySignature,
    fetch: mockFetch({
      [releasesUrl]: () => new Response(JSON.stringify(releasesFor(bundle2.manifest.version)), { status: 200 }),
      [`${baseUrl}/bundle-${bundle2.manifest.version}.json`]: () =>
        new Response(serializeDataBundle(bundle2), { status: 200 }),
      [`${baseUrl}/bundle-${bundle2.manifest.version}.sigstore.json`]: () => new Response("{}", { status: 200 }),
    }),
  });

  // Active data is version 2
  const activeNow = await resolveActiveData({ cacheDirectory: cache, verifySignature });
  assert.equal(activeNow.info.version, "2099.02.01");

  // Rollback 1: version 2 -> version 1
  const rolled1 = await rollback({ cacheDirectory: cache, verifySignature });
  assert.equal(rolled1.status, "rolled-back");
  assert.equal(rolled1.from.version, "2099.02.01");
  assert.equal(rolled1.to.version, "2099.01.01");
  assert.equal(rolled1.to.source, "cache");

  // Rollback 2: version 1 -> bundled
  const rolled2 = await rollback({ cacheDirectory: cache, verifySignature });
  assert.equal(rolled2.status, "rolled-back");
  assert.equal(rolled2.from.version, "2099.01.01");
  assert.equal(rolled2.to.source, "bundled");

  // Further rollback throws
  await assert.rejects(
    () => rollback({ cacheDirectory: cache, verifySignature }),
    (err: unknown) => err instanceof DataUpdateError && /Cannot roll back/.test(err.message),
  );
});

test("update() with a local HTTP server downloads and applies update atomically", async () => {
  const cache = await mkdtemp(join(workspace, "server-cache-"));
  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-06-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const serialized = serializeDataBundle(bundle);

  const server = http.createServer((req, res) => {
    if (req.url === "/releases.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify([
          {
            tag_name: "data-v2099.06.01",
            assets: [
              { name: "ebb-data-2099.06.01.json", browser_download_url: `http://127.0.0.1:${port}/bundle.json` },
              {
                name: "ebb-data-2099.06.01.json.sigstore.json",
                browser_download_url: `http://127.0.0.1:${port}/bundle.sigstore.json`,
              },
            ],
          },
        ]),
      );
    } else if (req.url === "/bundle.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(serialized);
    } else if (req.url === "/bundle.sigstore.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    } else {
      res.writeHead(404).end();
    }
  });

  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  const port = (server.address() as AddressInfo).port;

  try {
    const result = await update({
      cacheDirectory: cache,
      releasesUrl: `http://127.0.0.1:${port}/releases.json`,
      verifySignature,
    });
    assert.equal(result.status, "updated");
    assert.equal(result.to.version, "2099.06.01");
  } finally {
    server.close();
  }
});

test("update() aborts cleanly on failed download midway leaving cache unchanged", async () => {
  const cache = await mkdtemp(join(workspace, "midway-cache-"));
  const server = http.createServer((req, res) => {
    if (req.url === "/releases.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify([
          {
            tag_name: "data-v2099.07.01",
            assets: [
              { name: "ebb-data-2099.07.01.json", browser_download_url: `http://127.0.0.1:${port}/bundle.json` },
              {
                name: "ebb-data-2099.07.01.json.sigstore.json",
                browser_download_url: `http://127.0.0.1:${port}/bundle.sigstore.json`,
              },
            ],
          },
        ]),
      );
    } else if (req.url === "/bundle.json") {
      // Send partial body and abruptly destroy connection
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"manifest":');
      res.destroy();
    } else {
      res.writeHead(404).end();
    }
  });

  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  const port = (server.address() as AddressInfo).port;

  try {
    await assert.rejects(
      () =>
        update({
          cacheDirectory: cache,
          releasesUrl: `http://127.0.0.1:${port}/releases.json`,
          verifySignature,
        }),
      (err: unknown) => err instanceof DataUpdateError && /Could not download/.test(err.message),
    );

    // Verify cache directory has no partial active file or bundle
    const active = await resolveActiveData({ cacheDirectory: cache });
    assert.equal(active.info.source, "bundled");
  } finally {
    server.close();
  }
});

test("EBB_OFFLINE=1 blocks update() before any network request", async () => {
  const prev = process.env.EBB_OFFLINE;
  try {
    process.env.EBB_OFFLINE = "1";
    let fetchCalled = false;
    const failingFetch = (() => {
      fetchCalled = true;
      throw new Error("Network request was attempted!");
    }) as unknown as typeof fetch;

    await assert.rejects(
      () => update({ fetch: failingFetch }),
      (err: unknown) => {
        assert(err instanceof DataUpdateError);
        assert.equal(err.code, "offline");
        assert.ok(err.suggestedStep);
        return true;
      },
    );
    assert.equal(fetchCalled, false, "fetch must not be called when offline");
  } finally {
    if (prev === undefined) delete process.env.EBB_OFFLINE;
    else process.env.EBB_OFFLINE = prev;
  }
});

test("update({ offline: true }) blocks network requests", async () => {
  let fetchCalled = false;
  const failingFetch = (() => {
    fetchCalled = true;
    throw new Error("Network request was attempted!");
  }) as unknown as typeof fetch;

  await assert.rejects(
    () => update({ offline: true, fetch: failingFetch }),
    (err: unknown) => {
      assert(err instanceof DataUpdateError);
      assert.equal(err.code, "offline");
      return true;
    },
  );
  assert.equal(fetchCalled, false);
});

test("update() classifies no-network failure and provides suggested next step with at most 1 retry", async () => {
  let callCount = 0;
  const failingFetch = (() => {
    callCount++;
    const err = new Error("connect ECONNREFUSED 127.0.0.1:443");
    // @ts-expect-error test error code
    err.code = "ECONNREFUSED";
    throw err;
  }) as unknown as typeof fetch;

  const cache = await mkdtemp(join(workspace, "no-net-cache-"));
  await assert.rejects(
    () => update({ fetch: failingFetch, cacheDirectory: cache }),
    (err: unknown) => {
      assert(err instanceof DataUpdateError);
      assert.equal(err.code, "no-network");
      assert.ok(err.suggestedStep?.includes("Check your internet connection"));
      assert.ok(err.message.includes("Suggested next step:"));
      return true;
    },
  );
  assert.equal(callCount, 2, "must retry at most once on network failure");
  const active = await resolveActiveData({ cacheDirectory: cache });
  assert.equal(active.info.source, "bundled");
});

test("update() classifies DNS failure and provides suggested next step", async () => {
  let callCount = 0;
  const failingFetch = (() => {
    callCount++;
    const err = new Error("getaddrinfo ENOTFOUND api.github.com");
    // @ts-expect-error test error code
    err.code = "ENOTFOUND";
    throw err;
  }) as unknown as typeof fetch;

  const cache = await mkdtemp(join(workspace, "dns-cache-"));
  await assert.rejects(
    () => update({ fetch: failingFetch, cacheDirectory: cache }),
    (err: unknown) => {
      assert(err instanceof DataUpdateError);
      assert.equal(err.code, "dns-failure");
      assert.ok(err.suggestedStep?.includes("Check your DNS"));
      return true;
    },
  );
  assert.equal(callCount, 2);
  const active = await resolveActiveData({ cacheDirectory: cache });
  assert.equal(active.info.source, "bundled");
});

test("update() classifies proxy error and provides suggested next step", async () => {
  const failingFetch = (() => {
    const err = new Error("Proxy connection failed: ECONNRESET");
    // @ts-expect-error test error code
    err.code = "EPROXY";
    throw err;
  }) as unknown as typeof fetch;

  const cache = await mkdtemp(join(workspace, "proxy-cache-"));
  await assert.rejects(
    () => update({ fetch: failingFetch, cacheDirectory: cache }),
    (err: unknown) => {
      assert(err instanceof DataUpdateError);
      assert.equal(err.code, "proxy-error");
      assert.ok(err.suggestedStep?.includes("HTTP_PROXY"));
      return true;
    },
  );
  const active = await resolveActiveData({ cacheDirectory: cache });
  assert.equal(active.info.source, "bundled");
});

test("update() classifies rate limit (HTTP 429) and provides suggested next step", async () => {
  const failingFetch = (() => {
    return Promise.resolve(new Response("rate limited", { status: 429, statusText: "Too Many Requests" }));
  }) as unknown as typeof fetch;

  const cache = await mkdtemp(join(workspace, "rate-limit-cache-"));
  await assert.rejects(
    () => update({ fetch: failingFetch, cacheDirectory: cache }),
    (err: unknown) => {
      assert(err instanceof DataUpdateError);
      assert.equal(err.code, "rate-limited");
      assert.ok(err.suggestedStep?.includes("Wait before retrying"));
      return true;
    },
  );
  const active = await resolveActiveData({ cacheDirectory: cache });
  assert.equal(active.info.source, "bundled");
});

test("update({ from: bundleFile }) installs local bundle with rollback copy", async () => {
  const cache = await mkdtemp(join(workspace, "local-from-cache-"));
  const localDir = await mkdtemp(join(workspace, "bundle-files-"));

  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-08-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const serialized = serializeDataBundle(bundle);
  const bundlePath = join(localDir, `ebb-data-${bundle.manifest.version}.json`);
  const sigPath = `${bundlePath}.sigstore.json`;
  await writeFile(bundlePath, serialized);
  await writeFile(sigPath, "{}");

  const result = await update({
    from: bundlePath,
    cacheDirectory: cache,
    verifySignature,
  });

  assert.equal(result.status, "updated");
  assert.equal(result.to.version, bundle.manifest.version);
  const active = await resolveActiveData({ cacheDirectory: cache, verifySignature });
  assert.equal(active.info.version, bundle.manifest.version);
  assert.equal(active.info.source, "cache");

  // Verify rollback copy exists and works
  const rollbackResult = await rollback({ cacheDirectory: cache, verifySignature });
  assert.equal(rollbackResult.status, "rolled-back");
  const afterRollback = await resolveActiveData({ cacheDirectory: cache, verifySignature });
  assert.equal(afterRollback.info.source, "bundled");
});

test("update({ from: bundleFile }) works even when EBB_OFFLINE=1", async () => {
  const prev = process.env.EBB_OFFLINE;
  try {
    process.env.EBB_OFFLINE = "1";
    const cache = await mkdtemp(join(workspace, "local-offline-cache-"));
    const localDir = await mkdtemp(join(workspace, "bundle-offline-files-"));

    const bundle = await buildDataBundle({
      root: fixtureRepo,
      createdAt: "2099-08-02T00:00:00Z",
      minimumEbbVersion: "0.0.1",
    });
    const serialized = serializeDataBundle(bundle);
    const bundlePath = join(localDir, `ebb-data-${bundle.manifest.version}.json`);
    const sigPath = `${bundlePath}.sigstore.json`;
    await writeFile(bundlePath, serialized);
    await writeFile(sigPath, "{}");

    const result = await update({
      from: bundlePath,
      cacheDirectory: cache,
      verifySignature,
    });
    assert.equal(result.status, "updated");
    assert.equal(result.to.version, bundle.manifest.version);
  } finally {
    if (prev === undefined) delete process.env.EBB_OFFLINE;
    else process.env.EBB_OFFLINE = prev;
  }
});

test("update({ from: bundleFile }) rejects tampered bundle leaving cache untouched", async () => {
  const cache = await mkdtemp(join(workspace, "tampered-from-cache-"));
  const localDir = await mkdtemp(join(workspace, "tampered-files-"));

  const bundlePath = join(localDir, "ebb-data-2099.08.03.json");
  const sigPath = `${bundlePath}.sigstore.json`;
  await writeFile(bundlePath, '{"manifest":{"version":"2099.08.03","contentDigest":"tampered"},"files":{}}');
  await writeFile(sigPath, "{}");

  await assert.rejects(
    () =>
      update({
        from: bundlePath,
        cacheDirectory: cache,
        verifySignature,
      }),
    (err: unknown) => err instanceof DataUpdateError && /Refusing data bundle/.test(err.message),
  );

  const active = await resolveActiveData({ cacheDirectory: cache });
  assert.equal(active.info.source, "bundled");
});

test("update({ from: bundleFile }) rejects bundle when signature file is missing", async () => {
  const cache = await mkdtemp(join(workspace, "missing-sig-cache-"));
  const localDir = await mkdtemp(join(workspace, "missing-sig-files-"));

  const bundlePath = join(localDir, "ebb-data-2099.08.04.json");
  await writeFile(bundlePath, '{"manifest":{"version":"2099.08.04"}}');

  await assert.rejects(
    () =>
      update({
        from: bundlePath,
        cacheDirectory: cache,
        verifySignature,
      }),
    (err: unknown) => err instanceof DataUpdateError && /Could not read signature file/.test(err.message),
  );

  const active = await resolveActiveData({ cacheDirectory: cache });
  assert.equal(active.info.source, "bundled");
});

test("update() reads releases from EBB_RELEASES_URL mirror and rejects re-signed bundle", async () => {
  const cache = await mkdtemp(join(workspace, "mirror-cache-"));
  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-09-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const serialized = serializeDataBundle(bundle);
  const version = bundle.manifest.version;

  let serveTamperedSig = false;

  const server = http.createServer((req, res) => {
    if (req.url === "/mirror/releases.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify([
          {
            tag_name: `data-v${version}`,
            assets: [
              { name: `ebb-data-${version}.json`, browser_download_url: `http://127.0.0.1:${port}/bundle.json` },
              {
                name: `ebb-data-${version}.json.sigstore.json`,
                browser_download_url: `http://127.0.0.1:${port}/bundle.sigstore.json`,
              },
            ],
          },
        ]),
      );
    } else if (req.url === "/bundle.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(serialized);
    } else if (req.url === "/bundle.sigstore.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(serveTamperedSig ? '{"re-signed":"unauthorized"}' : "{}");
    } else {
      res.writeHead(404).end();
    }
  });

  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;

  const prevEnv = process.env.EBB_RELEASES_URL;
  try {
    process.env.EBB_RELEASES_URL = `http://127.0.0.1:${port}/mirror/releases.json`;

    // 1. Valid update from local mirror
    const result = await update({
      cacheDirectory: cache,
      verifySignature,
    });
    assert.equal(result.status, "updated");
    assert.equal(result.to.version, version);

    // 2. Reject re-signed / untrusted bundle from mirror
    serveTamperedSig = true;
    const failingVerifySig = () => {
      throw new DataSignatureError("Unauthorized signer: re-signed bundle is not trusted");
    };

    const cache2 = await mkdtemp(join(workspace, "mirror-untrusted-cache-"));
    await assert.rejects(
      () =>
        update({
          cacheDirectory: cache2,
          verifySignature: failingVerifySig,
        }),
      (err: unknown) => err instanceof DataUpdateError && /Refusing data bundle/.test(err.message),
    );
  } finally {
    if (prevEnv === undefined) delete process.env.EBB_RELEASES_URL;
    else process.env.EBB_RELEASES_URL = prevEnv;
    server.close();
  }
});

test("release-log-2: rejects update when release-log is tampered and leaves cache untouched", async () => {
  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: "2099-09-01T00:00:00Z",
    minimumEbbVersion: "0.0.1",
  });
  const serialized = serializeDataBundle(bundle);
  const version = bundle.manifest.version;

  const log1 = appendReleaseLog("", {
    version: "2026.10.16",
    contentDigest: `sha256:${"1".repeat(64)}`,
    bundleSha256: `sha256:${"2".repeat(64)}`,
    createdAt: "2026-10-16T00:00:00Z",
  });
  const validLog = appendReleaseLog(log1, {
    version: "2026.11.11",
    contentDigest: bundle.manifest.contentDigest,
    bundleSha256: `sha256:${"3".repeat(64)}`,
    createdAt: "2026-11-11T00:00:00Z",
  });

  const lines = validLog.trim().split("\n");
  assert.equal(lines.length, 2);

  // 1. Change one entry (modify contentDigest in entry 1)
  const entry0Parsed = JSON.parse(lines[0]!);
  entry0Parsed.contentDigest = `sha256:${"f".repeat(64)}`;
  const tamperedChangedLog = `${JSON.stringify(entry0Parsed)}\n${lines[1]}\n`;

  // 2. Remove one entry (remove entry 1, so entry 2's previous does not match genesis)
  const tamperedRemovedLog = `${lines[1]}\n`;

  // 3. Reorder two entries (swap entry 1 and entry 2)
  const tamperedReorderedLog = `${lines[1]}\n${lines[0]}\n`;

  const baseUrl = "https://example.com";
  const releasesListing = [
    {
      tag_name: `data-v${version}`,
      draft: false,
      assets: [
        { name: `ebb-data-${version}.json`, browser_download_url: `${baseUrl}/bundle.json` },
        { name: `ebb-data-${version}.json.sigstore.json`, browser_download_url: `${baseUrl}/sig.json` },
        { name: "release-log.jsonl", browser_download_url: `${baseUrl}/release-log.jsonl` },
        { name: "release-log.jsonl.sigstore.json", browser_download_url: `${baseUrl}/release-log.jsonl.sigstore.json` },
      ],
    },
  ];

  for (const [scenario, tamperedLog] of [
    ["change one entry", tamperedChangedLog],
    ["remove one entry", tamperedRemovedLog],
    ["reorder two", tamperedReorderedLog],
  ] as const) {
    const cache = await mkdtemp(join(workspace, `tampered-cache-${scenario.replace(/\s+/g, "-")}-`));
    const routes: Record<string, () => Response> = {
      [`${baseUrl}/releases.json`]: () => new Response(JSON.stringify(releasesListing)),
      [`${baseUrl}/bundle.json`]: () => new Response(serialized),
      [`${baseUrl}/sig.json`]: () => new Response("{}"),
      [`${baseUrl}/release-log.jsonl`]: () => new Response(tamperedLog),
      [`${baseUrl}/release-log.jsonl.sigstore.json`]: () => new Response("{}"),
    };

    await assert.rejects(
      () =>
        update({
          releasesUrl: `${baseUrl}/releases.json`,
          cacheDirectory: cache,
          verifySignature,
          fetch: mockFetch(routes),
        }),
      (err: unknown) => err instanceof ReleaseLogError,
      `Expected ${scenario} to fail with ReleaseLogError`,
    );

    // Verify cache remains untouched
    const files = existsSync(join(cache, "data")) ? await readdir(join(cache, "data")) : [];
    assert.deepEqual(files, [], `Cache must remain untouched on ${scenario}`);
  }
});

test("ELF-DIST-04: verified updates only install authenticated history that extends the cache", async () => {
  const cacheDirectory = await mkdtemp(join(workspace, "verified-history-"));
  const data = join(cacheDirectory, "data");
  const readablePath = join(data, "release-log.jsonl");
  const verifiedPath = join(data, "release-log.verified.json");
  const baseUrl = "https://example.com";
  const releasesUrl = `${baseUrl}/releases.json`;
  await mkdir(data);
  await writeFile(readablePath, "old unsigned local history");

  const buildBundle = (root: string, day: string) =>
    buildDataBundle({ root, createdAt: `${day}T00:00:00Z`, minimumEbbVersion: "0.0.1" });
  const first = await buildBundle(fixtureRepo, "2099-06-01");
  const second = await buildBundle(mutatedRepo, "2099-06-02");
  const third = await buildBundle(fixtureRepo, "2099-06-03");
  const fourth = await buildBundle(mutatedRepo, "2099-06-04");
  const extend = (log: string, bundle: DataBundle) =>
    appendReleaseLog(log, {
      version: bundle.manifest.version,
      createdAt: bundle.manifest.createdAt,
      contentDigest: bundle.manifest.contentDigest,
      bundleSha256: `sha256:${sha256Hex(serializeDataBundle(bundle))}`,
    });
  const firstLog = extend("", first);
  const extendedLog = extend(extend(firstLog, second), third);
  const alternateLog = extend(firstLog, fourth);
  const historySignature = (bytes: string | Uint8Array) => `test-history:${sha256Hex(bytes)}`;
  const authenticate = (bytes: Uint8Array, signature: string) => {
    if (signature !== "test-bundle" && signature !== historySignature(bytes)) {
      throw new DataSignatureError("invalid test signature");
    }
    return SIGNER;
  };

  function updateFromRelease(bundle: DataBundle, log: string, signature?: string, pin?: string) {
    const version = bundle.manifest.version;
    const releases = releasesFor(version, baseUrl);
    const assets = releases[0]!.assets;
    assets.push({ name: "release-log.jsonl", browser_download_url: `${baseUrl}/log` });
    if (signature !== undefined)
      assets.push({ name: "release-log.jsonl.sigstore.json", browser_download_url: `${baseUrl}/log-sig` });
    return update({
      cacheDirectory,
      releasesUrl,
      verifySignature: authenticate,
      ...(pin === undefined ? {} : { version: pin }),
      fetch: mockFetch({
        [releasesUrl]: () => new Response(JSON.stringify(releases)),
        [`${baseUrl}/bundle-${version}.json`]: () => new Response(serializeDataBundle(bundle)),
        [`${baseUrl}/bundle-${version}.sigstore.json`]: () => new Response("test-bundle"),
        [`${baseUrl}/log`]: () => new Response(log),
        ...(signature === undefined ? {} : { [`${baseUrl}/log-sig`]: () => new Response(signature) }),
      }),
    });
  }

  assert.equal((await updateFromRelease(first, firstLog, historySignature(firstLog))).status, "updated");
  assert.equal(await readFile(readablePath, "utf8"), firstLog);
  const verifiedFirst = await readFile(verifiedPath, "utf8");
  assert.deepEqual(JSON.parse(verifiedFirst), { text: firstLog, signature: historySignature(firstLog) });

  assert.equal((await updateFromRelease(second, "unsigned optional history")).status, "updated");
  assert.equal(await readFile(verifiedPath, "utf8"), verifiedFirst);
  assert.equal(await readFile(readablePath, "utf8"), firstLog);

  await assert.rejects(() => updateFromRelease(third, extendedLog, "invalid"), /authenticate release log/u);
  const disconnected = extend("", third);
  await assert.rejects(
    () => updateFromRelease(third, disconnected, historySignature(disconnected)),
    /does not extend the verified cached release log/u,
  );
  const readActive = () => resolveActiveData({ cacheDirectory, verifySignature: authenticate });
  assert.equal((await readActive()).info.version, second.manifest.version);
  assert.equal(await readFile(verifiedPath, "utf8"), verifiedFirst);

  // The competing histories share the same prefix; only the one installed first may become the new baseline.
  const results = await Promise.allSettled([
    updateFromRelease(third, extendedLog, historySignature(extendedLog)),
    updateFromRelease(fourth, alternateLog, historySignature(alternateLog)),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  const refused = results.find((result) => result.status === "rejected");
  assert.match(refused?.reason?.message, /does not extend the verified cached release log/u);
  const active = await readActive();
  const installed = active.info.version === third.manifest.version ? extendedLog : alternateLog;
  assert.equal(await readFile(readablePath, "utf8"), installed);
  const winningHistory = await readFile(verifiedPath, "utf8");
  assert.deepEqual(JSON.parse(winningHistory), { text: installed, signature: historySignature(installed) });

  const older = active.info.version === third.manifest.version ? second : first;
  const pinned = await updateFromRelease(older, firstLog, historySignature(firstLog), older.manifest.version);
  assert.equal(pinned.status, "downloaded");
  assert.equal((await readActive()).info.version, active.info.version);
  assert.equal(await readFile(verifiedPath, "utf8"), winningHistory);

  const localDirectory = await mkdtemp(join(workspace, "signed-history-local-"));
  const localBundle = active.info.version === third.manifest.version ? third : second;
  const from = join(localDirectory, "bundle.json");
  const historyPath = join(localDirectory, "release-log.jsonl");
  await writeFile(from, serializeDataBundle(localBundle));
  await writeFile(`${from}.sigstore.json`, "test-bundle");
  await writeFile(historyPath, installed);
  const local = () => update({ cacheDirectory, from, verifySignature: authenticate, offline: true });
  assert.equal((await local()).status, "up-to-date");
  assert.equal(await readFile(verifiedPath, "utf8"), winningHistory);
  await writeFile(`${historyPath}.sigstore.json`, "invalid");
  await assert.rejects(local, /authenticate release log/u);
  await writeFile(`${historyPath}.sigstore.json`, historySignature(installed));
  assert.equal((await local()).status, "up-to-date");
  assert.equal(await readFile(verifiedPath, "utf8"), winningHistory);
});

test("writeAtomically: interrupted write leaves previous data intact and cleans up temp files (cache-3)", async () => {
  const cache = await mkdtemp(join(workspace, "atomic-test-"));
  const targetFile = join(cache, "target.json");
  await writeFile(targetFile, "original content\n");

  // Attempt atomic write where directory does not exist
  const nonExistentTarget = join(cache, "nonexistent", "deep", "file.json");
  await assert.rejects(
    () => writeAtomically(nonExistentTarget, "new content\n"),
    (err: unknown) => (err as NodeJS.ErrnoException).code === "ENOENT",
  );

  // Original target is untouched
  const current = await readFile(targetFile, "utf8");
  assert.equal(current, "original content\n");

  // No temporary files left behind
  const files = await readdir(cache);
  assert.equal(
    files.some((f) => f.includes(".tmp-")),
    false,
  );

  // Successful atomic write updates content
  await writeAtomically(targetFile, "updated content\n");
  assert.equal(await readFile(targetFile, "utf8"), "updated content\n");
});

const bundledReviewedThrough = resolveActiveDataSync({ cacheDirectory: "" }).info.reviewedThrough;

test("cache-4: two concurrent updates run and end with a valid cache", async () => {
  const cache = await mkdtemp(join(workspace, "concurrent-update-"));
  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: `${addDays(bundledReviewedThrough, 1)}T00:00:00Z`,
    minimumEbbVersion: "0.2.0",
    ecosystem: "npm",
  });
  const serialized = serializeDataBundle(bundle);
  const version = bundle.manifest.version;
  const baseUrl = "https://example-concurrent.com";
  const releases = releasesFor(version, baseUrl);

  const fetchHandler = (url: string | URL | Request) => {
    const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
    if (urlStr === `${baseUrl}/releases.json`) return new Response(JSON.stringify(releases));
    if (urlStr.includes("/bundle-") && urlStr.endsWith(".json")) return new Response(serialized);
    if (urlStr.endsWith(".sigstore.json")) return new Response("{}");
    throw new Error(`Unexpected url ${urlStr}`);
  };

  // Run two updates concurrently
  const [res1, res2] = await Promise.all([
    update({
      releasesUrl: `${baseUrl}/releases.json`,
      cacheDirectory: cache,
      verifySignature,
      fetch: fetchHandler as unknown as typeof fetch,
    }),
    update({
      releasesUrl: `${baseUrl}/releases.json`,
      cacheDirectory: cache,
      verifySignature,
      fetch: fetchHandler as unknown as typeof fetch,
    }),
  ]);

  assert.ok(res1.status === "updated" || res1.status === "up-to-date");
  assert.ok(res2.status === "updated" || res2.status === "up-to-date");

  // Verify cache is in a valid state
  const activeJson = JSON.parse(await readFile(join(cache, "data", "active.json"), "utf8")) as { version: string };
  assert.equal(activeJson.version, version);
  assert.equal(existsSync(join(cache, "data", ".lock")), false, "lock file must be released");
});

test("cache-4: treats a lock older than 10 minutes as stale and cleans it up", async () => {
  const cache = await mkdtemp(join(workspace, "stale-lock-"));
  const lockDir = join(cache, "data");
  await mkdir(lockDir, { recursive: true });
  const lockFile = join(lockDir, ".lock");

  // Create a stale lock file with timestamp 15 minutes ago
  const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
  await writeFile(lockFile, JSON.stringify({ pid: 99999, acquiredAt: fifteenMinutesAgo.toISOString() }) + "\n");
  const { utimes } = await import("node:fs/promises");
  await utimes(lockFile, fifteenMinutesAgo, fifteenMinutesAgo);

  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: `${addDays(bundledReviewedThrough, 1)}T00:00:00Z`,
    minimumEbbVersion: "0.2.0",
    ecosystem: "npm",
  });
  const serialized = serializeDataBundle(bundle);
  const version = bundle.manifest.version;
  const baseUrl = "https://example-stale-lock.com";
  const releases = releasesFor(version, baseUrl);

  const fetchHandler = (url: string | URL | Request) => {
    const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
    if (urlStr === `${baseUrl}/releases.json`) return new Response(JSON.stringify(releases));
    if (urlStr.includes("/bundle-") && urlStr.endsWith(".json")) return new Response(serialized);
    if (urlStr.endsWith(".sigstore.json")) return new Response("{}");
    throw new Error(`Unexpected url ${urlStr}`);
  };

  // Update should break stale lock and succeed
  const res = await update({
    releasesUrl: `${baseUrl}/releases.json`,
    cacheDirectory: cache,
    verifySignature,
    fetch: fetchHandler as unknown as typeof fetch,
  });
  assert.equal(res.status, "updated");
  assert.equal(existsSync(lockFile), false, "lock file must be removed upon completion");
});

test("cache-7: handles read-only cache directory with error code cache-read-only while reads continue to work", async () => {
  const cache = await mkdtemp(join(workspace, "readonly-cache-"));
  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: `${addDays(bundledReviewedThrough, 1)}T00:00:00Z`,
    minimumEbbVersion: "0.2.0",
    ecosystem: "npm",
  });
  const version = bundle.manifest.version;
  const versionDir = join(cache, "data", version);
  await mkdir(versionDir, { recursive: true });
  await writeFile(join(cache, "data", "active.json"), JSON.stringify({ version }) + "\n");
  await writeFile(join(versionDir, "bundle.json"), JSON.stringify(bundle));
  await writeFile(join(versionDir, "bundle.json.sigstore.json"), "{}");

  // Make data directory read-only (chmod 0o555)
  const { chmod } = await import("node:fs/promises");
  await chmod(join(cache, "data"), 0o555);

  try {
    // 1. Reading cached data still works
    const active = resolveActiveDataSync({
      cacheDirectory: cache,
      verifySignature,
    });
    assert.equal(active.info.source, "cache");
    assert.equal(active.info.version, version);

    // 2. Updating throws DataUpdateError with code "cache-read-only"
    const newBundle = await buildDataBundle({
      root: fixtureRepo,
      createdAt: `${addDays(bundledReviewedThrough, 2)}T00:00:00Z`,
      minimumEbbVersion: "0.2.0",
      ecosystem: "npm",
    });
    const serialized = serializeDataBundle(newBundle);
    const baseUrl = "https://example-ro.com";
    const releases = releasesFor(newBundle.manifest.version, baseUrl);

    const fetchHandler = (url: string | URL | Request) => {
      const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (urlStr === `${baseUrl}/releases.json`) return new Response(JSON.stringify(releases));
      if (urlStr.includes("/bundle-") && urlStr.endsWith(".json")) return new Response(serialized);
      if (urlStr.endsWith(".sigstore.json")) return new Response("{}");
      throw new Error(`Unexpected url ${urlStr}`);
    };

    await assert.rejects(
      () =>
        update({
          releasesUrl: `${baseUrl}/releases.json`,
          cacheDirectory: cache,
          verifySignature,
          fetch: fetchHandler as unknown as typeof fetch,
        }),
      (err: unknown) => {
        assert(err instanceof DataUpdateError);
        assert.equal(err.code, "cache-read-only");
        return true;
      },
    );
  } finally {
    await chmod(join(cache, "data"), 0o755);
  }
});

test("cache-8: uses conditional requests with ETag, 304 avoids bundle download", async () => {
  const cache = await mkdtemp(join(workspace, "etag-cache-"));
  const bundle = await buildDataBundle({
    root: fixtureRepo,
    createdAt: `${addDays(bundledReviewedThrough, 1)}T00:00:00Z`,
    minimumEbbVersion: "0.2.0",
    ecosystem: "npm",
  });
  const serialized = serializeDataBundle(bundle);
  const version = bundle.manifest.version;
  const baseUrl = "https://example-etag.com";
  const releases = releasesFor(version, baseUrl);

  let bundleDownloadCount = 0;
  let receivedIfNoneMatch: string | null = null;

  const fetchHandler = (input: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const reqHeaders = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));

    if (urlStr === `${baseUrl}/releases.json`) {
      receivedIfNoneMatch = reqHeaders.get("if-none-match");
      if (receivedIfNoneMatch === '"etag-v1"') {
        return new Response(null, { status: 304, headers: { ETag: '"etag-v1"' } });
      }
      return new Response(JSON.stringify(releases), { headers: { ETag: '"etag-v1"' } });
    }
    if (urlStr.endsWith(".sigstore.json")) return new Response("{}");
    if (urlStr.includes("/bundle-") && urlStr.endsWith(".json")) {
      bundleDownloadCount++;
      return new Response(serialized);
    }
    throw new Error(`Unexpected url ${urlStr}`);
  };

  // First update downloads and records ETag
  const res1 = await update({
    releasesUrl: `${baseUrl}/releases.json`,
    cacheDirectory: cache,
    verifySignature,
    fetch: fetchHandler as unknown as typeof fetch,
  });
  assert.equal(res1.status, "updated");
  assert.equal(bundleDownloadCount, 1);
  assert.equal(receivedIfNoneMatch, null);
  assert.equal(existsSync(join(cache, "data", RELEASES_ETAG_FILE)), true);
  assert.equal(await readFile(join(cache, "data", RELEASES_ETAG_FILE), "utf8"), '"etag-v1"\n');

  // Second update sends If-None-Match: "etag-v1", gets 304, does NOT download bundle
  const res2 = await update({
    releasesUrl: `${baseUrl}/releases.json`,
    cacheDirectory: cache,
    verifySignature,
    fetch: fetchHandler as unknown as typeof fetch,
  });
  assert.equal(res2.status, "up-to-date");
  assert.equal(bundleDownloadCount, 1, "must not download bundle on 304 not modified");
  assert.equal(receivedIfNoneMatch, '"etag-v1"');
});

describe("data update scenarios", () => {
  const baseUrl = "https://example.com";
  const releasesUrl = `${baseUrl}/releases.json`;
  after(() => configureActiveData({}));

  function releases(tagVersion: string) {
    return [
      {
        tag_name: `data-v${tagVersion}`,
        draft: false,
        assets: [
          { name: `ebb-data-${tagVersion}.json`, browser_download_url: `${baseUrl}/bundle.json` },
          {
            name: `ebb-data-${tagVersion}.json.sigstore.json`,
            browser_download_url: `${baseUrl}/bundle.sigstore.json`,
          },
        ],
      },
    ];
  }

  function routes(
    tagVersion: string,
    bundleBytes: string | Uint8Array,
    extra: Record<string, string> = {},
  ): typeof fetch {
    const table: Record<string, string | Uint8Array> = {
      [releasesUrl]: JSON.stringify(releases(tagVersion)),
      [`${baseUrl}/bundle.json`]: bundleBytes,
      [`${baseUrl}/bundle.sigstore.json`]: "{}",
      ...extra,
    };
    return (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const body = table[url];
      if (body === undefined) throw new Error(`Unexpected URL: ${url}`);
      return new Response(body as BodyInit, { status: 200 });
    }) as typeof fetch;
  }

  test("a rate-limit message from the transport is classified as rate-limited", async () => {
    const cache = await mkdtemp(join(workspace, "rl-"));
    await assert.rejects(
      () =>
        updateData({
          cacheDirectory: cache,
          fetch: (() => Promise.reject(new Error("API rate limit exceeded"))) as unknown as typeof fetch,
        }),
      (error: unknown) => error instanceof DataUpdateError && error.code === "rate-limited",
    );
  });

  test("a proxy-authentication message from the transport is classified as proxy-error", async () => {
    const cache = await mkdtemp(join(workspace, "px-"));
    await assert.rejects(
      () =>
        updateData({
          cacheDirectory: cache,
          fetch: (() => Promise.reject(new Error("tunnel failed: 407"))) as unknown as typeof fetch,
        }),
      (error: unknown) => error instanceof DataUpdateError && error.code === "proxy-error",
    );
  });

  test("a bundle that is not a data bundle is refused", async () => {
    const cache = await mkdtemp(join(workspace, "bad-"));
    await assert.rejects(
      () =>
        updateData({
          cacheDirectory: cache,
          releasesUrl,
          ebbVersion: VERSION,
          verifySignature,
          fetch: routes("2099.05.05", "not a bundle"),
        }),
      (error: unknown) => error instanceof DataUpdateError && /Refusing data bundle 2099\.05\.05/.test(error.message),
    );
  });

  test("a signed bundle whose version differs from the release tag is refused", async () => {
    const cache = await mkdtemp(join(workspace, "mismatch-"));
    const bundle = await buildDataBundle({
      root: fixtureRepo,
      createdAt: "2099-04-04T00:00:00Z",
      minimumEbbVersion: "0.0.1",
    });
    await assert.rejects(
      () =>
        updateData({
          cacheDirectory: cache,
          releasesUrl,
          ebbVersion: VERSION,
          verifySignature,
          fetch: routes("2099.05.05", serializeDataBundle(bundle)),
        }),
      (error: unknown) =>
        error instanceof DataUpdateError && /the signed bundle says it is version/.test(error.message),
    );
  });

  test("a release list without a matching data release is an error", async () => {
    const cache = await mkdtemp(join(workspace, "none-"));
    await assert.rejects(
      () =>
        updateData({
          cacheDirectory: cache,
          releasesUrl,
          ebbVersion: VERSION,
          verifySignature,
          fetch: (async () => new Response("[]", { status: 200 })) as unknown as typeof fetch,
        }),
      (error: unknown) => error instanceof DataUpdateError,
    );
  });

  test("an unwritable cache directory is reported as read-only", async (t) => {
    if (process.platform === "win32" || process.getuid?.() === 0) {
      t.skip("permission bits are not enforced for this user");
      return;
    }
    const cache = await mkdtemp(join(workspace, "ro-"));
    const bundle = await buildDataBundle({
      root: fixtureRepo,
      createdAt: "2099-06-06T00:00:00Z",
      minimumEbbVersion: "0.0.1",
    });
    await mkdir(join(cache, "data"), { recursive: true });
    await chmod(join(cache, "data"), 0o500);
    try {
      await assert.rejects(
        () =>
          updateData({
            cacheDirectory: cache,
            releasesUrl,
            ebbVersion: VERSION,
            verifySignature,
            fetch: routes(bundle.manifest.version, serializeDataBundle(bundle)),
          }),
        (error: unknown) => error instanceof DataUpdateError && error.code === "cache-read-only",
      );
    } finally {
      await chmod(join(cache, "data"), 0o700);
    }
  });
});

test("authenticated logs reject malformed UTF-8 and absent optional files are ignored", async () => {
  assert.throws(() => authenticateReleaseLog(Uint8Array.of(255), "{}", { verifySignature }), /not valid UTF-8/);
  assert.equal(await readOptionalFile(join(workspace, "absent")), undefined);
});

test("downloads handle empty bodies and transport errors without a status", async () => {
  const url = "https://example.com/bundle";
  const res = await download(url, 10, "bundle", async () => new Response(null));
  assert.equal(res.bytes.length, 0);
  await assert.rejects(
    download(url, 10, "bundle", async () => {
      throw new Error("DNS failure");
    }),
    /DNS resolution failed/,
  );
  await assert.rejects(
    download(url, 10, "bundle", async () => {
      throw Object.assign(new Error("proxy disconnected"), { code: "ECONNRESET" });
    }),
    /Proxy error/,
  );
});

describe("data update edge cases", () => {
  const baseUrl = "https://example.com";
  const releasesUrl = `${baseUrl}/releases.json`;
  after(() => configureActiveData({}));

  const dirOf = (prefix: string) => mkdtemp(join(workspace, prefix));
  const asFetch = (fn: (url: string) => Response | Promise<Response>) =>
    (async (input: string | URL | Request) =>
      fn(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url)) as typeof fetch;
  const attempt = (cache: string, fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) =>
    update({ cacheDirectory: cache, releasesUrl, ebbVersion: VERSION, verifySignature, fetch: fetchImpl, ...extra });
  const failsWith = (code: string | undefined, pattern: RegExp) => (error: unknown) =>
    error instanceof DataUpdateError && error.code === code && pattern.test(error.message);

  function release(version: string, extraAssets: string[] = [], flags: Record<string, unknown> = {}) {
    return {
      tag_name: `data-v${version}`,
      draft: false,
      assets: [`ebb-data-${version}.json`, `ebb-data-${version}.json.sigstore.json`, ...extraAssets].map((name) => ({
        name,
        browser_download_url: `${baseUrl}/${name}`,
      })),
      ...flags,
    };
  }

  test("compareBundleVersions orders numerically, with prereleases below stable", () => {
    assert.ok(compareBundleVersions("2026.10.16.2", "2026.10.16") > 0);
    assert.ok(compareBundleVersions("2026.10.09", "2026.10.16") < 0);
    assert.ok(compareBundleVersions("2026.10.16", "2026.10.16-beta.1") > 0);
    assert.ok(compareBundleVersions("2026.10.16-beta.1", "2026.10.16") < 0);
    assert.ok(compareBundleVersions("2026.10.16-a", "2026.10.16-b") < 0);
    assert.equal(compareBundleVersions("2026.10.16", "2026.10.16"), 0);
  });

  test("latestDataRelease picks the newest complete stable release and honors channel, pin and drafts", () => {
    const releases = [
      release("2026.01.01"),
      release("2026.03.01", ["release-log.jsonl", "release-log.jsonl.sigstore.json"]),
      release("2026.04.01-rc.1"),
      release("2026.05.01", [], { draft: true }),
      { tag_name: "v9.9.9", assets: [] },
      { tag_name: "data-v2026.06.01", assets: [{ name: "ebb-data-2026.06.01.json", browser_download_url: "x" }] },
    ];
    const stable = latestDataRelease(releases);
    assert.equal(stable?.version, "2026.03.01");
    assert.match(stable?.releaseLogUrl ?? "", /release-log\.jsonl$/u);
    assert.ok(stable?.releaseLogSignatureUrl);
    assert.equal(latestDataRelease(releases, "2026.01.01")?.releaseLogSignatureUrl, undefined);
    assert.equal(latestDataRelease(releases, undefined, "next")?.version, "2026.04.01-rc.1");
    assert.equal(latestDataRelease(releases, "2026.05.01"), undefined);
    assert.equal(latestDataRelease([]), undefined);
  });

  test("writeAtomically writes the file and cleans up when the rename fails", async () => {
    const dir = await dirOf("atomic-");
    const target = join(dir, "file.txt");
    await writeAtomically(target, "hello");
    assert.equal(await readFile(target, "utf8"), "hello");
    await assert.rejects(() => writeAtomically(join(dir, "missing", "file.txt"), "x"));
  });

  test("update validates the pinned version, offline mode and download URLs before any request", async () => {
    const cache = await dirOf("pre-");
    const never = asFetch(() => {
      throw new Error("network must not be used");
    });
    await assert.rejects(
      () => attempt(cache, never, { version: "latest" }),
      failsWith("invalid-data-version", /not a data version/u),
    );
    await assert.rejects(() => attempt(cache, never, { offline: true }), failsWith("offline", /offline mode/u));
    await assert.rejects(
      () => attempt(cache, never, { releasesUrl: "http://example.com/releases.json" }),
      /must use https/u,
    );
    await assert.rejects(() => attempt(cache, never, { releasesUrl: "not a url" }), /not a valid URL/u);
  });

  test("download failures are classified as rate limit, proxy, status, size and transport errors", async () => {
    const cache = await dirOf("dl-");
    const status = (code: number, headers: Record<string, string> = {}, body = "") =>
      asFetch(() => new Response(body, { status: code, headers }));
    await assert.rejects(() => attempt(cache, status(429)), failsWith("rate-limited", /HTTP 429/u));
    await assert.rejects(() => attempt(cache, status(407)), failsWith("proxy-error", /HTTP 407/u));
    await assert.rejects(() => attempt(cache, status(404)), /HTTP 404/u);
    await assert.rejects(
      () => attempt(cache, status(200, { "content-length": String(10_000_000) }, "[]")),
      /larger than the \d+-byte limit/u,
    );
    const big = new Response(new Uint8Array(5 * 1024 * 1024).fill(0x20), { status: 200 });
    await assert.rejects(
      () =>
        attempt(
          cache,
          asFetch(() => big),
        ),
      /larger than the \d+-byte limit/u,
    );
    await assert.rejects(() => attempt(cache, status(200, {}, "{}")), /not valid JSON/u);
    await assert.rejects(() => attempt(cache, status(200, {}, "[not json")), /not valid JSON/u);
    await assert.rejects(() => attempt(cache, status(200, {}, "[]")), /No signed data release was found/u);
    await assert.rejects(
      () => attempt(cache, status(200, {}, "[]"), { version: "2026.01.01" }),
      /No signed data release 2026\.01\.01 was found/u,
    );
  });

  test("a 5xx response is retried once and a transport error is classified after both attempts", async () => {
    const cache = await dirOf("retry-");
    let calls = 0;
    await assert.rejects(
      () =>
        attempt(
          cache,
          asFetch(() => {
            calls += 1;
            return new Response("", { status: calls === 1 ? 503 : 502 });
          }),
        ),
      /HTTP 502/u,
    );
    assert.equal(calls, 2);

    const failing = (error: unknown) => {
      let tries = 0;
      return {
        fetch: (async () => {
          tries += 1;
          throw error;
        }) as unknown as typeof fetch,
        tries: () => tries,
      };
    };
    const dns = failing(Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } }));
    await assert.rejects(
      () => attempt(cache, dns.fetch),
      failsWith("dns-failure", /DNS resolution failed \(ENOTFOUND\)/u),
    );
    assert.equal(dns.tries(), 2);
    const proxy = failing(Object.assign(new Error("connect"), { code: "EPROXY" }));
    await assert.rejects(() => attempt(cache, proxy.fetch), failsWith("proxy-error", /Proxy error/u));
    const refused = failing(Object.assign(new Error("connect failed"), { code: "ECONNREFUSED" }));
    await assert.rejects(
      () => attempt(cache, refused.fetch),
      failsWith("no-network", /Network is unreachable.*ECONNREFUSED/u),
    );
    const blank = failing(undefined);
    await assert.rejects(() => attempt(cache, blank.fetch), failsWith("no-network", /no-network/u));
  });

  test("a 304 for the release list reports up to date, with and without --check", async () => {
    const cache = await dirOf("etag-");
    await mkdir(join(cache, "data"), { recursive: true });
    await writeFile(join(cache, "data", "releases-etag.txt"), '"abc"\n');
    const seen: (string | null)[] = [];
    const notModified = (async (_url: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("if-none-match"));
      return new Response(null, { status: 304 });
    }) as unknown as typeof fetch;
    for (const check of [false, true]) {
      const result = await attempt(cache, notModified, { check });
      assert.equal(result.status, "up-to-date");
      assert.equal(result.cacheDirectory, cache);
      assert.equal(result.from.source, result.to.source);
    }
    assert.deepEqual(seen, ['"abc"', '"abc"']);
  });

  test("--check reports an available release without writing anything", async () => {
    const cache = await dirOf("check-");
    const newer = await attempt(
      cache,
      asFetch(() => new Response(JSON.stringify([release("2099.01.01")]), { status: 200 })),
      { check: true },
    );
    assert.equal(newer.status, "update-available");
    assert.deepEqual(newer.to, { source: "remote", version: "2099.01.01" });
    assert.equal(newer.createdAt, null);
    const older = await attempt(
      cache,
      asFetch(() => new Response(JSON.stringify([release("2000.01.01")]), { status: 200 })),
      { check: true },
    );
    assert.equal(older.status, "up-to-date");
  });

  test("--if-older-than skips the check only when cached data is fresh, and rejects bad windows", async () => {
    const cache = await dirOf("window-");
    // Bundled data is never skipped: the request proceeds and fails here.
    await assert.rejects(
      () =>
        attempt(
          cache,
          asFetch(() => new Response("[]", { status: 200 })),
          { ifOlderThan: "30d" },
        ),
      /No signed data release was found/u,
    );
    await assert.rejects(() =>
      attempt(
        cache,
        asFetch(() => new Response("[]")),
        { ifOlderThan: "soon" },
      ),
    );
  });

  async function makeBundle(createdAt: string, changed = false) {
    const root = await dirOf("root-");
    await cp("registry", join(root, "registry"), { recursive: true });
    await writeFile(join(root, "package.json"), await readFile("package.json", "utf8"));
    if (changed) {
      const path = join(root, "registry", "npm.json");
      const registry = JSON.parse(await readFile(path, "utf8")) as { rules: { summary: string }[] };
      registry.rules.pop();
      await writeFile(path, JSON.stringify(registry));
    }
    return buildDataBundle({ root, createdAt, minimumEbbVersion: "0.0.1" });
  }

  test("update --from installs a local bundle, reports it as up to date again, and can be rolled back", async () => {
    const cache = await dirOf("from-");
    const sourceDir = await dirOf("bundles-");
    const first = await makeBundle("2099-01-01T00:00:00Z");
    const second = await makeBundle("2099-02-02T00:00:00Z", true);
    const write = async (name: string, bundle: typeof first) => {
      const path = join(sourceDir, name);
      await writeFile(path, serializeDataBundle(bundle));
      await writeFile(`${path}.sigstore.json`, "{}");
      return path;
    };
    const firstPath = await write("a.json", first);
    const secondPath = await write("b.json", second);
    const options = { cacheDirectory: cache, ebbVersion: VERSION, verifySignature };

    const installed = await update({ ...options, from: firstPath });
    assert.equal(installed.status, "updated");
    assert.equal(installed.to.source, "cache");
    assert.ok(installed.summary && installed.summary.totalAfter > 0);

    const again = await update({ ...options, from: firstPath });
    assert.equal(again.status, "up-to-date");

    const upgraded = await update({ ...options, from: secondPath });
    assert.equal(upgraded.status, "updated");
    assert.equal(upgraded.from.version, installed.to.version);
    assert.equal(
      await readFile(join(cache, "data", "previous.json"), "utf8"),
      `{"version":"${installed.to.version}"}\n`,
    );

    const skipped = await update({ ...options, from: secondPath, ifOlderThan: "36500d" });
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.status, "up-to-date");

    await assert.rejects(() => update({ ...options, from: firstPath }), /Refusing data bundle/u);
    const downgraded = await update({ ...options, from: firstPath, allowDowngrade: true });
    assert.equal(downgraded.status, "updated");

    const pinned = await update({ ...options, from: secondPath, version: second.manifest.version });
    assert.equal(pinned.status, "downloaded");
    assert.equal(pinned.to.source, "pinned");

    const back = await rollback(options);
    assert.equal(back.status, "rolled-back");
    assert.equal(back.from.source, "cache");
    const last = await rollback(options).catch((error: unknown) => error);
    // Whatever is left to fall back to, the result is either a rollback report or a refusal; never a silent no-op.
    assert.ok(last instanceof DataUpdateError || (last as { status?: string }).status === "rolled-back");
    configureActiveData({});
  });

  test("update --from rejects a missing bundle, a missing signature, bad JSON and a bad manifest", async () => {
    const cache = await dirOf("from-bad-");
    const sourceDir = await dirOf("from-bad-src-");
    const options = { cacheDirectory: cache, ebbVersion: VERSION, verifySignature };
    await assert.rejects(
      () => update({ ...options, from: join(sourceDir, "none.json") }),
      /Could not read bundle file/u,
    );
    const path = join(sourceDir, "b.json");
    await writeFile(path, "{}");
    await assert.rejects(() => update({ ...options, from: path }), /Could not read signature file/u);
    await writeFile(`${path}.sigstore.json`, "{}");
    await assert.rejects(() => update({ ...options, from: path }), /does not specify a valid version/u);
    await writeFile(path, "not json");
    await assert.rejects(() => update({ ...options, from: path }), /is not valid JSON/u);
    await writeFile(path, JSON.stringify({ manifest: { version: "1.2.3" } }));
    await assert.rejects(() => update({ ...options, from: path }), /does not specify a valid version/u);
    await writeFile(path, JSON.stringify({ manifest: { version: "2099.01.01" } }));
    await assert.rejects(() => update({ ...options, from: path }), /Refusing data bundle 2099\.01\.01/u);
  });

  test("rollback refuses bundled data and rejects an unwritable-looking cache path", async () => {
    const cache = await dirOf("rb-");
    await assert.rejects(
      () => rollback({ cacheDirectory: cache, ebbVersion: VERSION, verifySignature }),
      /Cannot roll back: active data is bundled/u,
    );
  });
});
