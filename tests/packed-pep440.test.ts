import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

// Reads [version, specifier] pairs on stdin and prints the installed package's answer for each.
const consumer = `
import { readFileSync } from "node:fs";
import { pep440Matches } from "@velella/ebb/vers/pep440";

const answer = ([version, specifier]) => {
  try {
    return pep440Matches(version, specifier);
  } catch (error) {
    if (error.name !== "VersError" || error.code !== "invalid-version") throw error;
    return "invalid";
  }
};
console.log(JSON.stringify(JSON.parse(readFileSync(0, "utf8")).map(answer)));
`;

const reference = `
import json, sys
from packaging.specifiers import InvalidSpecifier, SpecifierSet

def answer(case):
    try:
        return SpecifierSet(case[1]).contains(case[0])
    except InvalidSpecifier:
        return "invalid"

print(json.dumps([answer(case) for case in json.load(sys.stdin)]))
`;

const python = process.env.EBB_PACKAGING_PYTHON ?? "python3";

function packagingVersion(): string | null {
  const result = spawnSync(python, ["-c", "import packaging; print(packaging.__version__)"], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : null;
}

// A small deterministic generator for versions and specifiers beyond the published vectors.
function randomCases(count: number): [string, string][] {
  let seed = 440;
  const next = (limit: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % limit;
  };
  const pick = <T>(values: readonly T[]): T => values[next(values.length)]!;
  const release = () => Array.from({ length: 1 + next(4) }, () => next(4)).join(".");
  const version = (local: boolean) =>
    (next(10) === 0 ? `${1 + next(2)}!` : "") +
    release() +
    (next(4) === 0 ? pick(["a", "b", "rc", "c", "alpha", "-beta", ".pre"]) + next(3) : "") +
    (next(5) === 0 ? pick([".post", ".rev", "-", "post"]) + next(3) : "") +
    (next(5) === 0 ? pick([".dev", "dev"]) + next(3) : "") +
    (local && next(5) === 0 ? `+${pick(["a", "1", "a.1", "1.b", "x"])}` : "");
  const specifier = () => {
    const operator = pick(["~=", "==", "!=", "<=", ">=", "<", ">", "==", "!="]);
    if ((operator === "==" || operator === "!=") && next(3) === 0) return `${operator}${release()}.*`;
    return operator + version(operator === "==" || operator === "!=");
  };
  return Array.from({ length: count }, () => [version(true), Array.from({ length: 1 + next(3) }, specifier).join(",")]);
}

describe("packed package matches PEP 440 specifiers", () => {
  it("reproduces the published vectors and the reference from a clean consumer", (context) => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-pep440-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-pep440-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const installed = (cases: [string, string][]) =>
        JSON.parse(
          execFileSync(process.execPath, ["consumer.mjs"], {
            cwd: app,
            encoding: "utf8",
            input: JSON.stringify(cases),
          }),
        ) as (boolean | "invalid")[];

      const { reference: source, vectors } = JSON.parse(
        readFileSync(join(app, "node_modules/@velella/ebb/conformance/vectors/pep440-specifiers.json"), "utf8"),
      ) as {
        reference: { version: string };
        vectors: { id: string; version: string; specifier: string; expected: boolean | "invalid" }[];
      };
      const answers = installed(vectors.map(({ version, specifier }) => [version, specifier]));
      assert.deepEqual(
        vectors.map(({ id, expected }, index) => [id, expected, answers[index]]).filter(([, e, a]) => e !== a),
        [],
        "packed vectors disagree with the recorded reference decisions",
      );
      for (const operator of ["~=", ".*", "!=", ","]) {
        assert.ok(
          vectors.some(({ specifier }) => specifier.includes(operator)),
          `vectors cover ${operator}`,
        );
      }

      const live = packagingVersion();
      if (live === null) {
        context.skip(`Python packaging is not installed for ${python}`);
        return;
      }
      if (live !== source.version) {
        // Release CI pins the reference through EBB_PACKAGING_PYTHON; elsewhere an
        // arbitrary system packaging may differ in semantics, so skip instead of failing.
        assert.equal(
          process.env.EBB_PACKAGING_PYTHON,
          undefined,
          `release CI pins packaging ${source.version}, found ${live}`,
        );
        context.skip(`packaging ${live} differs from the recorded reference ${source.version}`);
        return;
      }
      const cases = [
        ...vectors.map(({ version, specifier }): [string, string] => [version, specifier]),
        ...randomCases(3000),
      ];
      const expected = JSON.parse(
        execFileSync(python, ["-c", reference], { encoding: "utf8", input: JSON.stringify(cases) }),
      ) as (boolean | "invalid")[];
      const actual = installed(cases);
      const differences = cases
        .map(([version, specifier], index) => ({
          version,
          specifier,
          expected: expected[index],
          actual: actual[index],
        }))
        .filter((entry) => entry.expected !== entry.actual);
      assert.deepEqual(differences, []);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
