import { metric } from "../metrics/header.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { RegistryV2Rule } from "../../src/registry.js";
import {
  managedRecordingContext,
  readCalendars,
  readManagedSchedules,
  type CalendarResult,
  type ManagedVendor,
} from "../importers/managed-calendars.js";
import { draftManagedRules } from "../importers/managed-draft.js";

const VENDORS = ["aws", "google", "azure", "heroku"] as const;
export async function replayManagedVendor(
  vendor: ManagedVendor,
): Promise<{ readAt: string; results: CalendarResult[] }> {
  const [context, calendars] = await Promise.all([managedRecordingContext(vendor), readCalendars()]);
  return {
    readAt: context.now.toISOString().slice(0, 10),
    results: await readManagedSchedules(vendor, context, calendars),
  };
}

export function managedCoverage(result: CalendarResult, readAt: string, rules: readonly RegistryV2Rule[]) {
  const phase = result.calendar.boundary ?? "standard";
  const current = rules.filter((rule) => rule.purl === result.calendar.purl);
  const { rules: proposals } = draftManagedRules([result], new Date(`${readAt}T00:00:00Z`));
  const covered = proposals.filter((proposal) =>
    current.some(
      (rule) =>
        rule.vers === proposal.vers &&
        rule.deadline === proposal.deadline &&
        (rule.event === proposal.event ||
          (!result.calendar.boundary &&
            proposal.event !== "end-of-extended-support" &&
            (rule.event === "end-of-support" || rule.event === "scheduled-end-of-life"))),
    ),
  );
  return {
    vendor: result.calendar.vendor,
    product: result.calendar.product,
    purl: result.calendar.purl,
    registry: result.calendar.registry,
    sources: [...new Set(result.calendar.tables.map((table) => table.url))].map((url) => ({
      url,
      readAt: result.calendar.baseline.readAt,
    })),
    recordedRows: result.rows.length,
    datedRows: result.rows.filter((row) => row.standard || row.extended).length,
    existingRules: current.length,
    exactDatedRules: covered.length,
    rows: result.rows.map((row) => {
      const coveredPhases = covered
        .filter(
          (rule) =>
            rule.vers === row.vers &&
            rule.deadline === (rule.event === "end-of-extended-support" ? row.extended : row.standard),
        )
        .map((rule) => (rule.event === "end-of-extended-support" ? "extended" : phase));
      const uncovered =
        (row.standard && !coveredPhases.includes(phase)) || (row.extended && !coveredPhases.includes("extended"));
      return {
        version: row.version,
        source: row.url,
        ...(row.standardText !== undefined && { [phase]: row.standardText }),
        ...(row.extendedText !== undefined && { extended: row.extendedText }),
        ...(row.extendedReason && { extendedReason: row.extendedReason }),
        coveredPhases,
        ...(row.reason
          ? { reason: row.reason }
          : uncovered && { reason: "A calendar phase has no exact range and date in the target registry." }),
      };
    }),
  };
}

const legacyKubernetes = new Map([
  ["pkg:generic/amazon-eks", "pkg:generic/amazon-eks"],
  ["pkg:generic/google-kubernetes-engine", "pkg:generic/google-gke"],
  ["pkg:generic/azure-kubernetes-service", "pkg:generic/azure-aks"],
]);

export function auditManagedDuplicates(kubernetes: readonly RegistryV2Rule[], terraform: readonly RegistryV2Rule[]) {
  return terraform.flatMap((rule) => {
    const purl = legacyKubernetes.get(rule.purl);
    if (!purl) return [];
    const equivalent = kubernetes.find(
      (target) =>
        target.purl === purl &&
        target.vers === rule.vers &&
        target.event === rule.event &&
        target.deadline === rule.deadline,
    );
    return [
      {
        terraformRule: rule.id,
        canonicalPurl: purl,
        canonicalRule: equivalent?.id ?? null,
        ...(rule.deadline && { deadline: rule.deadline }),
      },
    ];
  });
}

async function currentRules(registry: string): Promise<RegistryV2Rule[]> {
  const text = await readFile(resolve(`registry/${registry}.json`), "utf8");
  return (JSON.parse(text) as { rules: RegistryV2Rule[] }).rules;
}

async function main(): Promise<void> {
  const [kubernetes, database, terraform, ...replays] = await Promise.all([
    currentRules("kubernetes"),
    currentRules("database"),
    currentRules("terraform"),
    ...VENDORS.map(replayManagedVendor),
  ]);
  const rules = [...kubernetes, ...database];
  const output = replays.flatMap(({ readAt, results }) =>
    results.map((result) => managedCoverage(result, readAt, rules)),
  );
  const terraformAudit = auditManagedDuplicates(kubernetes, terraform);
  process.stdout.write(`${JSON.stringify(metric({ calendars: output, terraformAudit }), null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();
