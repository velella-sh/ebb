import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  lineEnds,
  policyRules,
  rollingPolicies,
  type Release,
  type Shape,
} from "../../tools/importers/support-policies.js";

interface Vectors {
  releases: Release[];
  shapes: { shape: Shape; ends: Release[]; positive: number; negative: number; ambiguous: number | null }[];
  policies: { product: string; page: string; dated: boolean }[];
}

const vectors: Vectors = JSON.parse(await readFile("tests/conformance/support-policies/vectors.json", "utf8"));

test("each policy shape dates decided lines and leaves undecided lines undated", () => {
  for (const { shape, ends, positive, negative, ambiguous } of vectors.shapes) {
    const derived = lineEnds(shape, vectors.releases);
    assert.deepEqual(derived, ends, shape.kind);
    const dated = new Set(derived.map(({ line }) => line));
    assert.ok(dated.has(positive), shape.kind);
    assert.ok(!dated.has(negative), shape.kind);
    // Line 4 is missing, so nothing that needs it gets a date.
    if (ambiguous !== null) assert.ok(!dated.has(ambiguous), shape.kind);
  }
});

test("an ambiguous policy sentence produces no date", () => {
  for (const { product, page, dated } of vectors.policies) {
    const policy = { ...rollingPolicies.find((item) => item.product === product)!, first: 1 };
    const releases = JSON.stringify({
      name: product,
      time: { "1.0.0": "2025-01-15T00:00:00Z", "2.0.0": "2025-08-31T00:00:00Z" },
    });
    assert.equal(policyRules(policy, page, releases, "2026-12-25").length, dated ? 1 : 0, page);
  }
});
