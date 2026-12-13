import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { VersError } from "../../src/vers/errors.js";
import { pep440Matches } from "../../src/vers/pep440.js";

interface Vector {
  id: string;
  version: string;
  specifier: string;
  expected: boolean | "invalid";
}

const suite = JSON.parse(readFileSync("conformance/vectors/pep440-specifiers.json", "utf8")) as {
  reference: { implementation: string; version: string };
  vectors: Vector[];
};

function run(vector: Vector): boolean | "invalid" {
  try {
    return pep440Matches(vector.version, vector.specifier);
  } catch (error) {
    assert.ok(error instanceof VersError, `${vector.id}: ${String(error)}`);
    return "invalid";
  }
}

describe("PEP 440 conformance vectors", () => {
  it("name their reference and keep unique ids", () => {
    assert.equal(suite.reference.implementation, "packaging");
    assert.match(suite.reference.version, /^\d+\.\d+/u);
    assert.equal(new Set(suite.vectors.map(({ id }) => id)).size, suite.vectors.length);
    for (const answer of ["invalid", true, false]) assert.ok(suite.vectors.some(({ expected }) => expected === answer));
  });

  for (const vector of suite.vectors) {
    it(`${vector.id}: ${JSON.stringify(vector.version)} against ${JSON.stringify(vector.specifier)}`, () => {
      assert.equal(run(vector), vector.expected);
    });
  }
});

describe("pep440Matches", () => {
  it("applies compatible releases to the prefix left after dropping the last segment", () => {
    assert.equal(pep440Matches("2.2.5", "~=2.2.0"), true);
    assert.equal(pep440Matches("2.3.0", "~=2.2.0"), false);
    assert.equal(pep440Matches("2.9", "~=2.2"), true);
    assert.equal(pep440Matches("3.0", "~=2.2"), false);
    assert.throws(() => pep440Matches("1.0", "~=1"), VersError);
  });

  it("matches wildcards by release prefix and ignores local labels", () => {
    assert.equal(pep440Matches("1.2.3", "==1.2.*"), true);
    assert.equal(pep440Matches("1.2", "==1.2.0.*"), true);
    assert.equal(pep440Matches("1.2+local", "==1.2.*"), true);
    assert.equal(pep440Matches("1.3", "==1.2.*"), false);
    assert.equal(pep440Matches("1.3", "!=1.2.*"), true);
    assert.throws(() => pep440Matches("1.2", "==1.2.*+local"), VersError);
    assert.throws(() => pep440Matches("1.2", ">=1.2.*"), VersError);
  });

  it("compares a local version only when the specifier names one", () => {
    assert.equal(pep440Matches("1.0+abc", "==1.0"), true);
    assert.equal(pep440Matches("1.0+abc", "==1.0+abc"), true);
    assert.equal(pep440Matches("1.0", "==1.0+abc"), false);
    assert.equal(pep440Matches("1.1+abc", ">1.0"), true);
    assert.equal(pep440Matches("1.0+abc", ">1.0"), false);
    assert.throws(() => pep440Matches("1.0", ">=1.0+abc"), VersError);
  });

  it("judges pre-releases by the bounds, except for the pre-release of an exclusive bound", () => {
    assert.equal(pep440Matches("2.0rc1", ">=1.0"), true);
    assert.equal(pep440Matches("1.0a1", ""), true);
    assert.equal(pep440Matches("2.0rc1", "<2.0"), false);
    assert.equal(pep440Matches("2.0rc1", "<=2.0"), true);
    assert.equal(pep440Matches("1.0.post1", ">1.0"), false);
    assert.equal(pep440Matches("1.0.dev1", ">=1.0"), false);
  });

  it("combines bounds, exclusions and tolerates spacing and empty members", () => {
    assert.equal(pep440Matches("1.5", " >= 1.0 , < 2.0 , != 1.5.* "), false);
    assert.equal(pep440Matches("1.6", ">=1.0,<2.0,!=1.5.*,"), true);
    assert.equal(pep440Matches("2.0", ">=1.0,<2.0"), false);
    assert.equal(pep440Matches("1.0", ""), true);
  });

  it("normalizes versions before comparing", () => {
    assert.equal(pep440Matches("v1.0.0", "==1"), true);
    assert.equal(pep440Matches("1.0-1", "==1.0.post1"), true);
    assert.equal(pep440Matches("1.0c1", "==1.0rc1"), true);
    assert.equal(pep440Matches("1.0", "===1.0.0"), false);
    assert.equal(pep440Matches("1.0.0", "===1.0.0"), true);
  });

  it("returns false for an invalid version and throws VersError for an invalid specifier", () => {
    assert.equal(pep440Matches("not-a-version", ">=1.0"), false);
    assert.equal(pep440Matches("not-a-version", "===not-a-version"), true);
    for (const specifier of ["1.0", ">=", "=>1.0", ">=1.0 <2.0", "~=1.0+x", ">=1.0.*"]) {
      assert.throws(() => pep440Matches("1.0", specifier), VersError, specifier);
    }
    assert.throws(() => pep440Matches("not-a-version", "bad"), VersError);
  });
});
