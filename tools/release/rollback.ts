/** Set a broken release aside: deprecate it and move the tags back. Never unpublish. */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const packageName = "@velella/ebb";

export interface Plan {
  commands: string[][];
}

function compare(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  return (x[0] ?? 0) - (y[0] ?? 0) || (x[1] ?? 0) - (y[1] ?? 0) || (x[2] ?? 0) - (y[2] ?? 0);
}

/** The previous good version is the newest plain release below the broken one that is not already deprecated. */
export function previousGood(broken: string, versions: string[], deprecated: ReadonlySet<string> = new Set()): string {
  const candidates = versions
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v) && compare(v, broken) < 0 && !deprecated.has(v))
    .sort(compare);
  const found = candidates.at(-1);
  if (!found) throw new Error(`No earlier verified version than ${broken} exists to restore.`);
  return found;
}

export function rollbackPlan(broken: string, good: string, reason: string): Plan {
  if (!reason.trim()) throw new Error("A rollback needs a reason.");
  return {
    commands: [
      ["npm", "deprecate", `${packageName}@${broken}`, `Withdrawn automatically: ${reason}`],
      ["npm", "dist-tag", "add", `${packageName}@${good}`, "latest"],
      ["git", "tag", "-fa", "v0", `v${good}^{}`, "-m", "Release v0"],
      ["git", "push", "origin", "v0", "--force"],
    ],
  };
}

function main(args: string[]): void {
  const [broken, reason] = args;
  if (!broken || !reason) throw new Error("Usage: rollback.ts <broken-version> <reason>");
  const view = JSON.parse(
    execFileSync("npm", ["view", packageName, "versions", "--json"], { encoding: "utf8" }),
  ) as string[];
  const good = previousGood(broken, view);
  for (const [command, ...rest] of rollbackPlan(broken, good, reason).commands) {
    execFileSync(command ?? "", rest, { stdio: "inherit" });
  }
  console.log(`Deprecated ${broken}; latest and v0 now point to ${good}.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
