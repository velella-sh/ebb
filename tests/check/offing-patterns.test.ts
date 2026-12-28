import assert from "node:assert/strict";
import { test } from "node:test";
import { check, checkRange } from "../../src/check-core.js";
import { rulesFor } from "../../src/index.js";
import { isComponentRule } from "../../src/registry.js";
import { parseVers, versContains } from "../../src/vers.js";

// Offing's detectors call `versContains` themselves; these tests show the public verdicts answer the same.
const PURLS = [
  "pkg:generic/nodejs",
  "pkg:generic/python",
  "pkg:generic/dotnet",
  "pkg:generic/php",
  "pkg:generic/ruby",
  "pkg:generic/golang",
  "pkg:docker/library/node",
  "pkg:docker/library/debian",
  "pkg:docker/library/alpine",
];
const UNBOUNDED = 999999;

function inputs(purl: string) {
  const rules = rulesFor(purl).filter(isComponentRule);
  assert.ok(rules.length > 0, purl);
  const parsed = rules.map((rule) => ({ id: rule.id, vers: rule.vers, range: parseVers(rule.vers) }));
  const scheme = parsed.find(({ range }) => !range.all)!.range.scheme;
  const majors = new Set(
    parsed.flatMap(({ range }) => range.constraints.map(({ version }) => Number(version.split(".")[0]))),
  );
  const lines = [...majors].filter(Number.isSafeInteger).flatMap((major) => [major - 1, major, major + 1]);
  return { parsed, scheme, lines: [...new Set(lines)].filter((major) => major >= 0) };
}

const ids = (values: { ruleId: string }[]) => values.map(({ ruleId }) => ruleId).sort();

for (const purl of PURLS) {
  test(`${purl}: a single version and a list of versions`, () => {
    const { parsed, scheme, lines } = inputs(purl);
    const versions = lines.map((major) => `${major}.0.0`);
    for (const version of versions) {
      const local = parsed.filter(({ vers }) => versContains(vers, version)).map(({ id }) => id);
      assert.deepEqual(ids(check(purl, version).matches), local.sort(), version);
    }
    for (let index = 1; index < versions.length; index++) {
      const list = [versions[index - 1]!, versions[index]!].sort();
      const local = parsed.filter(({ vers }) => list.every((v) => versContains(vers, v))).map(({ id }) => id);
      const range = checkRange(purl, `vers:${scheme}/${list.join("|")}`);
      assert.deepEqual(ids(range.matches.filter(({ overlap }) => overlap === "full")), local.sort(), list.join());
    }
  });

  test(`${purl}: the lowest and highest version of a line or image tag`, () => {
    const { parsed, scheme, lines } = inputs(purl);
    for (const major of lines) {
      const lowest = `${major}.0.0`;
      const highest = `${major}.${UNBOUNDED}.${UNBOUNDED}`;
      const range = checkRange(purl, `vers:${scheme}/>=${lowest}|<=${highest}`);
      const full = range.matches.filter(({ overlap }) => overlap === "full");
      const both = parsed.filter(({ vers }) => versContains(vers, lowest) && versContains(vers, highest));
      assert.deepEqual(ids(full), both.map(({ id }) => id).sort(), `${major}`);
      // A floating tag is one that some rule reaches without covering it.
      const some = parsed.filter(({ vers }) => versContains(vers, lowest) || versContains(vers, highest));
      const reached = new Set(range.matches.map(({ ruleId }) => ruleId));
      for (const { id } of some) assert.ok(reached.has(id), `${major} ${id}`);
    }
  });
}

test("matched rule ids keep a detector's own rule order and filter", () => {
  const rules = rulesFor("pkg:generic/python").filter((rule) => rule.id.startsWith("python.runtime."));
  const matched = new Set(check("pkg:generic/python", "3.9.0").matches.map(({ ruleId }) => ruleId));
  assert.equal(
    rules.find((rule) => matched.has(rule.id)),
    rules.find((rule) => versContains(rule.vers, "3.9.0")),
  );
});
