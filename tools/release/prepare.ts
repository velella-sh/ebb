/** Bump the version by exactly 0.0.1 in every manifest and build the release notes. */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const files = ["package.json", "jsr.json", "server.json"] as const;

/** One-time release transitions approved before a version moves to the next minor line. */
export const approvedTransitions: Readonly<Record<string, string>> = {
  "0.2.10": "0.3.0",
};

/** The approved next release version, shared by manifests, contracts, schemas and the workflow. */
export function nextRelease(version: string): string {
  const approved = approvedTransitions[version];
  if (approved) return approved;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match)
    throw new Error(`Cannot bump ${version}: only plain MAJOR.MINOR.PATCH versions are released automatically.`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

/** @deprecated Use {@link nextRelease}; kept for callers of the patch-only helper. */
export function nextPatch(version: string): string {
  return nextRelease(version);
}

/** Replace the version in the three manifests, including the npm package entry of server.json. */
export function bumpManifests(
  manifests: Record<(typeof files)[number], string>,
  from: string,
  to: string,
): Record<(typeof files)[number], string> {
  if (nextRelease(from) !== to) throw new Error(`${from} to ${to} is more than 0.0.1.`);
  const out = {} as Record<(typeof files)[number], string>;
  for (const name of files) {
    const data = JSON.parse(manifests[name]) as {
      version?: string;
      packages?: { registryType?: string; version?: string }[];
    };
    if (data.version !== from) throw new Error(`${name} is at ${data.version}, expected ${from}.`);
    data.version = to;
    for (const pkg of data.packages ?? []) {
      if (pkg.version !== undefined) {
        if (pkg.version !== from) throw new Error(`${name} package entry is at ${pkg.version}, expected ${from}.`);
        pkg.version = to;
      }
    }
    out[name] = `${JSON.stringify(data, null, 2)}\n`;
  }
  return out;
}

export interface MergedPull {
  number: number;
  title: string;
  author?: string;
}

export function releaseNotes(version: string, pulls: MergedPull[], dataChangelog: string): string {
  const lines = [`## Ebb ${version}`, "", "### Merged pull requests", ""];
  if (pulls.length === 0) lines.push("No pull requests were merged since the previous release.");
  for (const pull of [...pulls].sort((a, b) => a.number - b.number)) {
    lines.push(`- ${pull.title} (#${pull.number})${pull.author ? ` by @${pull.author}` : ""}`);
  }
  lines.push("", "### Data changelog", "", dataChangelog.trim() || "No lifecycle data changes.", "");
  return lines.join("\n");
}

function main(args: string[]): void {
  const [notesFile, pullsFile, changelogFile] = args;
  if (!notesFile || !pullsFile || !changelogFile)
    throw new Error("Usage: prepare.ts <notes-out> <merged-pulls.json> <data-changelog.md>");
  const manifests = Object.fromEntries(files.map((f) => [f, readFileSync(f, "utf8")])) as Record<
    (typeof files)[number],
    string
  >;
  const from = (JSON.parse(manifests["package.json"]) as { version: string }).version;
  const to = nextRelease(from);
  const bumped = bumpManifests(manifests, from, to);
  for (const f of files) writeFileSync(f, bumped[f]);
  const pulls = JSON.parse(readFileSync(pullsFile, "utf8")) as MergedPull[];
  const notes = releaseNotes(to, pulls, readFileSync(changelogFile, "utf8"));
  const removals = readFileSync(new URL("../../../DATA-CHANGELOG.md", import.meta.url), "utf8")
    .split("## Removals in " + to + "\n")[1]
    ?.split("\n## ")[0];
  writeFileSync(notesFile, removals ? notes + "\n### Removals\n" + removals : notes);
  console.log(to);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
