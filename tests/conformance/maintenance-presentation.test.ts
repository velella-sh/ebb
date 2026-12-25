import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runCli } from "../../src/cli.js";
import { setDataLoader } from "../../src/data/load.js";
import { checkTool } from "../../src/mcp/tools/check.js";
import { checkAllTool } from "../../src/mcp/tools/check_all.js";
import { REGISTRY_V2_SCHEMA_VERSION } from "../../src/registry.js";
import { enrichSbom } from "../../src/sbom/index.js";

interface Vector {
  id: string;
  purl: string;
  evidence: unknown[];
  lines: string[];
}

const vectors = JSON.parse(readFileSync("tests/conformance/maintenance-presentation/vectors.json", "utf8")) as Vector[];
const readSync = () => ({
  schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
  ecosystem: "npm",
  rules: [],
  unmaintained: vectors.filter(({ evidence }) => evidence.length).map(({ purl, evidence }) => ({ purl, evidence })),
});
setDataLoader({ readSync, read: async () => readSync() } as unknown as Parameters<typeof setDataLoader>[0]);

async function cli(args: string[]) {
  let out = "";
  const code = await runCli(args, {
    stdout: { write: (text: string) => (out += text) },
    stderr: { write: () => {} },
  });
  return { code, out };
}

const signalLines = (text: string) => [...text.matchAll(/Maintenance signal: .*/g)].map(([line]) => line.trimEnd());

// ELF-COMPONENT-07 and ELF-SBOM-07: one package, one signal, on every surface.
for (const { id, purl, evidence, lines } of vectors) {
  test(`${id}: text, Markdown, JSON, MCP and SBOM give the same maintenance signal`, async () => {
    const expected = evidence.length ? evidence : undefined;
    const versioned = `${purl}@1.0.0`;

    for (const args of [
      ["check", versioned],
      ["check", versioned, "--format", "markdown"],
      ["check-all", "-"],
      ["check-all", "-", "--format", "markdown"],
      ["as-of", "2026-12-21", versioned],
    ]) {
      let out = "";
      const code = await runCli(args, {
        stdout: { write: (text: string) => (out += text) },
        stderr: { write: () => {} },
        stdin: (async function* () {
          yield `${versioned}\n`;
        })(),
      });
      assert.deepEqual(signalLines(out), lines, args.join(" "));
      assert.doesNotMatch(out, /end.of.life: [1-9]|: end-of-life/i);
      assert.equal(code, 0, args.join(" "));
    }

    const json = JSON.parse((await cli(["check", versioned, "--json"])).out);
    assert.deepEqual(json.unmaintainedEvidence, expected);
    assert.deepEqual(json.matches, []);

    const single = checkTool.handler({ purl: versioned }) as unknown as { structuredContent: Record<string, unknown> };
    assert.deepEqual(single.structuredContent.unmaintainedEvidence, expected);
    const batch = checkAllTool.handler({ items: [versioned] }) as unknown as {
      structuredContent: { results: Record<string, unknown>[] };
    };
    assert.deepEqual(batch.structuredContent.results[0]!.unmaintainedEvidence, expected);

    const document = {
      bomFormat: "CycloneDX",
      specVersion: "1.6",
      version: 1,
      components: [{ type: "library", name: id, purl: versioned }],
    };
    const enriched = enrichSbom(document, "cyclonedx").document as {
      components: { properties?: { name: string; value: string }[] }[];
    };
    const [component] = enriched.components;
    assert.deepEqual(
      (component!.properties ?? []).map(({ value }) => JSON.parse(value)),
      evidence,
    );
    assert.deepEqual(enrichSbom(enriched, "cyclonedx").document, enriched);
  });
}
