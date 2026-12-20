import { isoDate } from "./canonical.js";
import {
  type CalendarResult,
  type ManagedRegistry,
  type ManagedVendor,
  readManagedSchedules,
  type ScheduleRow,
} from "./managed-calendars.js";
import { ImporterError, type DraftRule, type Importer } from "./types.js";

interface ManagedDrafts {
  rules: DraftRule[];
  notes: string[];
}

export function draftManagedRules(results: readonly CalendarResult[], now: Date): ManagedDrafts {
  const rules = new Map<string, DraftRule>();
  const notes = new Set<string>();
  const today = isoDate(now);
  const nextYear = new Date(now);
  nextYear.setUTCFullYear(nextYear.getUTCFullYear() + 1);
  const afterYear = isoDate(nextYear);

  for (const { calendar, rows } of results) {
    const defaults = rows.filter((row) => row.recommended && row.vers && (!row.standard || row.standard > today));
    const target = defaults.length === 1 ? defaults[0] : undefined;
    for (const row of rows) {
      const prefix = `${calendar.product} ${row.version}`;
      if (row.reason || !row.vers) {
        notes.add(`${prefix}: ${row.reason ?? "No unambiguous range."}`);
        continue;
      }
      if (row.extendedReason) notes.add(`${prefix}: ${row.extendedReason}`);
      for (const phase of ["standard", "extended"] as const) {
        const deadline = row[phase];
        if (!deadline || (phase === "extended" && row.extendedReason)) continue;
        const minimum = row.vers.includes("/>=") ? row.vers.split(">=")[1]!.split("|")[0]! : row.vers.split("/")[1]!;
        const label =
          phase === "extended"
            ? "extended support"
            : calendar.boundary === "deprecated"
              ? "deprecation"
              : calendar.boundary === "end-of-life"
                ? "end of life"
                : "standard support";
        const boundary = calendar.boundary ? label : "end of " + label;
        const event =
          phase === "extended"
            ? "end-of-extended-support"
            : calendar.boundary === "deprecated"
              ? "deprecated"
              : deadline > today
                ? "scheduled-end-of-life"
                : (calendar.boundary ?? "end-of-support");
        const replacement = phase === "standard" ? nextSupportedLine(rows, row, today, afterYear) : undefined;
        const id = `${calendar.registry}.managed.${calendar.purl.replace("pkg:generic/", "").replaceAll("/", ".")}.${minimum}.${phase === "standard" ? (calendar.boundary ?? phase) : phase}`;
        const source = { title: `${calendar.product} calendar, ${row.version}: ${label}`, url: row.url };
        const earlier = rules.get(id);
        if (earlier) {
          if (earlier.deadline !== deadline)
            throw new ImporterError(`${prefix}: conflicting ${label} dates (${earlier.deadline}, ${deadline}).`);
          if (!earlier.sources.some(({ url }) => url === source.url)) earlier.sources.push(source);
          continue;
        }
        rules.set(id, {
          id,
          ecosystem: calendar.registry,
          purl: calendar.purl,
          vers: row.vers,
          event,
          title: `${prefix} reaches ${calendar.boundary ? boundary : "the " + boundary}`,
          summary: `${calendar.product} lists ${deadline} as the ${calendar.boundary ? boundary : label + " boundary"} for ${row.version}.`,
          severity: deadline > today || phase === "extended" ? "low" : "high",
          deadline,
          sources: [source],
          confidence: "likely",
          confidenceNote: "The provider calendar supplies the date. Corroboration is pending.",
          ...(target?.vers &&
            target.vers !== row.vers && {
              replacements: [
                {
                  purl: calendar.purl,
                  vers: target.vers,
                  name: calendar.product + " " + target.version,
                  kind: "upgrade" as const,
                  note: "Check the provider's required intermediate upgrades before migrating.",
                },
              ],
            }),
          ...(replacement && { replacement: `Plan an upgrade to ${calendar.product} ${replacement.version}.` }),
        });
      }
    }
  }

  return { rules: [...rules.values()], notes: [...notes].sort() };
}

function versionCompare(left: string, right: string): number {
  return left.localeCompare(right, "en", { numeric: true });
}

function nextSupportedLine(
  rows: readonly ScheduleRow[],
  current: ScheduleRow,
  today: string,
  afterYear: string,
): ScheduleRow | undefined {
  return rows
    .filter(
      (row) =>
        !row.reason &&
        row.vers?.includes("/>=") &&
        row.version.split(".").length === current.version.split(".").length &&
        row.start &&
        row.start <= today &&
        row.standard &&
        row.standard > afterYear &&
        versionCompare(row.version, current.version) > 0,
    )
    .sort((left, right) => versionCompare(left.version, right.version))[0];
}

/** Reuse the runner's single-registry validation and ebb-importer provenance. */
export function managedImporter(
  vendor: ManagedVendor,
  ecosystem: ManagedRegistry,
  calendars: Parameters<typeof readManagedSchedules>[2],
): Importer {
  const selected = calendars.filter((calendar) => calendar.registry === ecosystem);
  const sources = [
    ...new Set(
      selected
        .filter((calendar) => calendar.vendor === vendor)
        .flatMap((calendar) => calendar.tables.map((table) => table.url)),
    ),
  ].map((url) => ({ title: "Managed service vendor calendar", url }));
  return {
    id: `managed-${vendor}-${ecosystem}`,
    ecosystem,
    provenanceMethod: "upstream",
    description: `Managed ${ecosystem} records from ${vendor} vendor calendars`,
    sources,
    async import(context) {
      return draftManagedRules(await readManagedSchedules(vendor, context, selected), context.now);
    },
  };
}
