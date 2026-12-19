import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { TestContext } from "node:test";

export function toolWorkspace(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-tool-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const read = (name: string) => readFileSync(join(cwd, name), "utf8");
  function write(name: string, data: string) {
    const path = join(cwd, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data, { mode: 0o755 });
  }
  const env: NodeJS.ProcessEnv = { PATH: cwd, NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE };
  write("offline.mjs", "globalThis.fetch = async () => new Response(null, {status: 503});");
  function run(tool: string, ...args: string[]) {
    return spawnSync(
      process.execPath,
      ["--import", join(cwd, "offline.mjs"), resolve("dist/tools/" + tool + ".js"), ...args],
      { cwd, encoding: "utf8", env },
    );
  }
  return { cwd, read, write, run, env };
}

// Child processes inherit the native environment, including PATH, on Node 24.
export function setToolEnv(t: TestContext, values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }
}
