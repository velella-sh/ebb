import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, test } from "node:test";
import { Ajv2020, type AnySchema } from "ajv/dist/2020.js";
import { McpServer } from "../../src/mcp/index.js";
import type {
  McpResourceDefinition,
  McpResourceResult,
  McpToolDefinition,
  McpToolResult,
} from "../../src/mcp/types.js";
import { commands, standaloneCommands } from "../../src/cli/contract.js";
import { cliGoldens } from "../../tools/testing/refresh-cli-golden.js";
import { rpc } from "../../tools/contracts/mcp.js";
import { historyGraph } from "../first-clean-version/graph.js";

const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
for (const name of [
  "result.v1",
  "rule.v2",
  "release-metadata.v1",
  "release-history.v1",
  "cli-output.v1",
  "lifecycle-consequences.v1",
  "decision-diff.v1",
]) {
  ajv.addSchema(JSON.parse(readFileSync(`schemas/${name}.schema.json`, "utf8")));
}

function schemaUrl(reference: string): string {
  const [name, pointer] = reference.split("#");
  return `https://github.com/velella-sh/ebb/schemas/${name}.schema.json${pointer ? `#${pointer}` : ""}`;
}

function validateJson(schema: AnySchema, value: unknown, label: string): void {
  const validate = ajv.compile(schema);
  assert.ok(validate(value), `${label}: ${ajv.errorsText(validate.errors)}`);
}

test("every CLI command with JSON output validates against its named schema", () => {
  const contracts = new Map(
    Object.entries(commands).flatMap(([name, command]) => (command.json ? [[name, command.json]] : [])),
  );
  contracts.set("validate", standaloneCommands.validate.jsonFormat);
  const seen = new Set<string>();
  cliGoldens(undefined, false, ({ name, command, exit, stdout, stderr }) => {
    const reference = contracts.get(command);
    if (!reference || name === "cache-path" || name === "cache-clear") return;
    if (name === "update") {
      assert.equal(exit, 1);
      validateJson({ $ref: schemaUrl("cli-output.v1#/$defs/error") }, JSON.parse(stderr), name);
      return;
    }
    assert.ok(exit === 0 || exit === 1, `${name} failed: ${stderr}`);
    validateJson({ $ref: schemaUrl(reference) }, JSON.parse(stdout), name);
    seen.add(command);
  });
  assert.deepEqual(seen, new Set(contracts.keys()));
});

test("both versions schemas accept installed-version metadata and legacy output", () => {
  const legacy = { $ref: schemaUrl("cli-output.v1#/$defs/versions") };
  const profile = { $ref: schemaUrl("cli-output.v1#/$defs/versions-with-history") };
  for (const [asOf, hasHistory] of [
    ["2026-12-19", false],
    ["2026-12-20", true],
  ] as const) {
    const result = JSON.parse(
      execFileSync(process.execPath, ["dist/src/bin.js", "versions", "pkg:gem/rails", "--as-of", asOf, "--json"], {
        encoding: "utf8",
      }),
    );
    assert.equal(Object.hasOwn(result, "history"), hasHistory);
    validateJson(legacy, result, asOf);
    validateJson(profile, result, asOf);
  }
  const before = {
    purl: "pkg:gem/rails",
    asOf: "2026-12-20",
    lines: [],
    recommendation: null,
    reason: "",
    complete: false,
    notes: [],
    versionCommand: 123,
  };
  assert.ok(ajv.compile(legacy)(before));
  assert.equal(ajv.compile(profile)(before), false);
});

describe("MCP tool structured output and outputSchema validation", () => {
  const server = new McpServer();
  const directory = mkdtempSync(join(tmpdir(), "ebb-graph-"));
  const graphPath = join(directory, "history.idx");
  before(async () => writeFileSync(graphPath, await historyGraph()));
  after(() => rmSync(directory, { recursive: true, force: true }));

  it("every registered tool declares an outputSchema", async () => {
    const resp = await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });

    assert.ok(resp && resp.result);
    const tools = (resp.result as { tools: McpToolDefinition[] }).tools;
    assert.equal(tools.length, 13);
    assert.deepEqual(tools.map((tool) => tool.name).sort(), toolCalls.map((fixture) => fixture.name).sort());

    for (const tool of tools) {
      assert.ok(tool.outputSchema, `Tool "${tool.name}" must declare an outputSchema in its tool definition`);
      assert.equal(tool.outputSchema.type, "object", `Tool "${tool.name}" outputSchema must be of type object`);
    }
  });

  const toolCalls: Array<{ name: string; args: Record<string, unknown> }> = [
    { name: "check", args: { purl: "pkg:npm/request@2.88.2" } },
    { name: "check_all", args: { items: ["pkg:npm/request@2.88.2"] } },
    { name: "check_install", args: { command: "npm install request@2.88.2" } },
    { name: "diff", args: { from: "bundled", to: "active", format: "json" } },
    {
      name: "decision_diff",
      args: {
        purl: "pkg:npm/request",
        version: "2.88.2",
        from: "2026-06-01",
        to: "2026-07-01",
        fromData: "bundled",
        toData: "bundled",
      },
    },
    {
      name: "first_clean_version",
      args: { purl: "pkg:npm/root", dependency: "pkg:npm/old", graph: graphPath, as_of: "2026-01-01" },
    },
    { name: "pick_version", args: { purl: "node", as_of: "2026-11-15" } },
    { name: "predict_eol", args: { purl: "pkg:generic/golang", version: "1.26.0" } },
    { name: "replacement_for", args: { purl: "pkg:npm/request", version: "2.88.2" } },
    {
      name: "runtime_support",
      args: { purl: "pkg:pypi/django", version: "5.1.3", runtimePurl: "pkg:generic/python", runtimeVersion: "3.13" },
    },
    { name: "sources_of", args: { ruleId: "npm.package.request.deprecated" } },
    { name: "upcoming", args: { as_of: "2026-01-01" } },
    {
      name: "timeline",
      args: { purl: "pkg:generic/aws-lambda-runtime/nodejs22.x", version: "1.0.0", as_of: "2027-08-01" },
    },
  ];

  for (const { name, args } of toolCalls) {
    it(`validates structuredContent of tool "${name}" against its declared outputSchema`, async () => {
      const listResp = await server.handleMessage({
        jsonrpc: "2.0",
        id: `list-${name}`,
        method: "tools/list",
      });
      const tools = (listResp?.result as { tools: McpToolDefinition[] }).tools;
      const toolDef = tools.find((t) => t.name === name);
      assert.ok(toolDef && toolDef.outputSchema);

      validateJson(toolDef.inputSchema, args, `input of ${name}`);

      const callResp = await server.handleMessage({
        jsonrpc: "2.0",
        id: `call-${name}`,
        method: "tools/call",
        params: { name, arguments: args },
      });

      assert.ok(callResp && callResp.result);
      const toolResult = callResp.result as McpToolResult;
      assert.equal(toolResult.isError, false);

      // 1. Text output must be preserved for older clients
      assert.ok(toolResult.content.length > 0);
      assert.equal(toolResult.content[0]?.type, "text");
      assert.ok((toolResult.content[0]?.text.length ?? 0) > 0);

      // 2. Structured content must be returned
      assert.ok(toolResult.structuredContent, `Tool "${name}" must return structuredContent next to text content`);

      // 3. Structured content must validate against declared outputSchema
      validateJson(toolDef.outputSchema, toolResult.structuredContent, `output of ${name}`);
    });
  }

  it("validates each JSON resource's decoded content", async () => {
    const { resources } = (await rpc(server, "resources/list")) as { resources: McpResourceDefinition[] };
    for (const { uri, mimeType } of resources) {
      if (mimeType !== "application/json") continue;
      const schema = server.getResource(uri)?.contentSchema;
      assert.ok(schema, `Missing content schema for ${uri}`);
      const { contents } = (await rpc(server, "resources/read", { uri })) as McpResourceResult;
      assert.ok(contents.length > 0);
      for (const content of contents) {
        assert.equal(content.mimeType, mimeType);
        assert.ok(content.text);
        validateJson(schema, JSON.parse(content.text), uri);
      }
    }
  });
});

test("CPE resolution and lookup history retain their public input and field types", async () => {
  type Source = { readonly url: string; readonly accessedAt: string };
  type History = {
    readonly history?: {
      readonly source: Source;
      readonly archives?: readonly Source[];
      readonly lines: readonly { readonly id: string; readonly first: string; readonly latest?: string }[];
      readonly gap?: string;
    };
    readonly versionCommand?: string;
    readonly versionCommandSource?: Source;
  };
  const { resolveCpe } = await import("../../src/cpe.js");
  const { lookupProduct } = await import("../../src/lookup.js");
  const resolve: (input: string) => { purl?: string; version?: string } = resolveCpe;
  const lookup: (name: string, version?: string) => Promise<History> = lookupProduct;
  const identity = resolve("cpe:2.3:a:nodejs:node.js:18.20.8:*:*:*:lts:*:*:*");
  assert.deepEqual(identity, { purl: "pkg:github/nodejs/node", version: "18.20.8" });
  const { history, versionCommand, versionCommandSource } = await lookup(identity.purl!, identity.version);
  assert.ok(history?.lines.some(({ latest }) => latest));
  assert.equal(versionCommand, "node --version");
  assert.ok(versionCommandSource?.url);
});
