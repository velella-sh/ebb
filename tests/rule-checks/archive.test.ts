import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import checkArchive from "../../tools/rule-checks/archive.js";
import { runRuleChecks } from "../../tools/rule-checks/index.js";

const source = { url: "https://example.com/notice" };
const capture = {
  ...source,
  archiveUrl: `https://web.archive.org/web/20261001130522/${source.url}`,
  archivedAt: "2026-10-01",
};
const header = { file: "registry/npm.json", before: undefined };
const legacyRule = { id: "old-rule", sources: [source] };

test("added rules must archive their sources with a real timestamp", () => {
  assert.deepEqual(checkArchive({ ...header, rule: { ...legacyRule, sources: [capture] } }).issues, []);
  assert.equal(checkArchive({ ...header, rule: legacyRule }).issues?.length, 1);
  const synthetic = {
    ...capture,
    archiveUrl: capture.archiveUrl.replace("130522", "000000"),
  };
  assert.equal(checkArchive({ ...header, rule: { ...legacyRule, sources: [synthetic] } }).issues?.length, 1);
});

test("a changed rule can retain legacy sources but must archive new ones", () => {
  const change = { ...header, rule: legacyRule, before: legacyRule };
  assert.deepEqual(checkArchive(change).issues, []);
  assert.equal(
    checkArchive({
      ...change,
      rule: {
        ...legacyRule,
        sources: [source, { url: "https://example.com/another" }],
      },
    }).issues?.length,
    1,
  );
});

test("the runner discovers additional check modules and collects both diagnostic levels", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-rule-checks-"));
  try {
    const module = (level: "issues" | "warnings", message: string): string =>
      `export default ({file, rule}) => ({ ${level}: [{file, ruleId: rule.id, line: 1, message: '${message}', hint: 'hint'}] });`;
    await writeFile(join(directory, "first.mjs"), module("issues", "first problem"));
    await writeFile(join(directory, "second.mjs"), module("warnings", "second problem"));
    await writeFile(join(directory, "index.mjs"), "throw new Error('index must not be loaded');");
    const result = await runRuleChecks([{ ...header, rule: legacyRule }], directory);
    assert.deepEqual(
      result.issues.map(({ message }) => message),
      ["first problem"],
    );
    assert.deepEqual(
      result.warnings.map(({ message }) => message),
      ["second problem"],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
