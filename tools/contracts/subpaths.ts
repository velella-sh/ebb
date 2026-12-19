import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { packRelease } from "../build/pack-minify.js";

type Target = string | null | { [condition: string]: Target };

function targetFiles(target: Target): string[] {
  if (typeof target === "string") return [target];
  return target
    ? Object.entries(target)
        .filter(([key]) => key !== "types")
        .flatMap(([, child]) => targetFiles(child))
    : [];
}

export function subpathsContract(tarball?: string) {
  const stage = mkdtempSync(join(tmpdir(), "ebb-subpaths-"));
  try {
    const archive = tarball ? resolve(tarball) : join(stage, packRelease({ destination: stage }).filename);
    execFileSync("tar", ["-xzf", archive], { cwd: stage });
    const cwd = join(stage, "package");
    const { name, exports }: { name: string; exports: Record<string, Target> } = JSON.parse(
      readFileSync(join(cwd, "package.json"), "utf8"),
    );
    const files = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" })
      .trimEnd()
      .split("\n")
      .map((file) => `./${file.slice("package/".length)}`);
    const candidates = new Set<string>();
    for (const [pattern, target] of Object.entries(exports)) {
      if (!pattern.includes("*")) {
        if (target !== null) candidates.add(pattern);
        continue;
      }
      for (const path of targetFiles(target)) {
        if (!path.includes("*")) continue;
        const [prefix, suffix] = path.split("*") as [string, string];
        for (const file of files) {
          if (!file.startsWith(prefix) || !file.endsWith(suffix)) continue;
          candidates.add(pattern.replaceAll("*", () => file.slice(prefix.length, file.length - suffix.length)));
        }
      }
    }
    // Resolve using the packed package's own exports map, including null exclusions and wildcard precedence.
    const inspect = `
      import { existsSync } from "node:fs";
      import { fileURLToPath } from "node:url";
      const { name, candidates } = JSON.parse(process.argv[1]);
      const entries = [];
      for (const subpath of candidates) {
        let url;
        try {
          url = import.meta.resolve(subpath === "." ? name : name + subpath.slice(1));
        } catch (error) {
          if (error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED") continue;
          throw error;
        }
        if (!existsSync(fileURLToPath(url))) continue;
        const names = url.endsWith(".json") ? ["default"] : Object.keys(await import(url)).sort();
        entries.push([subpath, Object.fromEntries(names.map((name) => [name, true]))]);
      }
      console.log(JSON.stringify(Object.fromEntries(entries)));
    `;
    const names: Record<string, Record<string, true>> = JSON.parse(
      execFileSync(
        process.execPath,
        ["--input-type=module", "--eval", inspect, JSON.stringify({ name, candidates: [...candidates] })],
        { cwd, encoding: "utf8", env: { ...process.env, EBB_OFFLINE: "1" } },
      ),
    );
    return { exports, names };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
