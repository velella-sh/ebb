import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { McpServer, type McpToolResult } from "../../src/mcp/index.js";
import { rpc } from "../../tools/contracts/mcp.js";
import { markdown, type Digest } from "../../tools/site-data/cutoff.js";
import { cutoffData } from "../../src/mcp/resources/cutoff-data.js";
import { packageTarball } from "../package-tarball.js";
import { StdioJsonRpcSession } from "./stdio-wait.js";
import { historyGraph } from "../first-clean-version/graph.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");
const rootPkg = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")) as {
  name: string;
  version: string;
};

// The release excludes registry/sources.lock.json. Only source health and its
// status alias depend on that local monitoring file for these example calls.
function comparableResult(result: McpToolResult) {
  const text = result.content[0]!.text;
  return JSON.parse(
    JSON.stringify(
      {
        text: text.startsWith("{") ? JSON.parse(text) : text,
        structuredContent: result.structuredContent,
      },
      (_key, value) => {
        if (value?.url && value.health !== undefined) {
          assert.equal(value.health, value.status);
          const { health, status, ...citation } = value;
          return citation;
        }
        return value;
      },
    ),
  );
}

function expectedTarballName(version: string): string {
  // npm pack renames @scope/name@version → scope-name-version.tgz
  return `velella-ebb-${version}.tgz`;
}

function listNonNodeModulesEntries(appDir: string): string[] {
  const allowed = new Set(["package.json", "package-lock.json", "node_modules"]);
  return readdirSync(appDir).filter((name) => !allowed.has(name));
}

describe("MCP packed tarball stdio", () => {
  it("installs the packed package and checks every advertised tool over stdio", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-mcp-"));
    let child: ChildProcessWithoutNullStreams | undefined;
    let session: StdioJsonRpcSession | undefined;
    try {
      const tarballPath = packageTarball(repoRoot, tempRoot);
      assert.equal(basename(tarballPath), expectedTarballName(rootPkg.version));

      const appDir = join(tempRoot, "app");
      mkdirSync(appDir, { recursive: true });
      writeFileSync(
        join(appDir, "package.json"),
        JSON.stringify({ name: "ebb-packed-mcp-consumer", version: "1.0.0", private: true, type: "module" }, null, 2),
      );

      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarballPath], {
        cwd: appDir,
        stdio: "pipe",
      });

      const outside = listNonNodeModulesEntries(appDir);
      assert.deepEqual(outside, [], `install must not create files outside node_modules; found: ${outside.join(", ")}`);
      assert.ok(statSync(join(appDir, "node_modules", "@velella", "ebb")).isDirectory());

      const installedRoot = join(appDir, "node_modules", "@velella", "ebb");
      const installedPkg = JSON.parse(readFileSync(join(installedRoot, "package.json"), "utf8")) as {
        name: string;
        version: string;
      };
      assert.equal(installedPkg.version, rootPkg.version);
      assert.equal(installedPkg.name, rootPkg.name);
      assert.ok(readFileSync(join(installedRoot, "dist", "src", "cli.js"), "utf8").length > 0);
      assert.ok(readFileSync(join(installedRoot, "dist", "src", "mcp", "index.js"), "utf8").length > 0);
      assert.throws(() => readFileSync(join(installedRoot, "conformance", "requirements.json")), { code: "ENOENT" });
      assert.ok(readFileSync(join(installedRoot, "conformance", "vector.schema.json"), "utf8").length > 0);

      const binEbb = join(appDir, "node_modules", ".bin", "ebb");
      const purl = "pkg:npm/request@2.88.2";
      const canonicalUrl = "https://velella.sh/ebb/rules/npm-package-request-deprecated/";
      const source = "https://www.npmjs.com/package/request";
      function cli(...options: string[]): string {
        return execFileSync(binEbb, ["check", purl, "--fail-on", "never", ...options], {
          cwd: appDir,
          encoding: "utf8",
        });
      }
      const lines = cli().split(/\r?\n/u);
      assert.ok(lines.some((line) => line === `  Lifecycle evidence: ${canonicalUrl}`));
      assert.ok(lines.some((line) => line === `    - ${source}`));
      assert.ok(cli("--format", "markdown").includes(`(${canonicalUrl})`));
      const json = JSON.parse(cli("--json"));
      assert.equal(json.schemaVersion, 1);
      assert.equal(json.matches[0].ruleId, "npm.package.request.deprecated");
      assert.equal(Object.hasOwn(json.matches[0], "canonicalUrl"), false);

      child = spawn(binEbb, ["mcp"], {
        cwd: appDir,
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env, PATH: `${join(appDir, "node_modules", ".bin")}:${process.env.PATH ?? ""}` },
      });
      session = new StdioJsonRpcSession(child, { timeoutMs: 10000 });

      session.write({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "packed-test", version: "1.0.0" },
        },
      });
      const initResp = (await session.waitForResponse(1)) as {
        jsonrpc: string;
        result: { serverInfo: { name: string; version: string } };
      };
      assert.equal(initResp.jsonrpc, "2.0");
      assert.equal(initResp.result.serverInfo.name, installedPkg.name);
      assert.equal(
        initResp.result.serverInfo.version,
        installedPkg.version,
        "handshake serverInfo.version must match installed package.json",
      );

      session.write({ jsonrpc: "2.0", id: "list", method: "tools/list" });
      const available = (await session.waitForResponse("list")) as {
        result: { tools: { name: string; description: string }[] };
      };
      const manifest = JSON.parse(readFileSync(join(repoRoot, "server.json"), "utf8"));
      const snapshot = manifest._meta["io.modelcontextprotocol.registry/publisher-provided"].toolDescriptions;
      assert.equal(available.result.tools.length, 13);
      assert.deepEqual(
        Object.fromEntries(available.result.tools.map(({ name, description }) => [name, description])),
        snapshot,
      );

      for (const [model, snapshot] of Object.entries(cutoffData)) {
        const uri = "ebb://cutoff/" + model;
        session.write({ jsonrpc: "2.0", id: model, method: "resources/read", params: { uri } });
        const response = (await session.waitForResponse(model)) as { result: { contents: unknown[] } };
        const dir = process.env.EBB_CUTOFF_DIR;
        const text = dir ? readFileSync(join(dir, model + ".json"), "utf8") : snapshot;
        assert.deepEqual(response.result.contents, [{ uri, mimeType: "application/json", text }]);
        if (dir) assert.equal(readFileSync(join(dir, model + ".md"), "utf8"), markdown(JSON.parse(text) as Digest));
      }

      const candidate = new McpServer();
      assert.deepEqual(available.result, await rpc(candidate, "tools/list"));
      // Replay every published example against both the candidate and the installed wire protocol.
      for (const { name, description } of available.result.tools) {
        const example = /Example: (.+)\.$/u.exec(description);
        assert.ok(example, name);
        const params = { name, arguments: JSON.parse(example[1]!) };
        // This example names a downloaded history file, so it runs against a generated one.
        if (name === "first_clean_version") {
          const graph = join(tempRoot, "history.idx");
          writeFileSync(graph, await historyGraph());
          params.arguments = { ...params.arguments, purl: "pkg:npm/root", dependency: "pkg:npm/old", graph };
        }
        const id = "example-" + name;
        session.write({ jsonrpc: "2.0", id, method: "tools/call", params });
        const response = (await session.waitForResponse(id)) as { result: McpToolResult };
        assert.equal(response.result.isError, false, name);
        assert.ok(response.result.structuredContent, name);
        const expected = (await rpc(candidate, "tools/call", params)) as McpToolResult;
        assert.deepEqual(comparableResult(response.result), comparableResult(expected), name);
      }

      session.write({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "check",
          arguments: { purl },
        },
      });
      const checkResp = (await session.waitForResponse(2)) as {
        result: { isError: boolean; content: Array<{ text: string }>; structuredContent: unknown };
      };
      assert.equal(checkResp.result.isError, false);
      const payload = JSON.parse(checkResp.result.content[0]!.text) as {
        status: string;
        matches: Array<{ date?: string | null; canonicalUrl?: string; sources: Array<{ url: string }> }>;
        provenance: { sources: string[] };
      };
      assert.equal(payload.status, "deprecated");
      assert.equal(payload.matches[0]?.canonicalUrl, canonicalUrl);
      assert.ok(payload.matches[0]?.sources.some(({ url }) => url === source));
      assert.deepEqual(checkResp.result.structuredContent, {
        ...payload,
        asOf: new Date().toISOString().slice(0, 10),
        sourceUrls: payload.provenance.sources,
        matches: payload.matches.map((match) => ({ ...match, deadline: match.date })),
      });

      // One declared range gets one answer from the installed library, CLI and MCP tool.
      const range = "vers:npm/>=2.0.0|<3.0.0";
      const libraryRange = JSON.parse(
        execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            'import { checkRange } from "@velella/ebb"; console.log(JSON.stringify(checkRange("pkg:npm/request", process.argv[1])));',
            range,
          ],
          { cwd: appDir, encoding: "utf8" },
        ),
      );
      assert.equal(libraryRange.status, "affected");
      const cliRange = execFileSync(binEbb, ["check", "pkg:npm/request", range, "--fail-on", "never", "--json"], {
        cwd: appDir,
        encoding: "utf8",
      });
      assert.deepEqual(JSON.parse(cliRange), libraryRange);
      session.write({
        jsonrpc: "2.0",
        id: "range",
        method: "tools/call",
        params: { name: "check", arguments: { purl: "pkg:npm/request", version: range } },
      });
      const mcpRange = (await session.waitForResponse("range")) as {
        result: {
          isError: boolean;
          structuredContent: { status: string; matches: { ruleId: string; overlap: string }[] };
        };
      };
      assert.equal(mcpRange.result.isError, false);
      const verdict = ({ status, matches }: { status: string; matches: { ruleId: string; overlap: string }[] }) => ({
        status,
        matches: matches.map(({ ruleId, overlap }) => ({ ruleId, overlap })),
      });
      assert.deepEqual(verdict(mcpRange.result.structuredContent), verdict(libraryRange));

      const go = "pkg:generic/golang";
      const version = "1.26.0";
      const installedPrediction = JSON.parse(
        execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            'import { predictEol } from "@velella/ebb/forecast"; console.log(JSON.stringify(predictEol(process.argv[1], process.argv[2])));',
            go,
            version,
          ],
          { cwd: appDir, encoding: "utf8" },
        ),
      );
      assert.equal(installedPrediction?.line, "1.26");
      const versions = JSON.parse(
        execFileSync(binEbb, ["versions", go, "--as-of", "2026-11-28", "--json"], { cwd: appDir, encoding: "utf8" }),
      );
      assert.deepEqual(versions.predicted[0], installedPrediction);

      session.write({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "predict_eol", arguments: { purl: go, version } },
      });
      const prediction = (await session.waitForResponse(3)) as {
        result: { isError?: boolean; content: Array<{ text: string }>; structuredContent: unknown };
      };
      assert.ok(!prediction.result.isError);
      assert.deepEqual(prediction.result.structuredContent, {
        prediction: installedPrediction,
        purl: go,
        version,
        asOf: new Date().toISOString().slice(0, 10),
        dataVersion: installedPrediction.dataVersion,
        sourceUrls: installedPrediction.evidence.map(({ url }: { url: string }) => url),
      });
      assert.deepEqual(JSON.parse(prediction.result.content[0]!.text), { prediction: installedPrediction });

      session.write({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "runtime_support",
          arguments: { purl: "pkg:pypi/django", runtimePurl: "pkg:generic/python", runtimeVersion: "3.13" },
        },
      });
      const compat = (await session.waitForResponse(4)) as {
        result: {
          structuredContent: { status: string; version: string; row: { kind: string; source: { url: string } } };
        };
      };
      assert.equal(compat.result.structuredContent.status, "supported");
      assert.equal(compat.result.structuredContent.version, "2.0a1");
      assert.equal(compat.result.structuredContent.row.kind, "declared");
      assert.match(compat.result.structuredContent.row.source.url, /^https:\/\/pypi\.org\//u);

      const successorExamples = [
        ["pkg:npm/react-beautiful-dnd", "13.1.1", "pkg:npm/%40atlaskit/pragmatic-drag-and-drop", "successor"],
        ["pkg:pypi/pytest-runner", "6.0.0", "pkg:pypi/tox", "alternative"],
        ["pkg:pypi/urllib3", "1.26.20", "pkg:pypi/urllib3", "upgrade"],
        ["pkg:npm/nomnom", "1.8.1", "pkg:npm/commander", "alternative"],
        ["pkg:npm/%40types/jest", "26.0.5", "pkg:npm/%40types/jest", "upgrade"],
        ["pkg:composer/doctrine/cache", "2.2.0", "pkg:composer/symfony/cache", "alternative"],
        ["pkg:maven/mysql/mysql-connector-java", "8.0.33", "pkg:maven/com.mysql/mysql-connector-j", "successor"],
        ["pkg:generic/golang", "1.25.0", "pkg:generic/golang", "upgrade"],
        [
          "pkg:generic/kubernetes/extensions/Ingress",
          "1.0.0-beta.1",
          "pkg:generic/kubernetes/networking.k8s.io/Ingress",
          "successor",
        ],
        [
          "pkg:generic/aws-lambda-runtime/nodejs14.x",
          "1.0.0",
          "pkg:generic/aws-lambda-runtime/nodejs22.x",
          "successor",
        ],
      ] as const;
      const installedSuccessors: unknown[] = JSON.parse(
        execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `import assert from "node:assert/strict";
          import { replacementFor, rulesFor } from "@velella/ebb";
          const rows = ${JSON.stringify(successorExamples)}.map(([purl, version, target, kind]) => {
            const details = replacementFor(purl, version, { details: true });
            assert.ok(details.replacements.some((item) => item.purl === target && item.kind === kind));
            return { purl, version, ...details };
          });
          assert.equal(rulesFor("pkg:pypi/superlinked")[0]?.requires?.python, "3.12");
          assert.equal(rulesFor("pkg:npm/next").find((rule) => rule.id === "npm.package.next.15.support-end")?.requires?.node, "20.9.0");
          assert.equal(rulesFor("pkg:pypi/django").find((rule) => rule.id === "python.package.django-5.1.eol")?.requires?.python, "3.10");
          console.log(JSON.stringify(rows));`,
          ],
          { cwd: appDir, encoding: "utf8" },
        ),
      );
      for (const [index, [purl, version]] of successorExamples.entries()) {
        const id = index + 5;
        const cliPayload = JSON.parse(
          execFileSync(binEbb, ["replacement", purl, version, "--json"], {
            cwd: appDir,
            encoding: "utf8",
          }),
        );
        assert.deepEqual(cliPayload, installedSuccessors[index]);
        session.write({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "replacement_for", arguments: { purl, version } },
        });
        const response = (await session.waitForResponse(id)) as {
          result: { isError: boolean; content: Array<{ text: string }> };
        };
        assert.equal(response.result.isError, false);
        assert.deepEqual(JSON.parse(response.result.content[0]!.text), installedSuccessors[index]);
      }

      const retired = "pkg:npm/npmlog";
      const retiredVersion = "7.0.1";
      const noSuccessor = { reason: "vendor-names-none", source: "https://registry.npmjs.org/npmlog/latest" };
      const installedAbsence = JSON.parse(
        execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            'import { replacementFor } from "@velella/ebb"; console.log(JSON.stringify(replacementFor(process.argv[1], process.argv[2], { details: true })));',
            retired,
            retiredVersion,
          ],
          { cwd: appDir, encoding: "utf8" },
        ),
      );
      assert.deepEqual(installedAbsence, { replacement: null, replacements: [], noSuccessor });
      const expectedAbsence = { purl: retired, version: retiredVersion, ...installedAbsence };
      const cliAbsence = spawnSync(binEbb, ["replacement", retired, retiredVersion, "--json"], {
        cwd: appDir,
        encoding: "utf8",
      });
      assert.equal(cliAbsence.status, 1, cliAbsence.stderr);
      assert.equal(cliAbsence.stderr, "");
      assert.deepEqual(JSON.parse(cliAbsence.stdout), expectedAbsence);
      session.write({
        jsonrpc: "2.0",
        id: "vendor-absence",
        method: "tools/call",
        params: { name: "replacement_for", arguments: { purl: retired, version: retiredVersion } },
      });
      const absence = (await session.waitForResponse("vendor-absence")) as {
        result: { isError: boolean; content: Array<{ text: string }>; structuredContent: unknown };
      };
      assert.equal(absence.result.isError, false);
      assert.deepEqual(JSON.parse(absence.result.content[0]!.text), expectedAbsence);
      const { matches, sourceUrls, ...context } = absence.result.structuredContent as {
        matches: Array<{ noSuccessor?: typeof noSuccessor }>;
        sourceUrls: string[];
      };
      assert.deepEqual(matches[0]?.noSuccessor, noSuccessor);
      assert.ok(sourceUrls.includes(noSuccessor.source));
      assert.deepEqual(context, {
        ...expectedAbsence,
        asOf: new Date().toISOString().slice(0, 10),
        dataVersion: installedPkg.version,
      });

      await session.finish();
      assert.ok(session.allResponses.length >= 2);
      assert.equal(session.stderr, "", `unexpected stderr: ${session.stderr}`);
    } finally {
      if (session) {
        await session.dispose();
      } else if (child && child.exitCode === null && !child.killed) {
        child.kill("SIGKILL");
      }
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
