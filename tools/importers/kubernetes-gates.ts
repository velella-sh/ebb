import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { isIsoDate } from "../../src/registry.js";
import { captureDay } from "../archive-reference.js";
import { isoDate } from "./canonical.js";
import { RELEASE_ANNOUNCEMENTS } from "./kubernetes-1.js";
import { ImporterError, type DraftRule, type Importer } from "./types.js";

const GATE_NAME = /^[A-Za-z][A-Za-z0-9]*$/u;
const MINOR = /^1\.(0|[1-9]\d{0,2})$/u;
export const GATE_FOLDER = "content/en/docs/reference/command-line-tools-reference/feature-gates";
const REMOVED_PAGE = "https://kubernetes.io/docs/reference/command-line-tools-reference/feature-gates-removed/";

interface ReleaseAnnouncement {
  date: string;
  url: string;
}
const RELEASES: Readonly<Record<string, ReleaseAnnouncement>> = {
  ...RELEASE_ANNOUNCEMENTS,
  "1.28": { date: "2023-08-15", url: "https://kubernetes.io/blog/2023/08/15/kubernetes-v1-28-release/" },
  "1.30": { date: "2024-04-17", url: "https://kubernetes.io/blog/2024/04/17/kubernetes-v1-30-release/" },
  "1.31": { date: "2024-08-13", url: "https://kubernetes.io/blog/2024/08/13/kubernetes-v1-31-release/" },
  "1.33": { date: "2025-04-23", url: "https://kubernetes.io/blog/2025/04/23/kubernetes-v1-33-release/" },
  "1.34": { date: "2025-08-27", url: "https://kubernetes.io/blog/2025/08/27/kubernetes-v1-34-release/" },
  "1.35": { date: "2025-12-17", url: "https://kubernetes.io/blog/2025/12/17/kubernetes-v1-35-release/" },
  "1.36": { date: "2026-04-22", url: "https://kubernetes.io/blog/2026/04/22/kubernetes-v1-36-release/" },
  "1.37": { date: "2026-08-26", url: "https://kubernetes.io/blog/2026/08/26/kubernetes-v1-37-release/" },
};

// Exact replay timestamps verified against the release announcement URLs above.
const RELEASE_CAPTURES: Readonly<Record<string, string>> = {
  "1.25": "20260706020744",
  "1.26": "20261126180704",
  "1.27": "20261126180701",
  "1.28": "20261126180644",
  "1.29": "20261006075352",
  "1.30": "20261009190917",
  "1.31": "20261126180624",
  "1.32": "20260917111651",
  "1.33": "20261120120035",
  "1.34": "20261119191844",
  "1.35": "20261202140258",
  "1.36": "20261011160640",
  "1.37": "20261016153022",
};

function archive(url: string, timestamp: string | undefined) {
  return timestamp
    ? { archiveUrl: `https://web.archive.org/web/${timestamp}id_/${url}`, archivedAt: captureDay(timestamp) }
    : {};
}

interface GateStage {
  stage: string;
  defaultValue: boolean;
  fromVersion: string;
  toVersion?: string;
}
interface GateEntry {
  name: string;
  file: string;
  sha256: string;
  removed: boolean;
  stages: GateStage[];
}
export interface GateSnapshot {
  websiteCommit: string;
  websiteCommitDate?: string;
  gates: GateEntry[];
}

export function readGate(file: string, text: string): GateEntry | undefined {
  const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(text)?.[1];
  if (!frontMatter) throw new Error(`${file}: missing YAML front matter.`);
  const doc = parse(frontMatter);
  if (doc.content_type !== "feature_gate") return undefined;
  const name: string = doc.title;
  if (!GATE_NAME.test(name) || !/^[A-Za-z0-9-]+\.md$/u.test(file) || !Array.isArray(doc.stages)) {
    throw new Error(`${file}: invalid feature gate front matter.`);
  }
  if (doc.removed !== undefined && typeof doc.removed !== "boolean") throw new Error(`${name}: invalid removed flag.`);
  const stages = doc.stages.map(({ stage, defaultValue, fromVersion, toVersion }: GateStage) => ({
    stage,
    defaultValue,
    fromVersion,
    ...(toVersion === undefined ? {} : { toVersion }),
  }));
  return { name, file, sha256: createHash("sha256").update(text).digest("hex"), removed: doc.removed === true, stages };
}

export function readGateDirectory(directory: string, websiteCommit: string, websiteCommitDate?: string): GateSnapshot {
  if (!/^[a-f0-9]{40}$/u.test(websiteCommit)) throw new Error("Record a full Kubernetes website commit SHA.");
  if (websiteCommitDate !== undefined && !isIsoDate(websiteCommitDate)) {
    throw new Error("Record the website commit date as YYYY-MM-DD.");
  }
  const gates = readdirSync(directory)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .flatMap((file) => {
      const gate = readGate(file, readFileSync(join(directory, file), "utf8"));
      return gate ? [gate] : [];
    });
  if (!gates.length) throw new Error("No Kubernetes feature gate front matter in the selected directory.");
  if (new Set(gates.map(({ name }) => name.toLowerCase())).size !== gates.length)
    throw new Error("Duplicate feature gate identifier.");
  return { websiteCommit, ...(websiteCommitDate ? { websiteCommitDate } : {}), gates };
}

export function gateRemovals(snapshot: GateSnapshot) {
  return snapshot.gates
    .filter(({ removed }) => removed)
    .map(({ name, file, stages }) => {
      const last = stages.at(-1);
      const match = typeof last?.toVersion === "string" && MINOR.exec(last.toVersion);
      const minor = match ? Number(match[1]) + 1 : undefined;
      const release = minor === undefined ? undefined : `1.${minor}`;
      const announcement = release ? RELEASES[release] : undefined;
      const reason = !release
        ? "No final Kubernetes minor in the source"
        : minor! < 25
          ? "Removed before Kubernetes 1.25"
          : !last ||
              typeof last.defaultValue !== "boolean" ||
              !["alpha", "beta", "stable", "ga", "deprecated"].includes(last.stage?.toLowerCase())
            ? "Unusable final stage or default in the source"
            : !announcement
              ? "No verified release announcement date"
              : undefined;
      return { name, file, last, release, announcement, reason };
    });
}

export function kubernetesGateImporter(snapshot?: GateSnapshot): Importer {
  return {
    id: "kubernetes-gates",
    ecosystem: "kubernetes",
    provenanceMethod: "upstream",
    description: "Kubernetes feature-gate removals from pinned website front matter",
    sources: [{ title: "Removed Kubernetes feature gates", url: REMOVED_PAGE }],
    async import(context) {
      if (!snapshot) throw new ImporterError("Provide --gate-website with a local checkout of the Kubernetes website.");
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      for (const { name, file, last, release, announcement, reason } of gateRemovals(snapshot)) {
        if (reason || !last || !release || !announcement) {
          notes.push(`${name}: ${reason ?? "unresolved removal"}`);
          continue;
        }
        const stable = ["stable", "ga"].includes(last.stage.toLowerCase());
        const behavior = stable
          ? ` The graduated feature is always ${last.defaultValue ? "enabled" : "disabled"}.`
          : "";
        const pinnedFile = `kubernetes/website/${snapshot.websiteCommit}/${GATE_FOLDER}/${file}`;
        rules.push({
          id: `kubernetes.feature-gate.${name.toLowerCase()}.removed`,
          ecosystem: "kubernetes",
          purl: `pkg:generic/kubernetes/feature-gate/${name}`,
          vers: `vers:semver/>=${release}.0`,
          event: "removed",
          severity: "high",
          confidence: "likely",
          confidenceNote:
            "Pinned Kubernetes front matter and release publication establish the removal boundary. Human review is required for confirmed confidence.",
          deadline: announcement.date,
          title: `${name} feature gate was removed`,
          summary: `Kubernetes ${release} no longer recognizes the ${name} feature gate. Passing it to a component's feature-gates option fails startup.${behavior}`,
          sources: [
            {
              title: "Removed Kubernetes feature gates",
              url: REMOVED_PAGE,
              accessedAt: isoDate(context.now),
              ...archive(REMOVED_PAGE, "20261023091207"),
            },
            {
              title: `${name} pinned website front matter`,
              url: `https://github.com/kubernetes/website/blob/${snapshot.websiteCommit}/${GATE_FOLDER}/${file}`,
              accessedAt: isoDate(context.now),
              ...(snapshot.websiteCommitDate && {
                archiveUrl: `https://raw.githubusercontent.com/${pinnedFile}`,
                archivedAt: snapshot.websiteCommitDate,
              }),
            },
            {
              title: `Kubernetes ${release} release announcement`,
              url: announcement.url,
              accessedAt: isoDate(context.now),
              ...archive(announcement.url, RELEASE_CAPTURES[release]),
            },
          ],
        });
      }
      return { notes, rules };
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, commit, output, commitDate] = process.argv.slice(2);
  if (!directory || !commit || !output)
    throw new Error("Usage: kubernetes-gates <feature gate directory> <website commit> <output> [UTC commit date]");
  const snapshot = readGateDirectory(directory, commit, commitDate);
  writeFileSync(output, `${JSON.stringify(snapshot, null, 2)}\n`);
}
