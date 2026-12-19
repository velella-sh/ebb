import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Block } from "./inventory.js";

export type Outcome = {
  block: Block;
  status: "run" | "validated" | "illustrative" | "network" | "failed";
  detail?: string;
  line?: number;
};

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const fixedDate = process.env.EBB_DOCS_AS_OF ?? "2026-12-05";
const clock = `import { mock } from "node:test"; mock.timers.enable({ apis: ["Date"], now: new Date(${JSON.stringify(fixedDate)}) });`;

export function withConsumer<T>(
  root: string,
  version: string | undefined,
  callback: (cwd: string) => T,
  tarball?: string,
): T {
  if (version !== undefined && !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version)) {
    throw new Error("Provide an exact published version, such as 0.2.1");
  }
  const temp = mkdtempSync(join(tmpdir(), "ebb-docs-"));
  try {
    let source = `@velella/ebb@${version}`;
    if (tarball && version !== undefined) throw new Error("Choose either a tarball or a published version");
    if (tarball) source = tarball;
    else if (version === undefined) {
      const pack = execFileSync(npm, ["pack", "--json", "--ignore-scripts", "--pack-destination", temp], {
        cwd: root,
        encoding: "utf8",
      });
      const archives = JSON.parse(pack) as [{ filename: string }];
      source = join(temp, archives[0].filename);
    }
    const cwd = join(temp, "consumer");
    mkdirSync(cwd);
    writeFileSync(join(cwd, "package.json"), '{"type":"module","private":true}\n');
    execFileSync(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--save-exact", source], {
      cwd,
      stdio: "pipe",
    });
    const installed = JSON.parse(readFileSync(join(cwd, "node_modules/@velella/ebb/package.json"), "utf8")) as {
      version: string;
    };
    if (version !== undefined && installed.version !== version) {
      throw new Error(`Expected @velella/ebb@${version}, installed ${installed.version}`);
    }
    return callback(cwd);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function runNode(cwd: string, args: string[], input?: string) {
  return spawnSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", "--import", `data:text/javascript,${encodeURIComponent(clock)}`, ...args],
    {
      cwd,
      input: input ?? "",
      encoding: "utf8",
      timeout: 15_000,
      env: {
        PATH: process.env.PATH,
        HOME: cwd,
        USERPROFILE: cwd,
        NO_COLOR: "1",
        TZ: "UTC",
        EBB_DATA_DIR: join(cwd, ".ebb"),
      },
    },
  );
}

export function skip(block: Block): Outcome | undefined {
  const marker = block.marker;
  if (!marker || (marker.type !== "illustrative" && marker.type !== "network")) return undefined;
  return { block, status: marker.type, detail: marker.detail };
}
