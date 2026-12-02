import assert from "node:assert/strict";
import { test } from "node:test";
import type { Declaration } from "../../src/validate/declaration.js";
import { declarationSemantics } from "../../src/validate/semantic.js";

const doc: Declaration = {
  component: "pkg:npm/sample",
  lines: [{ versions: "vers:npm/>=1.0.0|<2.0.0", endOfSupport: "2026-02-28" }],
};
const first = doc.lines![0]!;
const second = { versions: "vers:semver/>=2.0.0|<3.0.0", endOfLife: "2026-06-30" };

test("declarations report semantic problems on the specific field", () => {
  assert.deepEqual(declarationSemantics({ ...doc, lines: [first, second] }), []);
  assert.deepEqual(declarationSemantics({ ...doc, component: "pkg:constructor/sample" }), []);
  const cases: [Declaration, string, string, RegExp][] = [
    [{ ...doc, component: "pkg:npm/sample?arch=x" }, "/component", "01", /unversioned/u],
    [{ ...doc, policy: "http://example.org" }, "/policy", "01", /HTTPS/u],
    [{ component: doc.component, cle: "https://user@example.org" }, "/cle", "06", /credentials/u],
    [{ ...doc, lines: [{ ...first, versions: "vers:pypi/1.0" }] }, "/lines/0/versions", "02", /pkg:npm/u],
    [{ ...doc, lines: [{ ...first, versions: "vers:npm/banana" }] }, "/lines/0/versions", "02", /banana/u],
    [{ ...doc, lines: [{ ...first, versions: "vers:unknown/*" }] }, "/lines/0/versions", "02", /Unsupported/u],
    [
      { ...doc, lines: [{ ...first, released: { version: "3.0.0", date: "2026-02-01" } }] },
      "/lines/0/released/version",
      "02",
      /within/u,
    ],
    [
      { ...doc, lines: [{ ...first, released: { version: "1.0.0", date: "2026-02-29" } }] },
      "/lines/0/released/date",
      "02",
      /calendar date/u,
    ],
    [
      { ...doc, lines: [{ ...first, endOfSupport: { date: "2026-02-29", planned: true } }] },
      "/lines/0/endOfSupport/date",
      "02",
      /calendar date/u,
    ],
    [{ ...doc, lines: [{ ...first, endOfActiveSupport: "2026-03-01" }] }, "/lines/0/endOfSupport", "02", /preceding/u],
    [{ ...doc, lines: [{ ...first, endOfLife: "2026-02-01" }] }, "/lines/0/endOfLife", "02", /preceding/u],
    [
      { ...doc, lines: [first, { ...second, versions: "vers:npm/>=1.5.0|<2.5.0" }] },
      "/lines/1/versions",
      "02",
      /overlaps line 1/u,
    ],
    [
      { ...doc, component: "pkg:generic/sample", lines: [first, { ...second, versions: "vers:pypi/*" }] },
      "/lines/1/versions",
      "02",
      /same version ordering/u,
    ],
  ];
  for (const [input, pointer, code, message] of cases) {
    const issues = declarationSemantics(input);
    assert.ok(
      issues.some(
        (issue) => issue.pointer === pointer && issue.id === `ELF-DECLARATION-${code}` && message.test(issue.message),
      ),
      JSON.stringify({ input, pointer, issues }),
    );
  }
});

test("VERS overlap honors exclusive boundaries, holes, disconnected spans, and equality", () => {
  const cases = [
    [">=1.0.0|<2.0.0", ">=2.0.0|<3.0.0", false],
    [">=1.0.0|<=2.0.0", ">=2.0.0|<3.0.0", true],
    ["!=2.0.0", "2.0.0", false],
    ["*", "2.0.0", true],
    [">1.0.0|<2.0.0", ">1.0.0|<2.0.0", true],
    ["<2.0.0|>3.0.0", ">=2.0.0|<=3.0.0", false],
    ["<2.0.0|>=3.0.0|<4.0.0", ">3.0.0|<5.0.0", true],
  ] as const;
  for (const [left, right, overlapping] of cases) {
    const input = {
      ...doc,
      lines: [
        { ...first, versions: `vers:npm/${left}` },
        { ...second, versions: `vers:npm/${right}` },
      ],
    };
    const issues = declarationSemantics(input);
    assert.deepEqual(
      issues.map(({ message }) => message),
      overlapping ? ["version range overlaps line 1"] : [],
      `${left} versus ${right}`,
    );
  }
});
