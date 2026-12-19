import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { after, test } from "node:test";

import { defaultRuleFiles, lintRuleFiles, renderRuleLintText } from "../src/rule-lint.js";

const roots: string[] = [];

after(() => Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))));

const lineOf = (text: string, needle: string): number => {
  const index = text.indexOf(needle);
  assert.notEqual(index, -1, `missing ${needle}`);
  return text.slice(0, index).split("\n").length;
};

const display = (file: string): string => relative(process.cwd(), resolve(file)).replaceAll("\\", "/");

function validRule(id = "npm.package.sample.deprecated"): Record<string, unknown> {
  return {
    id,
    ecosystem: "npm",
    purl: "pkg:npm/sample-package",
    vers: "vers:npm/*",
    event: "deprecated",
    title: "Sample package is deprecated",
    summary: "The package is deprecated and no new changes are expected.",
    severity: "high",
    sources: [{ title: "Sample notice", url: "https://example.com/sample", accessedAt: "2026-10-01" }],
    provenance: { observedAt: "2026-10-01", reviewedAt: "2026-10-02", reviewer: "tester", method: "manual" },
    "x-npm": { package: "sample-package" },
  };
}

function registry(rules: unknown[]): string {
  return `${JSON.stringify({ schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules }, null, 2)}\n`;
}

async function registryDirectory(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ebb-rule-lint-"));
  roots.push(root);
  const directory = join(root, "registry");
  await mkdir(directory, { recursive: true });
  await Promise.all(Object.entries(files).map(([name, contents]) => writeFile(join(directory, name), contents)));
  return directory;
}

test("every bundled registry passes, so the linter agrees with what ships", async () => {
  const result = await lintRuleFiles(await defaultRuleFiles(resolve(".")));
  assert.deepEqual(result.issues, []);
  assert.ok(result.rules > 500, `expected the bundled rules, saw ${result.rules}`);
  assert.match(renderRuleLintText(result), /no problems\./);
});

test("an http source is reported at its own line with an https hint", async () => {
  const rule = validRule();
  (rule.sources as Array<{ url: string }>)[0]!.url = "http://example.com/sample";
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });
  const file = join(directory, "npm.json");

  const result = await lintRuleFiles([file]);
  assert.equal(result.issues.length, 1);
  const [issue] = result.issues;
  assert.equal(issue!.file, display(file));
  assert.equal(issue!.line, lineOf(text, '"sources"'));
  assert.equal(issue!.ruleId, "npm.package.sample.deprecated");
  assert.match(issue!.message, /sources\[0\]\.url must be an https URL/);
  assert.match(issue!.hint, /https/);
  assert.match(renderRuleLintText(result), new RegExp(`${display(file)}:${issue!.line}:`));
});

test("a source without an access date is reported with a fix hint", async () => {
  const rule = validRule();
  delete (rule.sources as Array<{ accessedAt?: string }>)[0]!.accessedAt;
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0]!.line, lineOf(text, '"sources"'));
  assert.match(result.issues[0]!.message, /sources\[0\]\.accessedAt is required \(YYYY-MM-DD\)/);
  assert.match(result.issues[0]!.hint, /accessedAt/);
});

test("reviewedAt before observedAt is reported at provenance with a fix hint", async () => {
  const rule = validRule();
  (rule.provenance as { reviewedAt: string }).reviewedAt = "2026-09-01";
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0]!.line, lineOf(text, '"provenance"'));
  assert.match(result.issues[0]!.message, /reviewedAt must not be earlier than provenance\.observedAt/);
  assert.match(result.issues[0]!.hint, /observedAt/);
});

test("a duplicate id in one file is an error at the second rule", async () => {
  const text = registry([validRule(), validRule()]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.ok(result.issues.some((issue) => /id is duplicated/.test(issue.message)));
  assert.ok(result.issues.every((issue) => issue.line >= 1));
});

test("a duplicate id across files names both locations", async () => {
  const first = registry([validRule()]);
  const second = registry([validRule()]);
  const directory = await registryDirectory({ "a.json": first, "b.json": second });

  const result = await lintRuleFiles([join(directory, "a.json"), join(directory, "b.json")]);
  assert.equal(result.issues.length, 1);
  const [issue] = result.issues;
  assert.match(issue!.message, /duplicate rule id "npm\.package\.sample\.deprecated"/);
  assert.match(issue!.message, new RegExp(`${display(join(directory, "a.json"))}:${lineOf(first, '"id"')}`));
  assert.equal(issue!.line, lineOf(second, '"id"'));
  assert.match(issue!.hint, /global/);
});

test("invalid JSON is reported at the failing line", async () => {
  const text = '{\n  "schemaVersion": "ebb.registry.v2",\n  "rules": [\n}\n';
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.equal(result.issues.length, 1);
  assert.match(result.issues[0]!.message, /invalid JSON/);
  assert.ok(result.issues[0]!.line >= 3, `line ${result.issues[0]!.line}`);
  assert.match(result.issues[0]!.hint, /JSON syntax/);
});

test("a replacement requirement naming an unknown runtime is an error", async () => {
  const rule = validRule();
  rule.requires = { deno: "2.0.0" };
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0]!.line, lineOf(text, '"requires"'));
  assert.match(result.issues[0]!.message, /requires has unknown runtime "deno"/);
  assert.match(result.issues[0]!.hint, /node and python/);
});

test("an unknown field is reported with a field hint", async () => {
  const rule = validRule();
  rule.typo = true;
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.ok(
    result.issues.some((issue) => /unknown field "typo"/.test(issue.message) && /x-<ecosystem>/.test(issue.hint)),
  );
});

test("tentative confidence without confidenceNote is a lint error with a hint", async () => {
  const rule = validRule();
  rule.confidence = "tentative";
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.equal(result.issues.length, 1);
  assert.match(result.issues[0]!.message, /confidenceNote is required when confidence is tentative/);
  assert.match(result.issues[0]!.hint, /confidenceNote/);
});

test("confirmed confidence without reviewed date fails lint with a hint", async () => {
  const rule = validRule();
  rule.confidence = "confirmed";
  delete (rule.provenance as { reviewedAt?: string }).reviewedAt;
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.ok(result.issues.some((issue) => /confirmed confidence requires a valid reviewedAt date/.test(issue.message)));
  assert.ok(result.issues.some((issue) => /reviewedAt/.test(issue.hint)));
});

test("tentative confidence with confidenceNote passes lint", async () => {
  const rule = validRule();
  rule.confidence = "tentative";
  rule.confidenceNote = "Upstream documentation does not state exact dates; inferred from cadence.";
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.deepEqual(result.issues, []);
});

test("a replacement with an unparseable or invalid purl fails lint", async () => {
  const rule = validRule();
  rule.replacements = [
    {
      purl: "not-a-valid-pkg-url",
      name: "invalid",
      kind: "successor",
    },
  ];
  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.ok(result.issues.some((issue) => /purl is invalid/.test(issue.message)));
  assert.ok(result.issues.some((issue) => /Package URL/i.test(issue.hint)));
});

test("a replacement that points at something already end-of-life fails lint", async () => {
  const ruleA = validRule("npm.package.source.deprecated");
  ruleA.purl = "pkg:npm/source-pkg";
  ruleA.replacements = [
    {
      purl: "pkg:npm/ended-pkg",
      name: "ended-pkg",
      kind: "successor",
    },
  ];

  const ruleB = validRule("npm.package.ended.eol");
  ruleB.purl = "pkg:npm/ended-pkg";
  ruleB.event = "end-of-life";
  ruleB.vers = "vers:npm/*";

  const text = registry([ruleA, ruleB]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.ok(
    result.issues.some(
      (issue) =>
        issue.ruleId === "npm.package.source.deprecated" &&
        /replacement "pkg:npm\/ended-pkg" is itself end-of-life/.test(issue.message),
    ),
  );
  assert.ok(result.issues.some((issue) => /active, supported components/i.test(issue.hint)));
});

test("a rule with text replacement but no structured replacement produces a warning without failing lint", async () => {
  const rule = validRule();
  rule.replacement = "npm install maintained-package";
  delete rule.replacements;

  const text = registry([rule]);
  const directory = await registryDirectory({ "npm.json": text });

  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.equal(result.issues.length, 0, "warnings do not fail lint (issues must be empty)");
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0]!.message, /has a text replacement but no structured replacements/);
  assert.match(result.warnings[0]!.hint, /structured replacements list/);
});

test("successor warnings omit explicit gaps, API guidance and removed rules", async () => {
  const noTarget = validRule("npm.package.no-target.deprecated");
  noTarget.replacement = "No successor named by the vendor";
  const prose = validRule("npm.package.prose.deprecated");
  prose.replacement = "Use native fetch or alternative";
  const removed = validRule("npm.package.only.removed");
  removed.event = "removed";
  removed.replacement = "npm install maintained-package";
  const directory = await registryDirectory({ "npm.json": registry([noTarget, prose, removed]) });
  const result = await lintRuleFiles([join(directory, "npm.json")]);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.warnings, []);
});

test("an unreadable registry produces a diagnostic with the missing path", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-lint-"));
  roots.push(root);
  const file = join(root, "missing.json");
  const { issues } = await lintRuleFiles([file]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0]?.file, display(file));
  assert.match(issues[0]!.message, /cannot read the file: .*ENOENT/);
});
