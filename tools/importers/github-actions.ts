import { parse as parseYaml } from "yaml";

import { versionScheme } from "../../src/vers.js";
import { isoDate } from "./canonical.js";
import { ACTION_CANDIDATES } from "./github-actions-candidates.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";

/**
 * Node.js runtimes GitHub has removed from the Actions runner, with the date it did and the post that says so.
 * This is evidence a maintainer checks by hand: add a row, with its source, when GitHub retires another runtime.
 */
export const RETIRED_RUNTIMES: Record<string, { date: string; source: { title: string; url: string } }> = {
  node12: {
    date: "2023-08-14",
    source: {
      title: "Removal of Node12 from the Actions runner",
      url: "https://github.blog/changelog/2023-07-16-github-actions-removal-of-node12-from-the-actions-runner/",
    },
  },
  node16: {
    date: "2024-11-12",
    source: {
      title: "End of life for Actions Node16",
      url: "https://github.blog/changelog/2024-09-25-end-of-life-for-actions-node16/",
    },
  },
  node20: {
    date: "2026-09-23",
    source: {
      title: "Node 20 is no longer available in GitHub Actions",
      url: "https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/",
    },
  },
};

export const ACTION_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const RELEASE_TAG = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/;
const MAJOR_TAG = /^v(\d+)$/;
/** Manifests read at once. */
const BATCH = 8;

const refsUrl = (action: string) => `https://github.com/${action}.git/info/refs?service=git-upload-pack`;

interface Manifest {
  /** `runs.using` from the action's metadata at the tag, or undefined when it names none. */
  using: string | undefined;
  file: string;
}

interface Tagged extends Manifest {
  tag: string;
}

interface Release extends Tagged {
  version: string;
  major: number;
}

async function readManifest(context: ImporterContext, action: string, tag: string): Promise<Manifest | undefined> {
  for (const file of ["action.yml", "action.yaml"]) {
    let text: string;
    try {
      text = await context.fetchText(`https://raw.githubusercontent.com/${action}/${tag}/${file}`);
    } catch (error) {
      if (/HTTP 404/.test((error as Error).message)) continue;
      throw error;
    }
    let using: unknown;
    try {
      using = (parseYaml(text) as { runs?: { using?: unknown } } | null)?.runs?.using;
    } catch {
      using = undefined;
    }
    return { using: typeof using === "string" ? using.toLowerCase() : undefined, file };
  }
  return undefined;
}

/** Every stable release and moving major tag of `action`, each with the manifest at that tag. */
async function readTags(context: ImporterContext, action: string) {
  const refs = await context.fetchText(refsUrl(action));
  // Smart HTTP ref advertisement: `<length><sha> refs/tags/<name>`, plus `^{}` for the commit of an annotated tag.
  const commits = new Map<string, string>();
  for (const [, sha, tag, peeled] of refs.matchAll(/([0-9a-f]{40}) refs\/tags\/([^\s^]+)(\^\{\})?$/gm)) {
    if (peeled || !commits.has(tag!)) commits.set(tag!, sha!);
  }

  const versions = new Map<string, string>();
  for (const tag of [...commits.keys()].sort()) {
    const match = RELEASE_TAG.exec(tag);
    if (!match) continue;
    const version = `${match[1]}.${match[2]}.${match[3] ?? "0"}`;
    // `v1.2.0` over `v1.2`: a range boundary is proven only by a full three-part tag.
    if (!versions.has(version) || match[3] !== undefined) versions.set(version, tag);
  }
  const moving = [...commits.keys()].filter((tag) => MAJOR_TAG.test(tag)).sort();

  const tags = [...versions.values(), ...moving];
  const manifests = new Map<string, Manifest>();
  for (let index = 0; index < tags.length; index += BATCH) {
    await Promise.all(
      tags.slice(index, index + BATCH).map(async (tag) => {
        const manifest = await readManifest(context, action, tag);
        if (manifest) manifests.set(tag, manifest);
      }),
    );
  }

  const compare = versionScheme("semver").compare;
  const releases: Release[] = [...versions]
    .sort(([a], [b]) => compare(a, b))
    .map(([version, tag]) => ({
      version,
      tag,
      major: Number(version.split(".")[0]),
      using: undefined,
      file: "action.yml",
      ...manifests.get(tag),
    }));
  const majorTags = moving
    .flatMap((tag): (Tagged & { major: number })[] => {
      const manifest = manifests.get(tag);
      return manifest ? [{ ...manifest, tag, major: Number(tag.slice(1)) }] : [];
    })
    .sort((a, b) => a.major - b.major);
  return { releases, majorTags };
}

/** The consecutive releases that declare `using`, and the VERS constraints that select exactly them. */
function band(releases: readonly Release[], using: string) {
  const constraints: string[] = [];
  const runs: { first: Release; last: Release }[] = [];
  const boundaries: Release[] = [];
  releases.forEach((release, index) => {
    const previous = releases[index - 1];
    const inside = release.using === using;
    if (inside === (previous?.using === using)) {
      if (inside && previous) runs[runs.length - 1]!.last = release;
      else if (inside) runs.push({ first: release, last: release });
      return;
    }
    if (inside) {
      runs.push({ first: release, last: release });
      if (index > 0) constraints.push(`>=${release.version}`);
    } else constraints.push(`<${release.version}`);
    if (index > 0) boundaries.push(release);
  });
  const names = runs.map(({ first, last }) => (first === last ? first.version : `${first.version} to ${last.version}`));
  const text = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!;
  const one = runs.length === 1 && runs[0]!.first === runs[0]!.last;
  return {
    constraints,
    boundaries,
    first: runs[0]!.first,
    last: runs.at(-1)!.last,
    text: `${one ? "Release" : "Releases"} ${text}`,
    one,
  };
}

const nodeVersion = (using: string | undefined) =>
  using && /^node\d+$/.test(using) ? Number(using.slice(4)) : undefined;

const githubActionsImporter = {
  id: "github-actions-runtime",
  ecosystem: "github-actions",
  description:
    "GitHub Actions releases that run on a Node.js runtime GitHub has retired, from each action's own metadata",
  sources: [
    {
      title: "Metadata syntax for GitHub Actions (runs.using)",
      url: "https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax#runs-for-javascript-actions",
    },
    ...Object.values(RETIRED_RUNTIMES).map((runtime) => runtime.source),
  ],

  async import(context, additional: readonly string[] = []) {
    const today = isoDate(context.now);
    const retired = (using: string | undefined) => {
      const entry = using ? RETIRED_RUNTIMES[using] : undefined;
      return entry !== undefined && entry.date <= today;
    };

    const rules: DraftRule[] = [];
    const notes: string[] = [];
    const upToDate: string[] = [];

    const actions = new Map<string, string>();
    for (const action of [...ACTION_CANDIDATES, ...additional])
      if (!actions.has(action.toLowerCase())) actions.set(action.toLowerCase(), action);
    const repoNames = [...actions.keys()].map((action) => action.split("/")[1]);
    // Actions that share a repository name need the owner in their rule id; GitHub's own keeps the short one.
    // shortcut: a later namesake renames a short id already in the registry, pin ids when one is reported.
    const idName = (action: string) => {
      const [owner, repo] = action.toLowerCase().split("/");
      const shared = repoNames.filter((name) => name === repo).length > 1;
      return shared && owner !== "actions" ? `${owner}.${repo}` : repo!;
    };

    for (const action of [...actions.values()].sort()) {
      if (!ACTION_NAME.test(action)) {
        notes.push(`Skipped ${action}: not an owner/repo action name.`);
        continue;
      }
      let found: Awaited<ReturnType<typeof readTags>>;
      try {
        found = await readTags(context, action);
      } catch (error) {
        if (!/HTTP (401|404)/.test((error as Error).message)) throw error;
        notes.push(`Skipped ${action}: the repository was not found.`);
        continue;
      }
      const { releases, majorTags } = found;
      if (!releases.some((release) => release.using !== undefined)) {
        notes.push(`Skipped ${action}: no action.yml was found at any release tag.`);
        continue;
      }
      if (!releases.some((release) => nodeVersion(release.using) !== undefined)) {
        const using = [...new Set(releases.map((release) => release.using ?? "unset"))].join(", ");
        notes.push(`Skipped ${action}: not a JavaScript action (runs.using is ${using}).`);
        continue;
      }

      const supported = (entry: Manifest) => nodeVersion(entry.using) !== undefined && !retired(entry.using);
      const latest = releases.at(-1)!;
      if (!supported(latest)) {
        notes.push(
          `Skipped ${action}: no release runs on a supported runtime yet (the latest, ${latest.version}, uses ${latest.using}).`,
        );
        continue;
      }
      let first = releases.length - 1;
      while (first > 0 && supported(releases[first - 1]!)) first--;
      const target = releases[first]!;

      const runtimes = Object.keys(RETIRED_RUNTIMES).filter(
        (using) => retired(using) && releases.some((release) => release.using === using),
      );
      if (runtimes.length === 0) {
        upToDate.push(action);
        continue;
      }

      const manifestSource = ({ tag, file }: Tagged) => ({
        title: `${action} ${tag} action manifest`,
        url: `https://raw.githubusercontent.com/${action}/${tag}/${file}`,
      });
      for (const using of runtimes) {
        const runtime = RETIRED_RUNTIMES[using]!;
        const node = nodeVersion(using);
        const { constraints, boundaries, first: start, last, text, one } = band(releases, using);
        const moving = majorTags.filter((entry) => entry.using === using);
        const manifests = new Map(
          [start, ...boundaries, target, ...moving].map((entry) => [entry.tag, manifestSource(entry)]),
        );
        rules.push({
          id: `github-actions.${idName(action)}.${using}`,
          ecosystem: "github-actions",
          purl: `pkg:github/${action.toLowerCase()}`,
          vers: `vers:semver/${constraints.join("|")}`,
          event: "end-of-support",
          title: `Unsupported ${action} Node.js ${node} runtime`,
          summary: `${text} of ${action} ${one ? "runs" : "run"} on Node.js ${node}. GitHub removed Node.js ${node} from Actions runners on ${runtime.date}.`,
          severity: "high",
          replacement: `${action}@v${target.major} or later`,
          deadline: runtime.date,
          sources: [runtime.source, ...manifests.values()],
          // supportedFromMajor goes with the range that ends where the supported releases start.
          "x-github-actions": {
            ...(releases.indexOf(last) === first - 1 && { supportedFromMajor: target.major }),
            majorTags: moving.map((entry) => entry.major),
          },
        });
      }
    }

    if (upToDate.length > 0)
      notes.push(
        `No release uses a retired runtime, so no rule (remove them from ACTION_CANDIDATES if they stay that way): ${upToDate.join(", ")}.`,
      );
    return { rules, notes, ...(additional.length && { observedPurls: upToDate.map((name) => "pkg:github/" + name) }) };
  },
} satisfies Importer;

export const githubActionsRuntimeImporter: Importer = githubActionsImporter;
export function githubActions(additional: string[]): Importer {
  return { ...githubActionsRuntimeImporter, import: (context) => githubActionsImporter.import(context, additional) };
}
