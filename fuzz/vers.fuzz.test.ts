import assert from "node:assert/strict";
import test from "node:test";
import * as fc from "fast-check";
import { parseVers, VersError, versContains } from "../dist/src/vers.js";
import { runs } from "./runs.ts";

const seed = 1271;

test("invalid VERS strings produce VersError", () => {
  fc.assert(
    fc.property(fc.string({ unit: "binary", maxLength: 300 }), (input) => {
      for (const candidate of [input, `vers:semver/${input}`]) {
        try {
          parseVers(candidate);
        } catch (error) {
          assert.ok(error instanceof VersError);
        }
      }
    }),
    { seed, numRuns: runs },
  );
});

test("tightening a range can only remove matches", () => {
  fc.assert(
    fc.property(fc.nat(50), fc.nat(30), fc.nat(30), fc.nat(130), (start, width, extension, major) => {
      const narrow = `vers:semver/>=${start}.0.0|<${start + width + 1}.0.0`;
      const broad = `vers:semver/>=${start}.0.0|<${start + width + extension + 1}.0.0`;
      const version = `${major}.0.0`;
      const matches = versContains(narrow, version);
      assert.equal(matches, start <= major && major <= start + width);
      if (matches) assert.ok(versContains(broad, version));
    }),
    { seed, numRuns: runs },
  );
});
