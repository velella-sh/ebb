/**
 * PostgreSQL standard-end, conditional billing and forced-upgrade milestones for RDS, Cloud SQL and
 * Azure, written as `consequences` on the existing managed rules. New minor rules come from the
 * `managed-aws-database` importer; this one never adds or removes a rule.
 *
 *   node dist/tools/importers/managed-database-depth.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/managed-database-depth.js --record   read the provider pages again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { ConsequenceMilestoneDefinition } from "../../src/domain.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { writeRegistry } from "../build/registry-shards.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { decodeEntities, stripHtml } from "./html.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveContext } from "./kit/http.js";
import {
  type Calendar,
  exactScheduleDay,
  readCalendars,
  replayManagedCalendar,
  type ScheduleRow,
} from "./managed-calendars.js";
import { renderPromotion } from "./promote.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/managed-database-depth.json";
export const RECORDING_PATH = "tests/importers/recordings/managed-database-depth/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/managed-database-depth/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/managed-database-depth.json";
export const REGISTRY_PATH = "registry/database.json";
const REQUEST_CAP = 10;

const AWS = "https://docs.aws.amazon.com/AmazonRDS/latest";
export const URLS = {
  awsCalendar: `${AWS}/PostgreSQLReleaseNotes/postgresql-release-calendar.html`,
  awsPolicy: `${AWS}/UserGuide/extended-support-overview.html`,
  googleVersions: "https://docs.cloud.google.com/sql/docs/postgres/db-versions",
  googlePolicy: "https://docs.cloud.google.com/sql/docs/postgres/extended-support",
  azureVersions: "https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/concepts-version-policy",
  azureExtended: "https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/extended-support",
} as const;

const PROVIDERS = {
  aws: "pkg:generic/aws-rds/postgres",
  google: "pkg:generic/google-cloud-sql-postgresql",
  azure: "pkg:generic/azure-database-postgresql",
} as const;
export type Provider = keyof typeof PROVIDERS;

export interface DepthSelection {
  schemaVersion: "ebb.managed-database-depth.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string; capture?: string }[];
  digest: string;
}

export interface DepthBaseline {
  previousDataSha256: string;
  eligibleKeys: string[];
  coveredKeys: string[];
}

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: DepthSelection) {
  return sha256(JSON.stringify(core));
}

/** Keeps headings, tables and policy text; drops attributes so recordings stay small and stable. */
export function compact(html: string): string {
  // Repeat until stable so a removal cannot splice a new script tag together.
  let body = html;
  let previous: string;
  do {
    previous = body;
    body = body.replace(/<(script|style)\b[^]*?<\/\1\s*>/giu, "");
  } while (body !== previous);
  // Cloud SQL writes its billing footnote as bare text after the table, so keep that line too.
  const block = /<table\b[^]*?<\/table\s*>(?:\s*\*[^<]+)?|<(h[1-4]|p|li)\b[^>]*>[^]*?<\/\1\s*>/giu;
  return [...body.matchAll(block)]
    .map(([block]) => block.replace(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>/giu, "<$1$2>").replace(/\s+/gu, " "))
    .join("\n");
}

const text = (html: string) => decodeEntities(stripHtml(html)).replace(/\s+/gu, " ");

interface Milestone {
  id: string;
  event: ConsequenceMilestoneDefinition["event"];
  date: string;
  url: string;
  conditional?: string;
}

/** One provider version row: the rule it belongs to and the milestones its policy documents. */
export interface Fact {
  key: string;
  purl: string;
  vers?: string;
  phase: "standard" | "extended";
  deadline?: string;
  milestones: Milestone[];
  reason?: string;
}

const OPERATIONS = {
  "maintenance-end": ["use", "resource"],
  billing: ["none", "account"],
  "forced-upgrade": ["update", "resource"],
} as const;

export async function collect(context: ImporterContext) {
  const pages = new Map<string, string>();
  for (const url of Object.values(URLS)) pages.set(url, compact(await context.fetchText(url, { accept: "text/html" })));
  const accessedAt = isoDate(context.now);
  // A charge or automatic transition needs the provider's own sentence; a reworded page fails closed.
  const policy = (url: string, sentence: RegExp): RegExpExecArray => {
    const found = sentence.exec(text(pages.get(url)!));
    if (!found) throw new ImporterError(`Provider policy ${sentence} is missing at ${url}.`);
    return found;
  };
  policy(URLS.awsPolicy, /will automatically enroll them in RDS Extended Support/u);
  policy(URLS.awsPolicy, /schedules a required major version upgrade/u);
  policy(URLS.awsPolicy, /minor version that you run reaches the end of its support/u);
  policy(URLS.awsPolicy, /attempts to upgrade databases that are still running the engine/u);
  policy(URLS.googlePolicy, /billed for extended support/u);
  policy(URLS.googlePolicy, /upgrades all deprecated major version instances to the default major version/u);
  policy(URLS.azureExtended, /automatically applied to eligible servers/u);
  const googleBilling = exactScheduleDay(
    policy(URLS.googleVersions, /Starting on (\w+ \d+, \d{4}), all instances .*? will be charged/u)[1],
  )!;
  const grace = policy(
    URLS.azureExtended,
    /grace period is provided for PostgreSQL versions ([\d, and]+)\. Extended support billing starts on (\w+ \d+, \d{4})/u,
  );
  const graceMajors = grace[1]!.match(/\d+/gu)!;

  const calendars = await readCalendars();
  const rows = (purl: string, tables: Calendar["tables"], sources: string[]) =>
    replayManagedCalendar(
      { ...calendars.find((item) => item.purl === purl)!, tables },
      new Map(sources.map((url) => [url, pages.get(url)!])),
    ).rows;
  const tables = (purl: string) => calendars.find((item) => item.purl === purl)!.tables;
  const facts: Fact[] = [];
  const fact = (
    provider: Provider,
    row: ScheduleRow,
    phase: Fact["phase"],
    milestones: (Omit<Milestone, "date"> & { date: string | undefined })[],
    key = `${provider}/${row.version}${phase === "extended" ? "/extended" : ""}`,
  ) => {
    const deadline = row[phase];
    const reason = row.reason ?? (deadline ? undefined : "The provider publishes no date.");
    facts.push({
      key,
      purl: PROVIDERS[provider],
      ...(row.vers && { vers: row.vers }),
      phase,
      ...(deadline && { deadline }),
      milestones: reason ? [] : milestones.flatMap(({ date, ...rest }) => (date ? [{ ...rest, date }] : [])),
      ...(reason && { reason }),
    });
  };

  for (const row of rows(PROVIDERS.aws, tables(PROVIDERS.aws), [URLS.awsCalendar])) {
    const url = URLS.awsPolicy;
    const end = { id: "standard-end", event: "maintenance-end", date: row.standard, url: row.url } as const;
    if (row.vers?.includes("/>=")) {
      // Column 5 of the major table: "RDS start of Extended Support year 1 pricing".
      const billing = exactScheduleDay(row.text.split(" | ")[5]);
      fact("aws", row, "standard", [
        end,
        {
          id: "extended-billing",
          event: "billing",
          date: billing,
          url,
          conditional: "Charged only while an instance enrolled in RDS Extended Support runs this major version.",
        },
        {
          id: "forced-major-upgrade",
          event: "forced-upgrade",
          date: row.standard,
          url,
          conditional: "Scheduled only when RDS Extended Support enrollment is disabled.",
        },
      ]);
      fact("aws", row, "extended", [
        {
          id: "extended-end-upgrade",
          event: "forced-upgrade",
          date: row.extended,
          url,
          conditional: "RDS attempts to upgrade databases that still run the engine after this date.",
        },
      ]);
    } else if (row.standard || row.reason) {
      fact("aws", row, "standard", [
        end,
        {
          id: "forced-minor-upgrade",
          event: "forced-upgrade",
          date: row.standard,
          url,
          conditional: "Applies only while an instance still runs this minor version; the upgrade follows this date.",
        },
      ]);
    }
  }

  const google = tables(PROVIDERS.google).map((table) => ({ ...table, url: URLS.googleVersions }));
  for (const row of rows(PROVIDERS.google, google, [URLS.googleVersions])) {
    const cell = row.text.split(" | ")[3] ?? "";
    const start = exactScheduleDay(cell.replace(/\*$/u, ""));
    // The footnoted rows started extended support before Cloud SQL began charging for it.
    const billing = cell.endsWith("*") ? googleBilling : start;
    fact("google", row, "standard", [
      { id: "standard-end", event: "maintenance-end", date: start, url: row.url },
      {
        id: "extended-billing",
        event: "billing",
        date: billing,
        url: cell.endsWith("*") ? URLS.googleVersions : URLS.googlePolicy,
        conditional: "Charged only while an instance runs this major version in extended support.",
      },
      {
        id: "forced-major-upgrade",
        event: "forced-upgrade",
        date: row.standard,
        url: URLS.googlePolicy,
        conditional: "Applies only to instances still on this major version, during regular maintenance.",
      },
    ]);
  }

  // Versions 15 and later appear only on the version policy page; 14 and earlier also publish extended terms.
  const azure = tables(PROVIDERS.azure);
  const extendedRows = rows(PROVIDERS.azure, [azure[1]!], [URLS.azureExtended]);
  const versionRows = rows(PROVIDERS.azure, [azure[0]!], [URLS.azureVersions]).filter(
    ({ version }) => !extendedRows.some((row) => row.version === version),
  );
  for (const row of extendedRows) {
    const start = exactScheduleDay(row.text.split(" | ")[4]);
    const major = row.version;
    fact("azure", row, "standard", [
      { id: "standard-end", event: "maintenance-end", date: row.standard, url: row.url },
      {
        id: "extended-billing",
        event: "billing",
        date: graceMajors.includes(major) ? exactScheduleDay(grace[2]) : start,
        url: URLS.azureExtended,
        conditional: "Charged only while a running server stays on this version; enrollment is automatic.",
      },
    ]);
    fact("azure", row, "extended", []);
  }
  for (const row of versionRows) fact("azure", row, "standard", []);
  return { accessedAt, facts };
}

const STANDARD = new Set(["end-of-support", "end-of-life", "scheduled-end-of-life", "deprecated"]);

export function rulesFor(rules: readonly RegistryV2Rule[], fact: Fact): RegistryV2Rule[] {
  return rules.filter(
    (rule) =>
      rule.purl === fact.purl &&
      rule.vers === fact.vers &&
      rule.deadline === fact.deadline &&
      (fact.phase === "extended" ? rule.event === "end-of-extended-support" : STANDARD.has(rule.event)),
  );
}

/** Adds or revises milestones. An unchanged date is kept as recorded and nothing is ever removed. */
export function applyFacts(registry: RegistryV2, { facts, accessedAt }: Awaited<ReturnType<typeof collect>>) {
  const planned = new Map<string, Milestone[]>();
  for (const fact of facts) {
    if (!fact.deadline || !fact.milestones.length) continue;
    // Only rules that already passed the evidence gates are amended; the others stay as recorded.
    for (const { id, provenance } of rulesFor(registry.rules, fact))
      if (provenance.reviewer?.startsWith("ebb-gates@")) planned.set(id, fact.milestones);
  }
  const changed: string[] = [];
  const rules = registry.rules.map((rule): RegistryV2Rule => {
    const milestones = planned.get(rule.id);
    if (!milestones) return rule;
    const current = rule.consequences ?? [];
    const next = milestones.map((item): ConsequenceMilestoneDefinition => {
      const prior = current.find(({ id }) => id === item.id);
      if (prior?.date === item.date) return prior;
      const [operation, scope] = OPERATIONS[item.event as keyof typeof OPERATIONS];
      const note = [item.conditional, prior && `Revised ${accessedAt}: previously ${prior.date}.`].filter(Boolean);
      return {
        id: item.id,
        event: item.event,
        operation,
        scope,
        date: item.date,
        datePrecision: "day",
        projection: item.conditional ? "conditional" : item.date > accessedAt ? "projected" : "documented",
        source: {
          title: "Provider PostgreSQL lifecycle documentation",
          url: item.url,
          accessedAt,
          pointer: `/${rule.purl.split("/").slice(1).join("/")}/${rule.vers}/${item.id}`,
        },
        ...(note.length ? { note: note.join(" ") } : {}),
      };
    });
    next.push(...current.filter(({ id }) => !milestones.some((item) => item.id === id)));
    if (isDeepStrictEqual(next, current)) return rule;
    changed.push(rule.id);
    return { ...rule, consequences: next };
  });
  return { registry: { ...registry, rules }, changed };
}

export function coveredKeys(registry: RegistryV2, facts: readonly Fact[]): string[] {
  return facts.filter((fact) => fact.deadline && rulesFor(registry.rules, fact).length).map(({ key }) => key);
}

export function coverageReport(
  selection: DepthSelection,
  { facts }: Awaited<ReturnType<typeof collect>>,
  registry: RegistryV2,
  baseline: DepthBaseline,
  replayIdentical: boolean,
) {
  const eligible = new Set(baseline.eligibleKeys);
  const covered = new Set(coveredKeys(registry, facts).filter((key) => eligible.has(key)));
  const verified = new Map<string, { key: string; event: string; date: string }>();
  for (const fact of facts) {
    if (!eligible.has(fact.key)) continue;
    for (const rule of rulesFor(registry.rules, fact))
      for (const { id, date } of rule.consequences ?? [])
        verified.set(`${fact.key}/${id}`, { key: fact.key, event: id, date: date! });
  }
  const unresolved = baseline.eligibleKeys.flatMap((key) => {
    if (covered.has(key)) return [];
    const fact = facts.find((item) => item.key === key);
    return [{ key, reason: fact?.reason ?? "No rule carries this version and date yet." }];
  });
  for (const { key } of facts)
    if (!eligible.has(key)) unresolved.push({ key, reason: "Published after the baseline was frozen." });
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator: covered.size,
      denominator: baseline.eligibleKeys.length,
      growth: covered.size - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: [...verified.values()],
    unresolved,
    skippedScopes: selection.skippedScopes,
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "recorded provider table cells and policy sentences", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<DepthSelection>(SELECTION_PATH);
  const original = await readFile(REGISTRY_PATH, "utf8");
  const registry = JSON.parse(original) as RegistryV2;
  if (values.record) {
    const day = isoDate(new Date());
    const live = await scanCheckpoint(liveContext(), ".cache/managed-database-depth", day, REQUEST_CAP);
    const recorder = recordingContext({
      now: live.now,
      fetchText: async (url, options) => compact(await live.fetchText(url, options)),
    });
    if (!applyFacts(registry, await collect(recorder.context)).changed.length) {
      console.log("Managed PostgreSQL consequences are unchanged.");
      return;
    }
    const recording = recorder.recording("managed-database-depth");
    await writeRecording(RECORDING_PATH, recording);
    selection.capturedAt = recording.recordedAt;
    selection.inputs = (await readRecording(RECORDING_PATH)).responses.map(({ url, body }) => ({
      url,
      accessedAt: recording.recordedAt,
      sha256: sha256(body!),
      pointer: "tables and policy text",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording));
  const second = await collect(replayContext(recording));
  const applied = applyFacts(registry, first);
  if (applied.changed.length)
    writeRegistry(REGISTRY_PATH, renderPromotion(original, applied.registry, applied.changed));
  const report = coverageReport(
    selection,
    first,
    applied.registry,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) && !applyFacts(applied.registry, second).changed.length,
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
  // The workflow replays the evidence gates for exactly these rules.
  console.log(applied.changed.join(" "));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
