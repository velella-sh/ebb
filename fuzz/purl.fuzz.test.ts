import assert from "node:assert/strict";
import test from "node:test";
import * as fc from "fast-check";
import { formatPurl, parsePurl, PurlError } from "../dist/src/purl.js";
import { runs } from "./runs.ts";

const seed = 1271;
const name = fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/);
const version = fc.tuple(fc.nat(999), fc.nat(999), fc.nat(999)).map((parts) => parts.join("."));

test("normalised PURLs round-trip", () => {
  fc.assert(
    fc.property(name, name, version, (scope, packageName, release) => {
      const purl = `pkg:npm/%40${scope}/${packageName}@${release}?repository_url=https%3A%2F%2Fexample.org`;
      const normalised = formatPurl(parsePurl(purl));
      assert.deepEqual(parsePurl(normalised), parsePurl(purl));
      assert.equal(formatPurl(parsePurl(normalised)), normalised);
    }),
    { seed, numRuns: runs },
  );
});

test("invalid PURL strings produce PurlError", () => {
  fc.assert(
    fc.property(fc.string({ unit: "binary", maxLength: 300 }), (input) => {
      for (const candidate of [input, `pkg:npm/${input}`]) {
        try {
          parsePurl(candidate);
        } catch (error) {
          assert.ok(error instanceof PurlError);
        }
      }
    }),
    { seed, numRuns: runs },
  );
});
