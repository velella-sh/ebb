import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { captureDay, replayTimestamp } from "../sources/archive-reference.js";
import { packRelease } from "./pack-minify.js";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

type Trail = { sources: Array<{ url: string; archiveUrl?: string }> };

/** Pick `count` items without replacement, deterministically for one `seed`. */
export function sample<T>(items: readonly T[], count: number, seed: number): T[] {
  const pool = [...items];
  let state = seed >>> 0 || 1;
  const next = (): number => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 2 ** 32;
  };
  for (let index = pool.length - 1; index > 0; index--) {
    const other = Math.floor(next() * (index + 1));
    [pool[index], pool[other]] = [pool[other]!, pool[index]!];
  }
  return pool.slice(0, count);
}

/**
 * Install the packed tarball in a clean project, call sourcesOf() on one rule per registry file and fetch
 * random archive URLs from the packed data. Never reads archive references from the working tree.
 */
export async function main(argv = process.argv.slice(2)): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: { count: { type: "string", default: "20" }, seed: { type: "string" } },
  });
  const count = Number(values.count);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("--count must be a positive integer.");
  const seed = values.seed === undefined ? Math.floor(Math.random() * 2 ** 32) : Number(values.seed);
  const root = resolve(".");
  const temp = mkdtempSync(join(tmpdir(), "ebb-packed-archives-"));
  try {
    const tarball = join(temp, packRelease({ root, destination: temp }).filename);
    const app = join(temp, "app");
    mkdirSync(app);
    writeFileSync(join(app, "package.json"), '{"name":"ebb-archive-consumer","private":true,"type":"module"}\n');
    execFileSync(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund", tarball], { cwd: app, stdio: "pipe" });
    const installed = join(app, "node_modules", "@velella", "ebb");
    const api = (await import(pathToFileURL(join(installed, "dist", "src", "index.js")).href)) as {
      sourcesOf: (ruleId: string) => Trail;
    };
    // Rule ids come from the packed registry files, not from the working tree.
    const registries = readdirSync(join(installed, "registry")).filter(
      (name) => name.endsWith(".json") && !name.startsWith("sources.lock") && !name.startsWith("_"),
    );
    const archives: Array<{ ruleId: string; url: string; archiveUrl: string }> = [];
    let missing = 0;
    let checkedRules = 0;
    for (const name of registries.sort()) {
      const registry = JSON.parse(readFileSync(join(installed, "registry", name), "utf8")) as {
        rules?: Array<{ id: string }>;
      };
      const rule = registry.rules?.[0];
      if (!rule) continue;
      checkedRules++;
      for (const source of api.sourcesOf(rule.id).sources) {
        if (!source.archiveUrl) {
          missing++;
          console.error(`${rule.id}: ${source.url} has no archiveUrl`);
        }
      }
    }
    // Sample from every source of every packed rule.
    for (const name of registries) {
      const registry = JSON.parse(readFileSync(join(installed, "registry", name), "utf8")) as {
        rules?: Array<{ id: string }>;
      };
      for (const rule of registry.rules ?? []) {
        for (const source of api.sourcesOf(rule.id).sources) {
          if (source.archiveUrl) archives.push({ ruleId: rule.id, url: source.url, archiveUrl: source.archiveUrl });
        }
      }
    }
    console.log(`Checked ${checkedRules} rules (one per registry file); ${missing} sources lack an archiveUrl.`);
    let failures = missing;
    const unique = [...new Map(archives.map((entry) => [entry.archiveUrl, entry])).values()];
    const chosen = sample(unique, count, seed);
    console.log(`Fetching ${chosen.length} random archive URLs (seed ${seed}).`);
    for (const { ruleId, archiveUrl } of chosen) {
      const timestamp = replayTimestamp(archiveUrl);
      let outcome = "ok";
      try {
        const response = await fetch(archiveUrl, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
        await response.body?.cancel();
        const memento = response.headers.get("Memento-Datetime");
        const expected =
          timestamp === undefined
            ? undefined
            : `${captureDay(timestamp)}T${timestamp.slice(8, 10)}:${timestamp.slice(10, 12)}:${timestamp.slice(12, 14)}Z`;
        if (response.status !== 200) outcome = `HTTP ${response.status}`;
        else if (expected !== undefined && (!memento || Date.parse(memento) !== Date.parse(expected)))
          outcome = `timestamp mismatch (${memento ?? "no Memento-Datetime"})`;
      } catch (error) {
        outcome = (error as Error).message;
      }
      if (outcome !== "ok") failures++;
      console.log(`${outcome === "ok" ? "PASS" : "FAIL"} ${ruleId} ${archiveUrl} ${outcome}`);
    }
    console.log(failures === 0 ? "All packed archive checks passed." : `${failures} packed archive checks failed.`);
    return failures === 0 ? 0 : 1;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error((error as Error).message);
      process.exit(2);
    },
  );
}
