import assert from "node:assert/strict";
import { test } from "node:test";
import { runCli } from "../../src/cli.js";
import { getDataLoader, setDataLoader } from "../../src/data/load.js";
import { replacementFor, replacementsFor } from "../../src/index.js";
import { replacementForTool } from "../../src/mcp/tools/replacement.js";
import type { NoSuccessor, RegistryV2Rule } from "../../src/index.js";

test("library, CLI, and MCP preserve candidates and share the explicit absence details", async () => {
  const component = "pkg:npm/successor-fixture";
  const version = "1.0.0";
  const source = "https://vendor.example.com/successor-policy";
  const marker: NoSuccessor = { reason: "vendor-names-none", source };
  const loader = getDataLoader();
  const raw = loader.readSync?.("registry/npm.json") as { rules: RegistryV2Rule[] };
  assert.ok(raw?.rules);
  const markerRule: RegistryV2Rule = {
    id: "npm.package.successor-fixture.deprecated",
    ecosystem: "npm",
    purl: component,
    vers: "vers:npm/*",
    event: "deprecated",
    severity: "low",
    title: "Successor fixture",
    summary: "The fixture vendor names no successor.",
    sources: [{ title: "Vendor policy", url: source, accessedAt: "2025-01-01" }],
    provenance: { observedAt: "2025-01-01", reviewedAt: "2025-01-01", reviewer: "fixture", method: "manual" },
    noSuccessor: marker,
  };
  const existing: ReturnType<typeof replacementFor> = replacementFor("pkg:npm/node-sass", "9.0.0");
  assert.equal(existing, "pkg:npm/sass");
  assert.deepEqual(replacementFor("pkg:npm/node-sass", "9.0.0", { details: true }), {
    replacement: existing,
    replacements: replacementsFor("pkg:npm/node-sass", "9.0.0"),
  });

  setDataLoader({
    read: (path) => loader.read(path),
    readSync: (path) =>
      path === "registry/npm.json" ? { ...raw, rules: [...raw.rules, markerRule] } : loader.readSync?.(path),
  });
  try {
    const details = replacementFor(component, version, { details: true });
    assert.deepEqual(details.noSuccessor, marker);
    assert.deepEqual(details.replacements, []);
    assert.equal(replacementFor(component, version), details.replacement);

    const invoke = async (args: string[]) => {
      let stdout = "";
      let stderr = "";
      await runCli(args, {
        stdout: {
          write: (text: string) => {
            stdout += text;
          },
        },
        stderr: {
          write: (text: string) => {
            stderr += text;
          },
        },
      });
      assert.equal(stderr, "");
      return stdout;
    };
    const json = JSON.parse(await invoke(["replacement", component, version, "--json"]));
    assert.deepEqual(json, { purl: component, version, ...details });
    const text = await invoke(["replacement", component, version]);
    assert.equal(text, `The vendor names no successor for ${component}@${version}.\n  Source: ${source}\n`);

    const mcp = await replacementForTool.handler({ purl: component, version });
    assert.equal(mcp.isError, false);
    assert.ok(mcp.structuredContent);
    const { matches, sourceUrls, ...summary } = mcp.structuredContent;
    assert.deepEqual(summary, json);
    assert.deepEqual(sourceUrls, [source]);
    assert.ok(Array.isArray(matches));
    assert.equal(matches.length, 1);
    assert.equal(matches[0].ruleId, markerRule.id);
    assert.deepEqual(matches[0].noSuccessor, marker);
    assert.deepEqual(JSON.parse(mcp.content[0]?.text ?? ""), json);
  } finally {
    setDataLoader(loader);
  }
});
