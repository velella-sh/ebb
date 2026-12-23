import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { validateRegistryV2 } from "../../src/registry.js";
import { validateNugetVersionHistoryState } from "../../tools/importers/nuget-version-history.js";

type Path = (string | number)[];
const replacements = [undefined, null, 1, "", "x", [], {}];

/** Every field of a document, following the first two entries of each list. */
function* paths(value: unknown, prefix: Path = []): Generator<Path> {
  if (typeof value !== "object" || value === null) return;
  const keys = Array.isArray(value) ? [...value.keys()].slice(0, 2) : Object.keys(value);
  for (const key of keys) {
    yield [...prefix, key];
    yield* paths((value as Record<string, unknown>)[key], [...prefix, key]);
  }
}

/** Break one field at a time. A validator may accept an optional change, but must reject with a message. */
function sweep(document: unknown, validate: (value: unknown) => unknown) {
  validate(structuredClone(document));
  let rejected = 0;
  const check = (broken: unknown) => {
    try {
      validate(broken);
    } catch (error) {
      assert.ok(error instanceof Error && error.message, String(error));
      rejected++;
    }
  };
  for (const path of paths(document)) {
    for (const replacement of [...replacements, "repeat"]) {
      const broken = structuredClone(document);
      let parent = broken as Record<string | number, unknown>;
      for (const key of path.slice(0, -1)) parent = parent[key] as Record<string | number, unknown>;
      const key = path.at(-1)!;
      if (replacement === "repeat") {
        const list = parent[key];
        if (!Array.isArray(list) || !list.length) continue;
        list.push(structuredClone(list[0]));
      } else if (replacement === undefined) delete parent[key];
      else parent[key] = replacement;
      check(broken);
    }
  }
  assert.ok(rejected > 0);
}

const selections = [
  ["cargo-yanked", "validateCargoYankedSelection"],
  ["database-driver-compatibility", "validateDatabaseDriverCompatibilitySelection"],
  ["debian-support-depth", "validateDebianSupportDepthSelection"],
  ["gpu-compatibility", "validateGpuCompatibilitySelection"],
  ["javascript-compatibility", "validateJavascriptCompatibilitySelection"],
  ["kubernetes-compatibility", "validateKubernetesCompatibilitySelection"],
  ["npm-version-depth", "validateNpmVersionDepthSelection"],
  ["nuget-version-history", "validateNugetVersionHistorySelection"],
  ["pypi-yanked", "validatePypiYankedSelection"],
  ["python-compatibility", "validatePythonCompatibilitySelection"],
  ["rhel-appstreams", "validateRhelAppstreamsSelection"],
] as const;

describe("broken documents", () => {
  for (const [name, validator] of selections)
    it(`${name} selection`, async () => {
      const module = (await import(`../../tools/importers/selection/${name}.js`)) as Record<
        string,
        (value: unknown) => unknown
      >;
      const document = JSON.parse(await readFile(`tools/importers/selection/${name}.json`, "utf8")) as unknown;
      sweep(document, module[validator]!);
    });

  it("registry documents", async () => {
    for (const file of ["distro", "python", "npm", "infrastructure"]) {
      const registry = JSON.parse(await readFile(`registry/${file}.json`, "utf8")) as Record<string, any>;
      registry.rules = registry.rules.slice(0, 2);
      if (registry.unmaintained) registry.unmaintained = registry.unmaintained.slice(0, 1);
      if (registry.runtimeSupport) registry.runtimeSupport = registry.runtimeSupport.slice(0, 1);
      if (registry.supportContext) {
        registry.supportContext.claims = registry.supportContext.claims.slice(0, 2);
        if (registry.supportContext.fixes) registry.supportContext.fixes = registry.supportContext.fixes.slice(0, 1);
      }
      sweep(registry, validateRegistryV2);
    }
  });

  it("NuGet version history state", () => {
    const url = "https://api.nuget.org/v3/registration5-gz-semver2/demo/index.json";
    const entry = {
      version: "1.0.0",
      key: "pkg:nuget/demo@1.0.0.0",
      listed: true,
      reasons: ["Legacy"],
      message: "old",
      source: url,
      alternatePackage: { id: "Other", range: "[2.0.0, )" },
    };
    const next = { ...entry, version: "2.0.0", key: "pkg:nuget/demo@2.0.0.0" };
    sweep(
      {
        cursor: "2026-12-20T00:00:00Z",
        packages: ["Demo"],
        snapshots: [{ id: "Demo", pages: [url], entries: [entry, next] }],
      },
      validateNugetVersionHistoryState,
    );
  });
});
