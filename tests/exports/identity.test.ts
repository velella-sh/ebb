import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  type CheckResult,
  check,
  replacementFor,
  replacementsFor,
  rulesFor,
  sourcesOf,
  supportedVersions,
} from "../../src/index.js";

const input = ["pkg:npm/request", "request", "pkg:", "pkg:npm/ebb-no-such-product"];
const version = "2.88.2";

function verdict(result: CheckResult): string {
  return result.status === "no-data" && result.matches.length === 0
    ? "no-data verdict with no matches"
    : "Matched verdict";
}

const lookups = {
  check: (id: string) => verdict(check(id, version)),
  rulesFor: (id: string) => (rulesFor(id).length > 0 ? "Rules" : "Empty list"),
  replacementFor: (id: string) => (replacementFor(id, version) === null ? "null" : "Replacement"),
  replacementsFor: (id: string) => (replacementsFor(id, version).length > 0 ? "Replacements" : "Empty list"),
  sourcesOf: (id: string) => sourcesOf(id).ruleId,
  supportedVersions: (id: string) =>
    supportedVersions(id).lines.length > 0 ? "Result with release lines" : "Result with no release lines",
};

test("the API stability table matches current root lookup behavior for identities", () => {
  const docs = readFileSync("docs/API-STABILITY.md", "utf8");
  const section = docs.split("## Lookup identity behavior\n")[1]?.split("\n## ")[0];
  assert.ok(section);
  const rows = Object.entries(lookups).map(([name, lookup]) => [
    name,
    ...input.map((id) => {
      try {
        return lookup(id);
      } catch (error) {
        assert.ok(error instanceof Error);
        return error.name;
      }
    }),
  ]);
  const documented = section
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) =>
      line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.replaceAll("`", "").replace("†", "").trim()),
    );
  assert.deepEqual(rows, documented);
  assert.equal(sourcesOf("npm.package.request.deprecated").ruleId, "npm.package.request.deprecated");
});
