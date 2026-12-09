import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isoDate } from "./canonical.js";
import {
  actionRepository,
  actionSelectionPath,
  archiveEvent,
  GITHUB_API,
  githubJson,
  hasManifest,
  inspectActions,
} from "./selection/actions-top.js";
import { fetchJson, ImporterError, type DraftRule, type Importer, type ImporterContext } from "./types.js";

function archivedActionId(name: string): string {
  const component = name.replace("/", ".");
  const suffix = component.includes("_")
    ? `${component.replaceAll("_", "-")}.${createHash("sha256").update(name).digest("hex").slice(0, 12)}`
    : component;
  return `github-actions.archived.${suffix}`;
}

const readmeAccept = "application/vnd.github.raw+json";
interface RepoMetadata {
  full_name: string;
  description: string | null;
  default_branch: string;
  archived: boolean;
}

export function declaredSuccessor(readme: string): string | undefined {
  const opening = readme
    .split(/^#{2,6}\s/m, 1)[0]!
    .split("\n")
    .slice(0, 30)
    .join("\n");
  const notices = [
    ...opening.matchAll(
      /^.*\b(?:successor|replacement|replaced by|migrat(?:e|ing) to|use .+ instead|recommend(?:ed|ing)?)\b.*$/gim,
    ),
    ...opening.matchAll(/^\*{0,2}Maintained Actions:\*{0,2}\s*\n(?:[ \t]*[-*].+\n?)+/gim),
  ];
  const names = new Set(
    notices
      .flatMap(([notice]) => [
        ...[...notice.matchAll(/https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9_.-]+)(?=[\s)>\]])/gi)].map(
          (match) => match[1]!,
        ),
        ...[...notice.matchAll(/`([a-z0-9-]+\/[a-z0-9_.-]+)`/gi)].map((match) => match[1]!),
      ])
      .map((name) => name.toLowerCase()),
  );
  return names.size === 1 ? names.values().next().value : undefined;
}

async function ownerReadme(context: ImporterContext, name: string, branch: string): Promise<string> {
  const url = `${GITHUB_API}/repos/${name}/readme?ref=${encodeURIComponent(branch)}`;
  try {
    return await context.fetchText(url, { ...githubJson, accept: readmeAccept });
  } catch (error) {
    if (error instanceof ImporterError && error.message.endsWith("HTTP 404")) return "";
    throw error;
  }
}

export function createArchivedActionsImporter(readSelection: () => Promise<readonly string[]>): Importer {
  return {
    id: "actions-archived",
    ecosystem: "github-actions",
    description: "Archived Action repositories with a root Action manifest",
    sources: [{ title: "GitHub repository API", url: "https://docs.github.com/rest/repos/repos#get-a-repository" }],
    async import(context) {
      const selected = [...new Set(await readSelection())].sort();
      const repositories = await inspectActions(context, selected, "archived");
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      for (const [name, repo] of repositories) {
        if (!repo.isArchived) continue;
        if (!hasManifest(repo)) {
          notes.push(`${name}: no root Action manifest on the default branch.`);
          continue;
        }
        const apiUrl = `${GITHUB_API}/repos/${name}`;
        const metadata = await fetchJson<RepoMetadata>(context, apiUrl, githubJson);
        if (typeof metadata.full_name !== "string" || metadata.full_name.toLowerCase() !== name)
          throw new ImporterError(`GitHub returned a different repository for ${name}; refresh the selection.`);
        if (!metadata.archived) continue;
        if (typeof metadata.default_branch !== "string" || metadata.default_branch !== repo.defaultBranchRef?.name)
          throw new ImporterError(`GitHub changed the default branch for ${name} during the scan; retry the importer.`);
        const candidate = declaredSuccessor(await ownerReadme(context, name, metadata.default_branch));
        const active =
          candidate && candidate !== name
            ? (await inspectActions(context, [candidate], "all")).get(candidate)
            : undefined;
        const successor = candidate && active && !active.isArchived && hasManifest(active) ? candidate : undefined;
        if (candidate && !successor)
          notes.push(`${name}: README replacement ${candidate} is not a verified active Action.`);

        rules.push({
          id: archivedActionId(name),
          ecosystem: "github-actions",
          purl: `pkg:github/${name}`,
          vers: "vers:semver/*",
          event: archiveEvent,
          title: `${name} is archived`,
          summary: `The owner archived the GitHub Action repository ${name}. The archive flag does not give a retirement date.`,
          severity: "medium",
          confidence: "likely",
          confidenceNote: "GitHub's archive flag identifies the owner action but gives no effective retirement date.",
          noDeadline: { reason: "vendor-gives-no-date", source: apiUrl, checkedAt: isoDate(context.now) },
          ...(successor
            ? {
                replacements: [
                  {
                    purl: `pkg:github/${successor}`,
                    name: successor,
                    kind: "successor" as const,
                    note: "The archived Action maintainer names this Action in its README.",
                  },
                ],
              }
            : {}),
          sources: [
            { title: `GitHub repository: ${name}`, url: `https://github.com/${name}` },
            { title: `GitHub archived flag: ${name}`, url: apiUrl },
            ...(successor
              ? [{ title: "Owner README naming the successor", url: `https://github.com/${name}#readme` }]
              : []),
          ],
          ...(typeof metadata.description === "string" && metadata.description.trim()
            ? { "x-github-actions": { repositoryDescription: metadata.description } }
            : {}),
        });
      }
      if (rules.length > 0)
        notes.push("Verify archive captures and record the passing evidence checks before accepting the drafts.");
      return { rules, notes };
    },
  };
}

export const archivedActionsImporter = createArchivedActionsImporter(async () => {
  const snapshot = JSON.parse(await readFile(actionSelectionPath, "utf8")) as {
    schemaVersion: string;
    repositories: string[];
  };
  if (
    snapshot.schemaVersion !== "ebb.actions-top.v1" ||
    !Array.isArray(snapshot.repositories) ||
    !snapshot.repositories.every((name) => typeof name === "string" && actionRepository.test(name))
  )
    throw new ImporterError("Invalid archived Action selection.");
  return snapshot.repositories;
});
