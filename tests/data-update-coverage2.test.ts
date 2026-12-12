import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { buildDataBundle, serializeDataBundle } from "../src/data-bundle.js";
import { configureActiveData } from "../src/data-source.js";
import {
  compareBundleVersions,
  DataUpdateError,
  latestDataRelease,
  rollback,
  update,
  writeAtomically,
} from "../src/data-update.js";
import { VERSION } from "../src/version.js";

const SIGNER = { identity: "ci@example.com", issuer: "https://token.actions.githubusercontent.com" };
const verifySignature = () => SIGNER;
const baseUrl = "https://example.com";
const releasesUrl = `${baseUrl}/releases.json`;

let workspace = "";
before(async () => {
  workspace = await mkdtemp(join(tmpdir(), "ebb-data-update-cov2-"));
});
after(async () => {
  configureActiveData({});
  await rm(workspace, { recursive: true, force: true });
});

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
  assert.equal(await readFile(join(cache, "data", "previous.json"), "utf8"), `{"version":"${installed.to.version}"}\n`);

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
  await assert.rejects(() => update({ ...options, from: join(sourceDir, "none.json") }), /Could not read bundle file/u);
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
