import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { runCli } from "../src/cli.js";
import { buildLineIndex, type IndexRow } from "../tools/release/build-line-index.js";

const directory = mkdtempSync(join(tmpdir(), "ebb-timeline-"));
after(() => rmSync(directory, { recursive: true, force: true }));

const observed = "2026-12-20";
const row = (name: string, line: string, state: IndexRow["state"], date: string, version: string): IndexRow => ({
  purl: `pkg:npm/${name}`,
  line,
  state,
  date,
  url: `https://www.npmjs.com/package/${name}/v/${version}`,
  observed,
});
const lines = join(directory, "lines.idx");
writeFileSync(
  lines,
  buildLineIndex([
    row("request", "2", "quiet", "2020-02-11", "2.88.2"),
    row("demo-active", "1", "active", "2026-11-01", "1.2.0"),
    row("demo-old", "1", "superseded", "2024-03-02", "1.4.0"),
  ]),
);
const bom = join(directory, "bom.json");
writeFileSync(
  bom,
  JSON.stringify({
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    components: ["demo-active@1.2.0", "demo-old@1.4.0", "demo-unknown@3.0.0", "request@2.88.2"].map((id) => ({
      purl: `pkg:npm/${id}`,
    })),
  }),
);

async function run(...args: string[]) {
  let stdout = "";
  let stderr = "";
  const exit = await runCli(args, {
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
  });
  return { exit, stdout, stderr };
}
const view = (stdout: string) => stdout.slice(stdout.indexOf("\nTimeline\n"));
const request = `pkg:npm/request@2.88.2
  official: deprecated 2020-02-11
  releases: quiet (line 2)
    last 2020-02-11, seen 2026-12-20
`;
const footer = `
quiet: no release in the past year.
It is not end of life.
`;

test("an SBOM shows each case in a narrow view without color", async () => {
  const { exit, stdout } = await run("check-all", bom, "--lines", lines, "--as-of", "2026-12-27", "--color");
  assert.equal(exit, 1);
  const timeline = view(stdout);
  assert.equal(
    timeline,
    `
Timeline

${request}
pkg:npm/demo-active@1.2.0
  official: no data
  releases: active (line 1)
    last 2026-11-01, seen 2026-12-20

pkg:npm/demo-old@1.4.0
  official: no data
  releases: superseded (line 1)
    last 2024-03-02, seen 2026-12-20

pkg:npm/demo-unknown@3.0.0
  official: no data
  releases: unknown (line 3)
${footer}`,
  );
  assert.ok(timeline.split("\n").every((line) => line.length <= 40));
});

test("check appends the view and keeps the rest of its output", async () => {
  const args = ["check", "pkg:npm/request@2.88.2", "--as-of", "2026-12-27"];
  const plain = await run(...args);
  const timed = await run(...args, "--lines", lines);
  assert.equal(timed.exit, plain.exit);
  assert.equal(timed.stdout, `${plain.stdout}\nTimeline\n\n${request}${footer}`);
});

test("JSON only adds lineState, which the result schema accepts", async () => {
  const ajv = new Ajv2020({ strict: false });
  (addFormats as unknown as (instance: Ajv2020) => void)(ajv);
  const validate = ajv.compile(JSON.parse(readFileSync("schemas/result.v1.schema.json", "utf8")) as object);
  const args = ["check", "pkg:npm/request@2.88.2", "--as-of", "2026-12-27", "--json"];
  const plain = JSON.parse((await run(...args)).stdout) as object;
  const { lineState, ...rest } = JSON.parse((await run(...args, "--lines", lines)).stdout) as Record<string, unknown>;
  assert.deepEqual(rest, plain);
  assert.ok(validate({ ...rest, lineState }), ajv.errorsText(validate.errors));
});

test("an unsupported format or an unreadable index is refused", async () => {
  const markdown = await run("check-all", bom, "--lines", lines, "--format", "markdown");
  assert.equal(markdown.exit, 2);
  assert.match(markdown.stderr, /--lines needs text or JSON output/u);
  for (const file of [bom, join(directory, "missing.idx")]) {
    const result = await run("check", "pkg:npm/request@2.88.2", "--lines", file);
    assert.equal(result.exit, 2);
    assert.equal(result.stdout, "");
  }
});
