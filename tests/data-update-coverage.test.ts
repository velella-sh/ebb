import assert from "node:assert/strict";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { buildDataBundle, serializeDataBundle } from "../src/data-bundle.js";
import { configureActiveData } from "../src/data-source.js";
import { DataUpdateError, updateData } from "../src/data-update.js";
import { VERSION } from "../src/version.js";

const SIGNER = { identity: "ci@example.com", issuer: "https://token.actions.githubusercontent.com" };
const verifySignature = () => SIGNER;
const baseUrl = "https://example.com";
const releasesUrl = `${baseUrl}/releases.json`;

let workspace = "";
let repo = "";

before(async () => {
  workspace = await mkdtemp(join(tmpdir(), "ebb-data-update-cov-"));
  repo = join(workspace, "repo");
  await cp(resolve("registry"), join(repo, "registry"), { recursive: true });
  await writeFile(join(repo, "package.json"), await readFile(resolve("package.json"), "utf8"));
});

after(async () => {
  configureActiveData({});
  if (workspace) {
    await chmod(workspace, 0o700).catch(() => undefined);
    await rm(workspace, { recursive: true, force: true });
  }
});

function releases(tagVersion: string) {
  return [
    {
      tag_name: `data-v${tagVersion}`,
      draft: false,
      assets: [
        { name: `ebb-data-${tagVersion}.json`, browser_download_url: `${baseUrl}/bundle.json` },
        { name: `ebb-data-${tagVersion}.json.sigstore.json`, browser_download_url: `${baseUrl}/bundle.sigstore.json` },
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
  const bundle = await buildDataBundle({ root: repo, createdAt: "2099-04-04T00:00:00Z", minimumEbbVersion: "0.0.1" });
  await assert.rejects(
    () =>
      updateData({
        cacheDirectory: cache,
        releasesUrl,
        ebbVersion: VERSION,
        verifySignature,
        fetch: routes("2099.05.05", serializeDataBundle(bundle)),
      }),
    (error: unknown) => error instanceof DataUpdateError && /the signed bundle says it is version/.test(error.message),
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
  const bundle = await buildDataBundle({ root: repo, createdAt: "2099-06-06T00:00:00Z", minimumEbbVersion: "0.0.1" });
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
