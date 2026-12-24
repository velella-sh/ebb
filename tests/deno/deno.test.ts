import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFile, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { packageTarball } from "../package-tarball.js";

function isDenoAvailable(): boolean {
  try {
    execFileSync("deno", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

test("deno: executes isomorphic browser entry with zero permissions", { skip: !isDenoAvailable() }, () => {
  const script = `
    import { check, checkAll, replacementFor, rulesFor } from "./dist/src/browser.js";

    const leftPad = check("pkg:npm/left-pad", "1.3.0");
    if (leftPad.status !== "deprecated") {
      throw new Error("Expected left-pad to be deprecated");
    }

    const replacement = replacementFor("pkg:npm/node-sass", "9.0.0");
    if (replacement !== "pkg:npm/sass") {
      throw new Error("Expected replacement pkg:npm/sass");
    }

    const rules = rulesFor("pkg:npm/left-pad");
    if (rules.length === 0) {
      throw new Error("Expected rules for left-pad");
    }

    const batch = checkAll([
      { purl: "pkg:npm/left-pad", version: "1.3.0" },
      { purl: "pkg:npm/react", version: "18.2.0" },
    ]);
    if (batch.summary.total !== 2 || batch.summary.byStatus.deprecated !== 1) {
      throw new Error("Unexpected batch summary in Deno: " + JSON.stringify(batch.summary));
    }
  `;

  // Runs with zero permission flags
  const output = execFileSync("deno", ["eval", script], {
    encoding: "utf8",
  });
  assert.equal(output.trim(), "");
});

test("deno: executes standard root entry with file permissions", { skip: !isDenoAvailable() }, () => {
  const script = `
    import { check, checkAll, replacementFor } from "./dist/src/index.js";

    const res = check("pkg:npm/request", "2.88.2");
    if (res.status !== "deprecated") {
      throw new Error("Expected request to be deprecated");
    }

    const replacement = replacementFor("pkg:npm/node-sass", "9.0.0");
    if (replacement !== "pkg:npm/sass") {
      throw new Error("Expected replacement pkg:npm/sass");
    }

    const batch = checkAll([
      { purl: "pkg:npm/request", version: "2.88.2" },
      { purl: "pkg:golang/github.com/gin-gonic/gin", version: "1.9.0" },
    ]);
    if (batch.summary.total !== 2) {
      throw new Error("Expected batch of 2");
    }
  `;

  const output = execFileSync("deno", ["eval", script], {
    encoding: "utf8",
  });
  assert.equal(output.trim(), "");
});

test("deno: checks the packaged root and subpaths from an HTTP module URL, as on JSR", {
  skip: !isDenoAvailable(),
}, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ebb-jsr-pack-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tarball = packageTarball(process.cwd(), directory);
  execFileSync("tar", ["-xzf", tarball, "-C", directory]);

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const file = /^\/(dist\/src\/[\w./-]+\.js|registry\/[\w./-]+\.json)$/.exec(pathname)?.[1];
    if (!file) {
      response.writeHead(404).end();
      return;
    }

    readFile(join(directory, "package", file), (error, source) => {
      if (error) response.writeHead(404).end();
      else {
        const mime = file.endsWith(".json") ? "application/json" : "application/javascript";
        response.writeHead(200, { "Content-Type": mime }).end(source);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address !== "string");

  const base = `http://127.0.0.1:${address.port}/dist/src`;
  const { stdout } = await promisify(execFile)(
    "deno",
    [
      "eval",
      "--no-lock",
      `import { check } from "${base}/index.js";
       import { McpServer, extractPurlAndVersion } from "${base}/mcp/index.js";
       import { detectSbom } from "${base}/sbom/index.js";
       import { readCle } from "${base}/cle/index.js";
       import { readOpenEox } from "${base}/openeox/index.js";
       if (![McpServer, extractPurlAndVersion, detectSbom, readCle, readOpenEox].every(fn => typeof fn === "function")) {
         throw new Error("Missing JSR subpath export");
       }
       const initialized = await new McpServer().handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize" });
       if (initialized?.result?.serverInfo?.version !== "${JSON.parse(readFileSync("package.json", "utf8")).version}") {
         throw new Error("Remote MCP version mismatch");
       }
       console.log(JSON.stringify(check("pkg:npm/request", "2.88.2", "2026-12-03")));`,
    ],
    {
      timeout: 20_000,
      env: { ...process.env, EBB_DATA_DIR: join(directory, "data-cache"), DENO_DIR: join(directory, "deno-cache") },
    },
  );
  const { check } = await import("../../src/index.js");
  assert.deepEqual(JSON.parse(stdout), check("pkg:npm/request", "2.88.2", "2026-12-03"));
});

test("deno: executes CLI binary under Deno runtime", { skip: !isDenoAvailable() }, () => {
  const okOutput = execFileSync(
    "deno",
    ["run", "--allow-read", "--allow-env", "--allow-sys", "dist/src/cli.js", "check", "pkg:npm/react@18.2.0"],
    { encoding: "utf8" },
  );
  assert.match(okOutput, /react/);

  try {
    execFileSync(
      "deno",
      ["run", "--allow-read", "--allow-env", "--allow-sys", "dist/src/cli.js", "check", "pkg:npm/left-pad@1.3.0"],
      { encoding: "utf8" },
    );
    assert.fail("Expected CLI to exit 1 for deprecated package");
  } catch (err: unknown) {
    const error = err as { status: number; stdout: string };
    assert.equal(error.status, 1);
    assert.match(error.stdout, /left-pad/);
    assert.match(error.stdout, /deprecated/i);
  }
});

test("deno: passes JSR dry-run publication check", { skip: !isDenoAvailable() }, () => {
  const result = spawnSync("deno", ["publish", "--dry-run", "--allow-dirty"], {
    encoding: "utf8",
  });
  const combined = `${result.stdout}\n${result.stderr}`;
  assert.equal(result.status, 0, combined);
  assert.match(combined, /Dry run complete/);
});

test("JSR exposes all explicit npm ESM entry points", () => {
  const npm = JSON.parse(readFileSync("package.json", "utf8")) as {
    exports: Record<string, { import?: string } | string | null>;
  };
  const jsr = JSON.parse(readFileSync("jsr.json", "utf8")) as { exports: Record<string, string> };

  for (const [entry, target] of Object.entries(npm.exports)) {
    if (!entry.includes("*") && target && typeof target === "object" && target.import) {
      assert.equal(jsr.exports[entry], target.import, entry);
    }
  }
});

test("every JSR entry point documents its module", () => {
  const { exports } = JSON.parse(readFileSync("jsr.json", "utf8")) as { exports: Record<string, string> };
  for (const [name, path] of Object.entries(exports)) {
    const source = readFileSync(path.replace("./dist/", "./").replace(/\.js$/, ".ts"), "utf8");
    assert.match(source, /@module/, name);
  }
});
