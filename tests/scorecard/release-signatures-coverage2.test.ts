import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { after, before, test } from "node:test";

const tool = resolve("dist/tools/scorecard/release-signatures.js");
const names = ["SHA256SUMS", "cutoff-questions.json", "cutoff-raw-openai-gpt-4.1-mini-2025-04-14.json"];
const bundle = (name: string) => `${name}.sigstore.json`;

// The pinned originals cannot be reproduced offline, so the preload stands in for the downloaded files and their
// SHA-256 results. Everything after the digest comparison (cosign, the GitHub API, the upload) runs unchanged.
const preload = `import { createRequire, syncBuiltinESMExports } from "node:module";
const require = createRequire(import.meta.url);
const fs = require("node:fs");
const crypto = require("node:crypto");
const pinned = {
  SHA256SUMS: "f29ff0decf5a4d1243822b79c214e37462a5910feffbdf22b0f12853c49dde5a",
  "cutoff-questions.json": "d51e386ff1c05e3d25d955e03951c01aed12773e1ce72ec1b156801359d054f9",
  "cutoff-raw-openai-gpt-4.1-mini-2025-04-14.json": "e635387c20d910db530e4522316fbc627a4660b773407d568d0f0c24c435e30d",
};
const sums = Object.entries(pinned).filter(([name]) => name !== "SHA256SUMS").map(([name, digest]) => digest + "  " + name).join("\\n") + "\\n";
const read = fs.readFileSync;
fs.readFileSync = (path, options) => {
  const name = String(path).split("/").at(-1);
  if (name in pinned) return options ? (name === "SHA256SUMS" ? sums : "stub") : Buffer.from("PINNED:" + name);
  if (name.endsWith(".sigstore.json")) return "bundle:" + name;
  return read(path, options);
};
const create = crypto.createHash;
crypto.createHash = (algorithm) => {
  const real = create(algorithm);
  let forced;
  const wrapper = {
    update(data) {
      const text = Buffer.isBuffer(data) ? data.toString() : String(data);
      if (text.startsWith("PINNED:")) forced = pinned[text.slice(7)];
      real.update(data);
      return wrapper;
    },
    digest: (encoding) => (forced && encoding === "hex" ? forced : real.digest(encoding)),
  };
  return wrapper;
};
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  fs.appendFileSync(process.env.FAKE_MARK, "upload " + url.searchParams.get("name") + " " + url.pathname + " " + init.method + " " + init.headers.authorization + "\\n");
  const name = url.searchParams.get("name");
  const digest = process.env.STUB_BAD_DIGEST ? "sha256:" + "0".repeat(64) : "sha256:" + create("sha256").update(init.body).digest("hex");
  return new Response(JSON.stringify({ id: 1, name, digest }), { status: Number(process.env.STUB_STATUS ?? 201) });
};
syncBuiltinESMExports();
`;

const fakeGh = `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, "gh " + a.join(" ") + "\\n");
if (a[0] === "api") {
  const counter = process.env.FAKE_LOG + ".calls";
  const calls = (fs.existsSync(counter) ? Number(fs.readFileSync(counter, "utf8")) : 0) + 1;
  fs.writeFileSync(counter, String(calls));
  const switched = calls >= Number(process.env.FAKE_SWITCH_AT ?? 1000);
  const release = JSON.parse(fs.readFileSync(switched ? process.env.FAKE_API_AFTER : process.env.FAKE_API, "utf8"));
  if (!process.env.FAKE_NEVER_SIGNED) {
    for (const line of fs.readFileSync(process.env.FAKE_MARK, "utf8").split("\\n")) {
      const name = line.split(" ")[1];
      if (name) release.assets.push({ id: 700 + release.assets.length, name, digest: "sha256:" + "c".repeat(64) });
    }
  }
  console.log(JSON.stringify(release));
}
`;
const fakeCosign = `#!/usr/bin/env node
require("fs").appendFileSync(process.env.FAKE_LOG, "cosign " + process.argv.slice(2).join(" ") + "\\n");
`;

let bin: string;
let work: string;
let counter = 0;
type Release = { assets: { id: number; name: string; digest: string }[] };

before(async () => {
  bin = await mkdtemp(join(tmpdir(), "ebb-fake-bin-"));
  work = await mkdtemp(join(tmpdir(), "ebb-fake-work-"));
  for (const [name, body] of [
    ["gh", fakeGh],
    ["cosign", fakeCosign],
  ] as const) {
    await writeFile(join(bin, name), body);
    await chmod(join(bin, name), 0o755);
  }
  await writeFile(join(work, "preload.mjs"), preload);
});

after(async () => {
  await rm(bin, { recursive: true, force: true });
  await rm(work, { recursive: true, force: true });
});

async function release(signed: string[]) {
  const base = JSON.parse(
    await readFile("tests/scorecard/fixtures/december-2026-cutoff-assets.json", "utf8"),
  ) as Release;
  base.assets.push(
    ...signed.map((name, id) => ({ id: 900 + id, name: bundle(name), digest: `sha256:${"c".repeat(64)}` })),
  );
  const file = join(work, `release-${counter++}.json`);
  await writeFile(file, JSON.stringify(base));
  return file;
}

const appendEnv = {
  GITHUB_REPOSITORY: "velella-sh/ebb",
  GITHUB_REF: "refs/heads/main",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_WORKFLOW_REF: "velella-sh/ebb/.github/workflows/sign-release-assets.yml@refs/heads/main",
  GH_TOKEN: "token-value",
};

async function run(mode: string, files: { before: string; after?: string }, env: Record<string, string> = {}) {
  const id = counter++;
  const log = join(work, `log-${id}.txt`);
  const mark = join(work, `mark-${id}.txt`);
  await writeFile(log, "");
  await writeFile(mark, "");
  const result = spawnSync(process.execPath, ["--import", join(work, "preload.mjs"), tool, mode], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
      FAKE_LOG: log,
      FAKE_MARK: mark,
      FAKE_API: files.before,
      FAKE_API_AFTER: files.after ?? files.before,
      ...env,
    },
  });
  const lines = async (file: string) => (await readFile(file, "utf8")).trim().split("\n").filter(Boolean);
  return { ...result, commands: await lines(log), uploads: await lines(mark) };
}

test("check-cutoff verifies the pinned originals and every existing signature bundle", async () => {
  const none = await run("check-cutoff", { before: await release([]) });
  assert.equal(none.status, 0, none.stderr);
  assert.match(none.stdout, /Verified 3 original assets and 0 existing signatures\./);
  assert.equal(none.commands.filter((line) => line.startsWith("cosign")).length, 0);

  const some = await run("check-cutoff", { before: await release([names[1]!, names[2]!]) });
  assert.equal(some.status, 0, some.stderr);
  assert.match(some.stdout, /Verified 3 original assets and 2 existing signatures\./);
  const verified = some.commands.filter((line) => line.startsWith("cosign verify-blob"));
  assert.equal(verified.length, 2);
  assert.ok(verified.every((line) => line.includes("sign-release-assets.yml@refs/heads/main")));
  assert.ok(
    verified.every((line) =>
      /--certificate-oidc-issuer\s+https:\/\/token\.actions\.githubusercontent\.com(\s|$)/.test(line),
    ),
  );
  assert.ok(some.commands.some((line) => line.includes(`--pattern ${bundle(names[1]!)}`)));
});

test("append-cutoff with nothing pending changes nothing", async () => {
  const complete = await release(names);
  const result = await run("append-cutoff", { before: complete });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Verified 3 original assets and 3 existing signatures\./);
  assert.deepEqual(result.uploads, []);
});

test("appending is refused outside the exact manual main workflow", async () => {
  const files = { before: await release([]) };
  for (const change of [
    { GITHUB_REPOSITORY: "someone/fork" },
    { GITHUB_REF: "refs/heads/topic" },
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_WORKFLOW_REF: "velella-sh/ebb/.github/workflows/other.yml@refs/heads/main" },
    { GH_TOKEN: "" },
  ]) {
    const result = await run("append-cutoff", files, { ...appendEnv, ...change });
    assert.equal(result.status, 1, JSON.stringify(change));
    assert.match(result.stderr, /Appending is permitted only from the repository's exact manual main workflow/);
    assert.deepEqual(result.uploads, []);
    assert.equal(result.commands.filter((line) => line.startsWith("cosign sign-blob")).length, 0);
  }
});

test("append-cutoff signs, verifies and uploads each pending bundle as the workflow", async () => {
  const files = { before: await release([]), after: await release(names) };
  const result = await run("append-cutoff", files, appendEnv);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Appended 3 verified signature bundles\./);
  const signed = result.commands.filter((line) => line.startsWith("cosign sign-blob"));
  assert.deepEqual(
    signed,
    names.map((name) => `cosign sign-blob --yes --bundle ${bundle(name)} ${name}`),
  );
  assert.equal(result.commands.filter((line) => line.startsWith("cosign verify-blob")).length, 3);
  assert.deepEqual(
    result.uploads,
    names.map(
      (name) => `upload ${bundle(name)} /repos/velella-sh/ebb/releases/469641479/assets POST Bearer token-value`,
    ),
  );
});

test("append-cutoff stops on rejected uploads, wrong bytes, collisions and unsigned leftovers", async () => {
  const files = { before: await release([]), after: await release(names) };
  const rejected = await run("append-cutoff", files, { ...appendEnv, STUB_STATUS: "422" });
  assert.equal(rejected.status, 1);
  assert.match(
    rejected.stderr,
    /GitHub did not append cutoff-questions\.json\.sigstore\.json|GitHub did not append SHA256SUMS\.sigstore\.json \(HTTP 422\)/,
  );

  const wrong = await run("append-cutoff", files, { ...appendEnv, STUB_BAD_DIGEST: "1" });
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /GitHub did not confirm the expected bytes for SHA256SUMS\.sigstore\.json/);

  const collision = await run("append-cutoff", files, { ...appendEnv, FAKE_SWITCH_AT: "2" });
  assert.equal(collision.status, 1);
  assert.match(collision.stderr, /Release asset collision for SHA256SUMS\.sigstore\.json/);
  assert.deepEqual(collision.uploads, []);

  const never = await run("append-cutoff", { before: files.before }, { ...appendEnv, FAKE_NEVER_SIGNED: "1" });
  assert.equal(never.status, 1);
  assert.match(never.stderr, /The cutoff release is still missing signature bundles/);
  assert.equal(never.uploads.length, 3);
});
