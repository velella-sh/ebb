// Detects changes to the rules and reviewed declaration directory since the last data release.
//
//   node dist/tools/release/data-release-needed.js [logPath] [--root <root>] [--previous-declaration-index <path>]
//
// Prints "changed" or "unchanged" and exits 0 either way.

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { buildDataBundle } from "../../src/data-bundle.js";
import { verifyReleaseLog } from "../../src/data-release-log.js";
import { readDeclarationIndex } from "../importers/declared-index.js";

function option(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

async function reviewedDeclarationSources(root: string, indexPath?: string): Promise<string[]> {
  const entries = await readDeclarationIndex(root, indexPath);
  return entries
    .filter(({ validation }) => validation === "valid")
    .map(({ component, source }) => JSON.stringify([component, source]))
    .sort();
}

export async function isDataReleaseNeeded(
  options: {
    logPath?: string | undefined;
    logText?: string | undefined;
    root?: string | undefined;
    previousDeclarationIndex?: string | undefined;
  } = {},
): Promise<"changed" | "unchanged"> {
  let logText = options.logText;
  if (logText === undefined && options.logPath) {
    try {
      logText = await readFile(resolve(options.logPath), "utf8");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        logText = "";
      } else {
        throw error;
      }
    }
  }

  // If there is no release log or it's empty, a release is needed
  if (!logText || logText.trim() === "") {
    return "changed";
  }

  const entries = verifyReleaseLog(logText);
  if (entries.length === 0) {
    return "changed";
  }

  const lastEntry = entries.at(-1)!;
  const root = options.root ?? resolve(".");

  // Build the current bundle (content digest is deterministic from registry content)
  const currentBundle = await buildDataBundle({
    root,
    createdAt: "2026-01-01T00:00:00Z",
    minimumEbbVersion: "0.1.0",
  });

  if (options.previousDeclarationIndex) {
    const [previous, current] = await Promise.all([
      reviewedDeclarationSources(root, options.previousDeclarationIndex),
      reviewedDeclarationSources(root),
    ]);
    if (previous.length !== current.length || previous.some((entry, index) => entry !== current[index])) {
      return "changed";
    }
  }

  return currentBundle.manifest.contentDigest === lastEntry.contentDigest ? "unchanged" : "changed";
}

export async function main(argv: string[]): Promise<void> {
  const root = option(argv, "--root");
  const previousDeclarationIndex = option(argv, "--previous-declaration-index");
  let logPath = option(argv, "--log");
  if (!logPath) {
    for (const arg of argv) {
      if (!arg.startsWith("-")) {
        logPath = arg;
        break;
      }
    }
  }

  const result = await isDataReleaseNeeded({ logPath, previousDeclarationIndex, root });
  process.stdout.write(`${result}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
