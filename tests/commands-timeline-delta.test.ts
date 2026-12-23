import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const bin = resolve("dist/src/bin.js");
const run = promisify(execFile);

async function ebb(...args: string[]) {
  try {
    return { code: 0, ...(await run(process.execPath, [bin, ...args])) };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

test("timeline prints the same consequences as text, markdown and JSON", async () => {
  const args = ["timeline", "pkg:generic/nodejs", "20.0.0", "--as-of", "2026-12-20"];
  const json = await ebb(...args, "--format", "json");
  assert.equal(json.code, 0, json.stderr);
  const { milestones } = JSON.parse(json.stdout) as { milestones: { id: string }[] };
  const text = await ebb(...args);
  const markdown = await ebb(...args, "--format", "markdown");
  for (const { id } of milestones) assert.ok(text.stdout.includes(id), id);
  assert.match(markdown.stdout, /\| Date \| Event \| Operation \|/u);
  const empty = await ebb("timeline", "pkg:npm/ebb-has-no-rules", "1.0.0");
  assert.match(empty.stdout, /\(none\)/u);
  assert.match((await ebb("timeline", "pkg:npm/ebb-has-no-rules", "1.0.0", "--format", "markdown")).stdout, /—/u);
  assert.notEqual((await ebb("timeline")).code, 0);
});

test("verify refuses a data delta without a matching base or a real signature", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-delta-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const [vector] = JSON.parse(await readFile("conformance/vectors/incremental-data-updates.json", "utf8")) as {
    input: {
      delta: { manifest: { target: { signature: { name: string } } } };
      baseBase64: string;
      signatureBase64: string;
    };
  }[];
  const { delta, baseBase64, signatureBase64 } = vector!.input;
  const file = join(directory, "update.delta.json");
  const base = join(directory, "base.json");
  await writeFile(file, JSON.stringify(delta));
  await writeFile(base, Buffer.from(baseBase64, "base64"));
  await writeFile(join(directory, "wrong.json"), "{}");

  assert.match((await ebb("verify", file)).stderr + (await ebb("verify", file)).stdout, /Signature file not found/u);
  await writeFile(join(directory, delta.manifest.target.signature.name), Buffer.from(signatureBase64, "base64"));
  for (const extra of [[], ["--base", join(directory, "wrong.json")], ["--base", base]]) {
    const result = await ebb("verify", file, ...extra, "--json");
    assert.notEqual(result.code, 0, result.stdout);
  }
});
