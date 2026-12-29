import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { McpServer } from "../../src/mcp/index.js";

const EXPECTED_SNAPSHOT: Record<string, string> = {
  check:
    'Call before installing or upgrading a specific version. Pass a versioned PURL or supply version separately. Matches include sources and available migration guidance. Unknown coverage does not establish support. Example: {"purl":"pkg:npm/request@2.88.2"}.',
  check_all:
    'Call to audit multiple versions. Supply versioned PURLs or objects with purl and version. Results preserve input order, including individual errors. Example: {"items":["pkg:npm/request@2.88.2",{"purl":"node","version":"18.0.0"}]}.',
  check_install:
    'Call before running an install command. Checks packages parsed from npm, pnpm, yarn, bun, pip, cargo or go commands without executing them or resolving dependencies. Example: {"command":"npm install request@2.88.2"}.',
  decision_diff:
    'Call to explain why a lifecycle verdict differs: elapsed time, revised evidence, or both. Evaluates one version on two days against two local snapshots, offline. Example: {"purl":"pkg:npm/request","version":"2.88.2","from":"2026-06-01","to":"2026-07-01","fromData":"bundled","toData":"bundled"}.',
  diff: 'Call to compare lifecycle datasets. Reports added, changed, renamed and removed rules. Text defaults to Markdown. Use format json for JSON text. Example: {"from":"bundled","to":"active"}.',
  first_clean_version:
    'Call to find the first release of a package that no longer brings in a dependency. Reads a verified local dependency history file, offline. npm, PyPI and Cargo. Example: {"purl":"pkg:npm/express","dependency":"pkg:npm/qs","graph":"ebb-dependency-history.idx","as_of":"2026-12-01"}.',
  pick_version:
    'Call before choosing a runtime or a major version. Compare known release lines, sources and coverage gaps. A recommendation may be absent. Example: {"purl":"node","as_of":"2026-11-15"}.',
  predict_eol:
    'Call for a planning estimate when no end date has been announced. Returns a range with confidence and sources, or null if no estimate applies. Example: {"purl":"pkg:generic/golang","version":"1.26.0"}.',
  replacement_for:
    'Call for migration options for a specific version. Distinguishes successors, alternatives, upgrades and documented absence. Inspect structured matches for sources and migration steps. Example: {"purl":"pkg:npm/request","version":"2.88.2"}.',
  runtime_support:
    'Call to check a framework version against a runtime. Omit version to find the lowest known compatible release. Missing evidence yields unknown. Example: {"purl":"pkg:pypi/django","runtimePurl":"pkg:generic/python","runtimeVersion":"3.13"}.',
  sources_of:
    'Call with a rule ID to inspect citations, recorded source health, available archives, review history and migration guidance. Example: {"ruleId":"npm.package.request.deprecated"}.',
  timeline:
    'Call to inspect the operational consequences of lifecycle milestones for one component version. Returns evidence-linked milestones and per-operation statuses as of a UTC day. Example: {"purl":"pkg:generic/aws-lambda-runtime/nodejs22.x","version":"1.0.0","as_of":"2027-08-01"}.',
  upcoming:
    'Call to plan upgrades within a window (default 90 days). Returns dated events and sources. When datePrecision is month, display the year and month only. Example: {"within":"60d","ecosystem":"python","as_of":"2027-10-01"}.',
};

describe("MCP tool descriptions", () => {
  const server = new McpServer();

  it("every tool description says when to call it, contains an example, and is under 400 characters", async () => {
    const resp = await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });

    assert.ok(resp && resp.result);
    const tools = (resp.result as { tools: Array<{ name: string; description: string }> }).tools;

    for (const tool of tools) {
      assert.ok(
        tool.description.startsWith("Call "),
        `Tool "${tool.name}" description must state when to call it (start with 'Call ...'): got "${tool.description}"`,
      );
      assert.ok(
        tool.description.includes("Example:"),
        `Tool "${tool.name}" description must contain an example input: got "${tool.description}"`,
      );
      assert.ok(
        tool.description.length < 400,
        `Tool "${tool.name}" description must be under 400 characters: got ${tool.description.length} chars`,
      );
    }
  });

  it("snapshot test passes: runtime tool descriptions match the golden snapshot", async () => {
    const resp = await server.handleMessage({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });

    assert.ok(resp && resp.result);
    const tools = (resp.result as { tools: Array<{ name: string; description: string }> }).tools;

    const runtimeMap: Record<string, string> = {};
    for (const tool of tools) {
      runtimeMap[tool.name] = tool.description;
    }

    assert.deepEqual(runtimeMap, EXPECTED_SNAPSHOT);
  });

  it("server.json has the same descriptions as the code", () => {
    const manifestPath = resolve(process.cwd(), "server.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      _meta?: {
        "io.modelcontextprotocol.registry/publisher-provided"?: {
          toolDescriptions?: Record<string, string>;
        };
      };
    };

    const declaredDescriptions =
      manifest._meta?.["io.modelcontextprotocol.registry/publisher-provided"]?.toolDescriptions;
    assert.ok(declaredDescriptions, "server.json must have toolDescriptions in _meta");
    assert.deepEqual(declaredDescriptions, EXPECTED_SNAPSHOT);
  });
});
