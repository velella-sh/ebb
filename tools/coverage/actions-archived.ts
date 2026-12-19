import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type RunnerAnnouncementStatus, runnerPurl } from "../importers/runner-images.js";
import { type ActionSelection, actionSelectionPath, archiveEvent } from "../importers/selection/actions-top.js";
import type { RegistryV2Rule } from "../../src/registry.js";

type Rule = Pick<RegistryV2Rule, "purl" | "vers" | "event" | "replacements" | "deadline">;

export function archivedActionCoverage(
  selection: Pick<ActionSelection, "selectedAt" | "archived" | "missingManifest">,
  announcedRunners: readonly RunnerAnnouncementStatus[],
  rules: readonly Rule[],
) {
  const relevant = new Map<string, Rule[]>();
  for (const rule of rules) relevant.set(rule.purl, [...(relevant.get(rule.purl) ?? []), rule]);
  const actions = selection.archived.map((repository) => {
    const match = relevant
      .get(`pkg:github/${repository}`)
      ?.find((rule) => rule.event === archiveEvent && rule.vers === "vers:semver/*");
    return {
      repository,
      covered: match !== undefined,
      successor: match?.replacements?.find((item) => item.kind === "successor")?.purl ?? null,
      ...(match ? {} : { reason: "Registry has no reviewed all-version archive rule." }),
    };
  });
  const runners = announcedRunners.map(({ issue, label, deadline, reason }) => {
    const covered =
      deadline !== undefined &&
      (relevant.get(runnerPurl(label)) ?? []).some(
        (rule) => rule.deadline === deadline && ["removed", "scheduled-end-of-life"].includes(rule.event),
      );
    return {
      issue,
      label,
      ...(deadline === undefined ? {} : { deadline }),
      covered,
      ...(covered ? {} : { reason: reason ?? "Registry has no reviewed rule matching this retirement date." }),
    };
  });
  return {
    schemaVersion: "ebb.coverage.actions-archived.v1",
    selectedAt: selection.selectedAt,
    actions: {
      archived: actions.length,
      covered: actions.filter((item) => item.covered).length,
      withSuccessor: actions.filter((item) => item.successor !== null).length,
      withoutRootManifest: selection.missingManifest.length,
      entries: actions,
    },
    runners: {
      announced: runners.length,
      covered: runners.filter((item) => item.covered).length,
      entries: runners,
    },
  };
}

async function main() {
  const [selection, announced, registry] = await Promise.all([
    readFile(actionSelectionPath, "utf8"),
    readFile("tools/importers/selection/runner-announcements.json", "utf8"),
    readFile("registry/github-actions.json", "utf8"),
  ]);
  const report = archivedActionCoverage(JSON.parse(selection), JSON.parse(announced).rows, JSON.parse(registry).rules);
  await writeFile(
    process.argv[2] ?? "metrics/coverage/actions-archived.json",
    `${JSON.stringify(metric(report), null, 2)}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  });
}
