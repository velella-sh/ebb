import type { RegistryV2Rule } from "../../../src/registry.js";
import { versContains } from "../../../src/vers.js";
import { replayManagedCalendar, type Calendar, type ScheduleRow } from "../../importers/managed-calendars.js";
import type { Capture } from "./claim.js";

const managedKubernetes = new Set(["pkg:generic/amazon-eks", "pkg:generic/azure-aks"]);
const standard = new Set(["end-of-support", "end-of-life", "scheduled-end-of-life"]);
const phaseOf = (rule: RegistryV2Rule) =>
  standard.has(rule.event) ? "standard" : rule.event === "end-of-extended-support" ? "extended" : undefined;

export function managedCalendarEvidence(calendars: readonly Calendar[], captures: ReadonlyMap<string, Capture>) {
  const known = new Map(calendars.filter(({ purl }) => managedKubernetes.has(purl)).map((item) => [item.purl, item]));
  const cache = new Map<string, ScheduleRow[]>();
  function rowsFor(rule: RegistryV2Rule, archived: boolean): ScheduleRow[] {
    const calendar = known.get(rule.purl);
    if (!calendar) return [];
    const urls = new Set(calendar.tables.map(({ url }) => url));
    const sources = rule.sources.filter(({ url }) => urls.has(url));
    const responses = sources.map(
      ({ url, archiveUrl }) => [url, captures.get((archived && archiveUrl) || url)] as const,
    );
    const key = JSON.stringify([rule.purl, ...responses.map(([url, capture]) => [url, capture?.url])]);
    const old = cache.get(key);
    if (old) return old;
    let rows: ScheduleRow[] = [];
    try {
      const bodies = new Map(responses.flatMap(([url, capture]) => (capture ? ([[url, capture.body]] as const) : [])));
      rows = replayManagedCalendar(calendar, bodies).rows;
    } catch {
      // Changed or missing calendar tables do not establish a claim.
    }
    cache.set(key, rows);
    return rows;
  }

  const claim = (rule: RegistryV2Rule) => {
    const phase = phaseOf(rule);
    if (!phase || !rule.deadline) return;
    const matches = rowsFor(rule, true).filter((row) => row.vers === rule.vers && row[phase] && !row.reason);
    if (!matches.length || new Set(matches.map((row) => row[phase])).size !== 1) return;
    return {
      location: matches[0]!.url,
      date: matches[0]![phase] === rule.deadline,
      authoritative: true,
      reason: undefined,
    };
  };
  return {
    claim,
    complementary(left: RegistryV2Rule, right: RegistryV2Rule) {
      if (!known.has(left.purl) || left.purl !== right.purl || left.vers !== right.vers) return false;
      const end =
        phaseOf(left) === "standard" && phaseOf(right) === "extended"
          ? left
          : phaseOf(right) === "standard" && phaseOf(left) === "extended"
            ? right
            : undefined;
      const extended = end === left ? right : left;
      return (
        !!end?.deadline &&
        !!extended.deadline &&
        end.deadline < extended.deadline &&
        claim(end)?.date === true &&
        claim(extended)?.date === true
      );
    },
    supported(rule: RegistryV2Rule, versionRange: string, today: string) {
      const rows = rowsFor(rule, false).filter(
        ({ version }) => /^\d+\.\d+$/u.test(version) && versContains(versionRange, `${version}.0`),
      );
      return rows.some(
        (row) =>
          row.start &&
          row.start <= today &&
          row.standard &&
          row.standard >= today &&
          !row.reason &&
          rows.filter(({ version }) => version === row.version).every(({ standard }) => standard === row.standard),
      );
    },
  };
}
