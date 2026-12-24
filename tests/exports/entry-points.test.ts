import assert from "node:assert/strict";
import { test } from "node:test";

/** One export per module grouped behind each official entry point. */
const ENTRY_POINTS: Readonly<Record<string, readonly string[]>> = {
  "": ["check", "checkAll", "rulesFor", "replacementFor"],
  "/browser": ["check"],
  "/edge": ["check"],
  "/create": ["createEbb"],
  "/diff": [],
  "/mcp": ["McpServer"],
  "/api": ["fetchComponent"],
  "/purl": ["parsePurl", "createCanonicalAliases", "versContains", "pep440Matches"],
  "/data": [
    "getActiveData",
    "getDataStatus",
    "updateData",
    "buildDataBundle",
    "verifyArtifactSignature",
    "verifyDataBundle",
    "compareBundleVersions",
  ],
  "/data/load": ["loadEcosystem"],
  "/data/ecosystems": ["BUNDLED_ECOSYSTEMS"],
  "/data/ecosystems/npm": ["rules"],
  "/forecast": ["buildForecast", "runCountdown", "applyAsOf", "applyMinSupport", "predictEol"],
  "/registry": ["validateRegistryV2", "validateRegistry", "lintRuleFiles", "bundledRules", "decodeRegistry"],
  "/sbom": ["readSbom", "readCle", "readOpenEox", "exportCle"],
  "/compat": ["bundledCompatibilityTables", "baseImageOf", "releaseMetadata"],
  "/lookup": ["lookupProduct"],
  "/domain": ["severityValues"],
  "/errors": ["EbbError", "isCheckAllError", "RulesForError"],
};

test("every official entry point imports and exposes its modules", async () => {
  for (const [path, names] of Object.entries(ENTRY_POINTS)) {
    const module = (await import(`@velella/ebb${path}`)) as Record<string, unknown>;
    for (const name of names) assert.notEqual(module[name], undefined, `@velella/ebb${path} ${name}`);
  }
});

test("internal and removed paths are not importable", async () => {
  for (const path of ["check", "vers", "cache-paths", "data-source", "data/npm", "cli/commands/as-of", "entry/purl"]) {
    await assert.rejects(() => import(`@velella/ebb/${path}`), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" }, path);
  }
});
