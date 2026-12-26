import { writeRegistry } from "../build/registry-shards.js";
import { ruleLink } from "../release/data-changelog.js";
import { deadlineQueue } from "../rules/deadline-queue.js";
import { history } from "../precision/report.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { staleOn } from "../../src/stale.js";
import { loadRegistries } from "./check-sources.js";
import { evidenceReader, liveUnderArchives, verifyRefresh } from "./refresh-evidence.js";
import { withdrawalAttempt, storeWithdrawal, type Attempt } from "./refresh-retirement.js";
import { type Capture } from "../rule-checks/machine/claim.js";
import { successorEvidenceUrls } from "../rule-checks/machine/successor.js";
import { limitFor } from "../safety/budget.js";
import { timeTransition, transitionEvents } from "./transitions.js";
import { ruleKind } from "../rule-checks/machine/claim.js";
import { type Calendar } from "../importers/managed-calendars.js";
import { managedCalendarEvidence } from "../rule-checks/machine/managed.js";
import { vendorClaim } from "../rule-checks/machine/vendor.js";
import type { Locators } from "../vendor-drift/locator.js";

type State = Record<string, Attempt & { pending?: true }>;
type RunRecord = {
  id: string;
  reviewDue: string;
  action: string;
  result: string;
  gates?: Awaited<ReturnType<typeof verifyRefresh>>["gates"][string];
  backfill: boolean;
  reason?: string;
};
type Entry = { rule: RegistryV2Rule; reviewDue: string };

export function selectReviews<T extends Entry>(
  entries: readonly T[],
  prior: State,
  day: string,
  count: number,
  retryUnpublished = true,
  disagreements = new Map<string, string>(),
) {
  const cutoff = new Date(Date.parse(day) - Math.ceil(entries.length / count) * 86_400_000).toISOString().slice(0, 10);
  const queued = (rule: RegistryV2Rule) =>
    (prior[rule.id]?.day ?? "") < (disagreements.get(rule.id) ?? "") ||
    (rule.provenance.checks?.some(
      (c) => c.tool === "ebb-precision@1" && c.result === "fail" && (!prior[rule.id] || prior[rule.id]!.day < c.at),
    ) ??
      false);
  return entries
    .filter(({ rule }) => {
      const attempt = prior[rule.id];
      if (queued(rule)) return true;
      if (!attempt || attempt.day <= cutoff) return true;
      if (attempt.day >= day) return false;
      return (
        !!attempt.withdrawal || (retryUnpublished && !!attempt.pending && rule.provenance.reviewedAt < attempt.day)
      );
    })
    .sort(
      (a, b) =>
        Number(queued(b.rule)) - Number(queued(a.rule)) ||
        a.reviewDue.localeCompare(b.reviewDue) ||
        a.rule.id.localeCompare(b.rule.id),
    )
    .slice(0, count);
}

async function optionalJson<T>(path: string | undefined, fallback: T): Promise<T> {
  if (!path) return fallback;
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  }
}

async function run() {
  const { values } = parseArgs({
    options: {
      day: { type: "string" },
      prior: { type: "string" },
      out: { type: "string" },
      write: { type: "boolean" },
      transitions: { type: "boolean" },
      rule: { type: "string" },
      "batch-size": { type: "string" },
    },
  });
  const day = values.day ?? new Date().toISOString().slice(0, 10);
  const batchSize = Number(values["batch-size"] ?? 48);
  if (!isIsoDate(day) || !values.out || !Number.isSafeInteger(batchSize) || batchSize < 1)
    throw new Error("Provide a valid --out, UTC --day and positive --batch-size.");

  const prior = await optionalJson<State>(values.prior, {});
  const backfill = await optionalJson<Record<string, unknown>>("metrics/gates/failures.json", {});
  const registries = await loadRegistries("registry");
  const entries = registries.flatMap(({ name, registry }) =>
    registry.rules.map((rule) => ({
      name,
      size: registry.rules.length,
      rule,
      reviewDue: new Date(
        Date.parse(staleOn(rule.provenance.reviewedAt, registry.freshness?.maxReviewAgeDays ?? 365)) - 86_400_000,
      )
        .toISOString()
        .slice(0, 10),
    })),
  );
  const due = entries.filter(({ rule }) => timeTransition(rule, day));
  const requested = values.rule ? entries.find(({ rule }) => rule.id === values.rule) : undefined;
  if (values.rule && (!requested || values.transitions || due.includes(requested))) {
    throw new Error("Provide an existing rule that is eligible for reverification.");
  }
  const disagreements = new Map<string, string>();
  for (const report of await history())
    for (const group of report.groups) for (const id of group.disagreements) disagreements.set(id, report.date);
  const deadlines = new Map(
    deadlineQueue(
      entries.map(({ rule }) => rule),
      day,
    )
      .filter(({ confirmed }) => !confirmed)
      .map(({ id, deadline }) => [id, deadline]),
  );
  // Unconfirmed deadlines are attempted on every run, on top of the age-based batch.
  const urgent = entries.filter((entry) => deadlines.has(entry.rule.id) && !due.includes(entry));
  const selected = values.transitions
    ? due
    : requested
      ? [requested]
      : [
          ...urgent,
          ...selectReviews(
            entries.filter((entry) => !due.includes(entry) && !urgent.includes(entry)),
            prior,
            day,
            batchSize,
            values.write ?? false,
            disagreements,
          ),
        ];
  const observe = evidenceReader(day);
  const locators = await optionalJson<Locators>("tools/vendor-drift/locators.json", {});
  const calendars = await optionalJson<Calendar[]>("tools/importers/managed/calendars.json", []);
  const state = { ...prior };
  const accepted: RegistryV2Rule[] = [];
  const observed = new Map<string, Capture>();
  const records: RunRecord[] = [];
  const removed: { rule: RegistryV2Rule; name: string; previous: Attempt; capture: Capture }[] = [];
  for (const { rule, name, size, reviewDue } of selected) {
    const action = values.transitions ? "transition" : "reverify";
    const live = await Promise.all(rule.sources.map(({ url }) => observe(url)));
    const priorAttempt = prior[rule.id];
    // Packagist rules may cite the package page first; its Composer metadata is the record that can withdraw.
    const record = live.find((capture) => capture?.url.startsWith("https://repo.packagist.org/p2/")) ?? live[0];
    const { attempt, retired } = withdrawalAttempt(rule, record, priorAttempt, day);
    if (!values.transitions) state[rule.id] = attempt;
    const history = Object.hasOwn(backfill, rule.id);
    if (live.some((capture) => !capture)) {
      const unread = rule.sources.filter((_, index) => !live[index]).map(({ url }) => url);
      const reason = `Source moved, removed or unreadable: ${unread.join(", ")}`;
      records.push({ id: rule.id, reviewDue, action, result: "heal", backfill: history, reason });
      continue;
    }
    let candidate = values.transitions ? timeTransition(rule, day)! : structuredClone(rule);
    const captures = new Map<string, Capture>();
    for (const capture of live) if (capture) captures.set(capture.url, capture);
    const supportingUrls = [
      ...rule.sources.flatMap(({ archiveUrl }) => (archiveUrl ? [archiveUrl] : [])),
      ...successorEvidenceUrls(candidate),
    ];
    const archived = await Promise.all(supportingUrls.map(observe));
    for (const capture of archived) if (capture) captures.set(capture.url, capture);
    let result = await verifyRefresh(".", [candidate], day, captures, false);
    if (values.transitions) {
      for (const event of transitionEvents.slice(1)) {
        if (result.passed) break;
        const alternate = { ...candidate, event };
        const replay = await verifyRefresh(".", [alternate], day, captures, false);
        if (replay.passed) {
          candidate = alternate;
          result = replay;
        }
      }
    }
    const gates = result.gates[rule.id]!;
    if (result.passed && ruleKind(candidate, []) === "vendor-page") {
      const current = liveUnderArchives(candidate, captures);
      const liveLocators = { ...locators };
      for (const { url, archiveUrl } of candidate.sources) {
        if (archiveUrl && !liveLocators[archiveUrl] && locators[url]) liveLocators[archiveUrl] = locators[url]!;
      }
      const claim =
        managedCalendarEvidence(calendars, current).claim(candidate) ?? vendorClaim(candidate, liveLocators, current);
      if (!claim.location || ((candidate.deadline || candidate.releaseLineDeadlines) && !claim.date)) {
        records.push({
          id: rule.id,
          reviewDue,
          action,
          result: "held",
          gates,
          backfill: history,
          reason: "The live source did not corroborate the archived claim and date.",
        });
        continue;
      }
    }
    if (
      !values.transitions &&
      retired &&
      priorAttempt &&
      record &&
      gates.some(({ entry }) => entry.check === "claim-on-source" && entry.result === "fail") &&
      removed.length < limitFor("removed", size)
    ) {
      removed.push({ rule, name, previous: priorAttempt, capture: record });
      records.push({ id: rule.id, reviewDue, action: "retire", result: "eligible", gates, backfill: history });
      continue;
    }
    if (!result.passed || attempt.withdrawal) {
      records.push({ id: rule.id, reviewDue, action, result: "held", gates, backfill: history });
      continue;
    }
    if (
      values.transitions &&
      accepted.filter((entry) => entry.ecosystem === rule.ecosystem).length >= limitFor("changed", size)
    ) {
      delete state[rule.id];
      records.push({ id: rule.id, reviewDue, action, result: "budget", gates, backfill: history });
      continue;
    }
    accepted.push({ ...candidate, sources: candidate.sources.map((source) => ({ ...source, accessedAt: day })) });
    // Keep a same-day observation while retrying unpublished changes the following day.
    if (!values.transitions) state[rule.id] = { ...attempt, pending: true };
    for (const [url, capture] of captures) observed.set(url, capture);
    records.push({ id: rule.id, reviewDue, action, result: "eligible", gates, backfill: history });
  }
  if (values.write) {
    const applied = await verifyRefresh(".", accepted, day, observed);
    if (!applied.passed) throw new Error("The combined refresh candidate failed its gate replay.");
    for (const removal of removed) await retireRule(removal);
  }
  const counts = Object.fromEntries(
    ["eligible", "held", "heal", "budget"].map((key) => [key, records.filter(({ result }) => result === key).length]),
  );
  const unconfirmed = records.flatMap(({ id, action, result, gates, reason }) => {
    const deadline = deadlines.get(id);
    if (!deadline || (result === "eligible" && action !== "retire")) return [];
    const failed = gates
      ?.filter(({ entry }) => entry.result !== "pass")
      .map(({ entry, reason }) => `${entry.check}: ${reason ?? entry.result}`);
    const why =
      action === "retire"
        ? "The source withdrew the claim."
        : (reason ?? (failed?.join("; ") || "Awaiting a second observation of a withdrawn claim."));
    return [{ id, deadline, result, reason: why }];
  });
  const report = {
    day,
    unconfirmed,
    overdue: entries.filter(({ reviewDue }) => reviewDue < day).length,
    coverage: {
      total: entries.length,
      attempted: entries.filter(({ rule }) => Object.hasOwn(state, rule.id)).length,
    },
    counts,
    records,
    state,
  };
  await mkdir(dirname(values.out), { recursive: true });
  await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
}

async function retireRule({
  rule,
  name,
  previous,
  capture,
}: {
  rule: RegistryV2Rule;
  name: string;
  previous: Attempt;
  capture: Capture;
}) {
  await storeWithdrawal(".", rule, previous, capture);
  const path = join("registry", `${name}.json`);
  const registry = JSON.parse(await readFile(path, "utf8"));
  registry.rules = (registry.rules as RegistryV2Rule[]).filter(({ id }) => id !== rule.id);
  writeRegistry(path, `${JSON.stringify(registry, null, 2)}\n`);
  const file = join("cases", `${name}.json`);
  const cases = await optionalJson<{ cases: { rules: string[] }[] } | null>(file, null);
  if (cases) {
    for (const entry of cases.cases) entry.rules = entry.rules.filter((id) => id !== rule.id);
    await writeFile(file, `${JSON.stringify(cases, null, 2)}\n`);
  }
  const changelog = await readFile("DATA-CHANGELOG.md", "utf8");
  const message = `- **Removed** ${ruleLink(rule.id)} after the [registry response](${capture.url}) withdrew the claim on ${previous.day} and ${capture.at} (SHA-256 \x60${capture.sha256}\x60).`;
  const heading = "## Automated lifecycle refreshes";
  const updated = changelog.includes(heading)
    ? changelog.replace(heading, `${heading}\n\n${message}`)
    : changelog.replace("\n---\n", `\n---\n\n${heading}\n\n${message}\n`);
  await writeFile("DATA-CHANGELOG.md", updated);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
