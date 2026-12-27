import { toolWorkspace } from "./tool-workspace.js";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkText, headline, loadNumbers, measures, refresh, render, scan } from "../tools/docs/docs-numbers.js";
import { verifyPublic } from "../tools/docs/docs-public.js";
import type { Report } from "../tools/accuracy/compare.js";
const numbers = loadNumbers();

test("current claims are generated, historical observations and examples stay separate", () => {
  assert.deepEqual(
    scan(
      "docs/page.md",
      "12 rules, 8 registries, 70% coverage, 4 MiB packed\n2026-01-01: 80 rules\nInstall Node 24",
    ).map((x) => x.kind),
    [
      "data-derived",
      "data-derived",
      "data-derived",
      "data-derived",
      "dated history",
      "dated history",
      "dated history",
      "dated history",
      "other",
    ],
  );
  checkText(numbers);
  const tarball = process.env.EBB_TEST_TARBALL;
  if (tarball) {
    const readme = execFileSync("tar", ["-xOf", tarball, "package/README.md"], { encoding: "utf8" });
    assert.ok(readme.includes(headline(numbers)));
  }
});

test("release measurements pool confirmations, compare aligned dates and reject foreign samples", () => {
  const rule = JSON.parse(readFileSync("registry/android.json", "utf8")).rules[0];
  const groups = [{ ids: [rule.id], size: 1, precision: 1 }];
  const report = { rows: [{ outcome: "agree" }, { outcome: "differ" }, { outcome: "not comparable" }] } as Report;
  const result = measures([rule], groups, report, 1048576, "2026-12-19");
  assert.equal(result.components, 1);
  assert.equal(result.rules, 1);
  assert.equal(result.confirmed, 1);
  assert.equal(result.compared, 2);
  assert.equal(result.agreed, 1);
  assert.equal(result.packedMiB, 1);
  assert.throws(() => measures([], groups, report, 123, "2026-12-19"), /precision sample/);
  assert.equal(measures([], groups, report, 123, "2026-12-19", [rule.id]).confirmed, 1);
});

test("fixture refresh changes only numbers in README and both exports", () => {
  const fixture = { ...numbers, version: "2027.02.01", rules: 104, registries: 8, components: 70, packedMiB: 3.3 };
  for (const path of ["README.md", "llms.txt", "llms-full.txt"]) {
    const original = readFileSync(path, "utf8");
    const updated = refresh(original, fixture);
    assert.ok(updated.includes(headline(fixture)));
    assert.equal(updated.replace(/[\d.]+/gu, ""), original.replace(/[\d.]+/gu, ""));
    assert.equal(refresh(updated, numbers), original);
  }
  for (const path of ["docs/index.md", "docs/api/README.md", "docs/renovate.md"]) {
    const template = readFileSync(path, "utf8");
    assert.ok(template.includes("{{numbers."));
    assert.ok(!render(template, fixture).includes("{{numbers."));
  }
});

test("release check compares all three public surfaces with the released snapshot", async () => {
  const text = headline(numbers);
  const mock =
    (bad: string): typeof fetch =>
    async (url) => {
      const content = String(url).includes(bad) ? "stale" : text;
      return new Response(
        String(url).includes("npmjs")
          ? JSON.stringify({ "dist-tags": { latest: "1.0.0" }, readme: content })
          : "<p>" + content + "</p>",
      );
    };
  await verifyPublic("1.0.0", mock("absent"));
  for (const host of ["githubusercontent", "npmjs", "velella.sh"])
    await assert.rejects(verifyPublic("1.0.0", mock(host)), /missing/);
});

test("docs commands bind measured numbers to a signed bundle and reject stale output", (t) => {
  const { write, read, run } = toolWorkspace(t);
  const fixture = "tests/fixtures/published-bundles/ebb-data-2026.12.04.json";
  const bundle = gunzipSync(readFileSync(fixture + ".gz")).toString();
  write("bundle", bundle);
  write("bundle.sigstore.json", readFileSync(fixture + ".sigstore.json", "utf8"));
  const id = JSON.parse(bundle).files["registry/android.json"].rules[0].id;
  write(
    "metrics/precision/2026-12-03.json",
    JSON.stringify({ date: "2026-12-03", groups: [{ size: 1, precision: 1, ids: [id] }] }),
  );
  write("docs-packed.txt", "1048576");
  write("docs-agreement.json", JSON.stringify({ fetchedAt: "2026-12-04", rows: [{ outcome: "agree" }] }));
  for (const path of ["README.md", "llms.txt", "llms-full.txt"])
    write(path, "<!-- numbers:start --><!-- numbers:end -->");
  write("docs/_data/numbers.json", "{}");
  write("docs/page.md", "{{numbers.summary}}");
  const generate = (mode: string) => run("docs/docs-numbers", mode, "bundle", "2026.12.04", ".");
  const result = generate("write");
  assert.equal(result.status, 0, result.stderr);
  const metrics = JSON.parse(read("docs/_data/numbers.json"));
  assert.equal(metrics.confirmed, 1);
  assert.equal(metrics.packedMiB, 1);
  assert.match(read("README.md"), /Data 2026\.12\.04/);
  assert.equal(generate("check").status, 0);
  assert.equal(run("docs/docs-numbers", "scan").status, 0);
  assert.equal(run("docs/docs-numbers", "site").status, 0);
  assert.equal(read("docs/page.md"), headline(metrics));
  write("docs-packed.txt", "2097152");
  assert.match(generate("check").stderr, /Stale docs/);
});
