import { metric } from "../metrics/header.js";
import { execFileSync } from "node:child_process";
import { access, appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { validateRegistryV2, type RegistryV2 } from "../../src/registry.js";
import { alignAdoptedDrafts, readOwnership } from "../importers/adopt.js";
import { retainedRule } from "../importers/overlap-policy.js";
import { vendorFeeds } from "../rule-checks/machine/vendor-feed.js";
import { diffDrafts, loadAcknowledged, type DraftDiff } from "../importers/diff.js";
import type { DraftRegistry } from "../importers/types.js";
import { promoteDrafts, renderPromotion } from "../importers/promote.js";
import {
  detectAnomalies,
  quarantine,
  sourceHash,
  type QuarantineEvent,
  changeSignatures,
  type Pending,
  hasContent,
} from "./anomaly.js";
import { readCases, registryRules } from "../rules/rule-cases.js";
import { prepareRegistryEvidence } from "./registry-evidence.js";
import { prepareNpmEvidence } from "./npm-evidence.js";
import { budget, fitPackageBudget, cleanBatch, policy } from "./budget.js";
import { checkAccuracy } from "./accuracy.js";
import { caseBreakers, checkCanary } from "./canary.js";
import { git } from "./git.js";
import { packRelease } from "../build/pack-minify.js";
import { packagedRegistries, readSizeBudget, registryPackageBudgets } from "../bench/size-budget.js";
import { packageBudgetErrors } from "../bench/size.js";
import { npmBundleBudgetErrors, workerBundleBudgetErrors } from "../bench/bundle-size.js";
import { history } from "../precision/report.js";
import { gateConfidence } from "../../src/confidence.js";
import { precisionSwitch } from "../precision/route.js";
import { holdAdditions } from "./precision-gate.js";
import { nextSwitch, type ImporterSwitch } from "./switches.js";

export interface SafetyState {
  version: number;
  lastRun: number;
  pending?: Pending;
  resumeAfterFailures?: { added?: string; changed?: string };
  events: { at: string; run: string; event: QuarantineEvent; hash?: string; reasons: string[] }[];
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

function onlyChanges(diff: DraftDiff, only: Set<string>): DraftDiff {
  const keep = <T extends { id: string }>(items: T[]) => items.filter(({ id }) => only.has(id));
  return {
    ...diff,
    added: keep(diff.added),
    changed: keep(diff.changed),
    removed: keep(diff.removed),
    ...(diff.supportContext && {
      supportContext: {
        ...diff.supportContext,
        added: keep(diff.supportContext.added),
        changed: keep(diff.supportContext.changed),
      },
    }),
  };
}

/** Promotion never applies these: the gates set confidence, and a draft cannot know the sources a reviewer added. */
function restates(change: DraftDiff["changed"][number], current: RegistryV2["rules"][number]) {
  const judged = gateConfidence(current) !== undefined;
  return (
    !change.dates.length &&
    change.fields.every(({ field }) => judged && (field === "confidence" || field === "confidenceNote")) &&
    !change.sources?.added.length &&
    !change.sources?.retitled.length
  );
}

export function planImporter(
  registry: RegistryV2,
  drafts: DraftRegistry | undefined,
  state: SafetyState,
  acknowledged = {},
  source?: string,
) {
  const diff = drafts ? diffDrafts(drafts, registry, acknowledged) : undefined;
  // The registry keeps these statements on purpose: they take no budget and are not failed drafts.
  const retained = new Set(drafts?.rules.filter((rule) => retainedRule(rule, registry.rules)).map(({ id }) => id));
  if (diff) {
    diff.added = diff.added.filter(({ id }) => !retained.has(id));
    // Docker drops the tags of an ended line, so a rule that is no longer drafted is not withdrawn.
    if (diff.importer === "container-tags") diff.removed = [];
    const current = new Map(registry.rules.map((rule) => [rule.id, rule]));
    diff.changed = diff.changed.filter(
      (change) => !retained.has(change.id) && !restates(change, current.get(change.id)!),
    );
  }
  const limit = (selected: NonNullable<typeof diff>) =>
    budget(selected, registry.rules.length, state.resumeAfterFailures);
  let limited = diff ? limit(diff) : undefined;
  const reasons = detectAnomalies(drafts, diff, registry.rules);
  const hash =
    drafts && (hasContent(drafts) || (drafts.sourceRows && !diff?.removed.length))
      ? sourceHash(drafts, source)
      : undefined;
  const carried = !!limited && Object.values(limited.carried).some(Boolean);
  const decision = quarantine(state.pending, hash, reasons, carried, diff ? changeSignatures(drafts!, diff) : {});
  if (diff && decision.only) limited = limit(onlyChanges(diff, decision.only));
  return { diff, limited, reasons, hash, decision };
}

function rollbackFor(importer: string) {
  const lines = git([
    "log",
    "--first-parent",
    "--format=%H%x09%(trailers:key=Ebb-Data-Rollback,valueonly,separator=%x2C)%x09%(trailers:key=Ebb-Importer,valueonly,separator=%x2C)",
    "HEAD",
  ]);
  for (const line of lines.split("\n")) {
    const [sha, target, owner] = line.split("\t");
    if (target && owner === importer) return sha;
  }
}

async function makePlan(importer: string, dir: string, run: string, attempt: string) {
  if (!slug.test(importer) || !/^\d+$/u.test(run) || !/^\d+$/u.test(attempt))
    throw new Error("Invalid importer run identity.");
  const at = new Date().toISOString();
  const day = at.slice(0, 10);
  const stateFile = join(dir, "quarantine.json");
  const switchFile = join(dir, "switches.json");
  const state = JSON.parse(await readFile(stateFile, "utf8")) as SafetyState;
  const switches = JSON.parse(await readFile(switchFile, "utf8")) as Record<string, ImporterSwitch>;
  if (state.version !== policy.version || Number(run) <= state.lastRun) return;
  const audits = await history();
  const previous = precisionSwitch(audits, importer, switches[importer]);
  const rollback = rollbackFor(importer);
  const switchedByRevert = rollback !== undefined && rollback !== previous?.rollback;
  const offAtStart = previous?.status === "off" || switchedByRevert;
  const status = (await readFile(join(dir, "generation-status"), "utf8")).trim();
  if (status === "skipped" || status === "cancelled") return;
  const observedDrafts =
    status === "success" ? (JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as DraftRegistry) : undefined;
  if (observedDrafts && (!slug.test(observedDrafts.ecosystem) || observedDrafts.importer !== importer))
    throw new Error("Unexpected draft artifact.");
  let clean: boolean | undefined = !!observedDrafts?.rules.length || !!observedDrafts?.supportContext?.claims.length;
  let admitted = false;

  let details = "No valid source data";
  let events: SafetyState["events"] = [];
  const quarantinePending = state.pending;
  delete state.pending;
  if (observedDrafts) {
    const path = `registry/${observedDrafts.ecosystem}.json`;
    const original = await readFile(path, "utf8");
    const registry = validateRegistryV2(JSON.parse(original));
    const drafts = alignAdoptedDrafts(observedDrafts, registry.rules, await readOwnership());
    const vendor = vendorFeeds.has(importer);
    const source = await readFile(join(dir, "source-hash"), "utf8").then(
      (value) => value.trim(),
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      },
    );
    const npm =
      importer === "npm-deprecated" || importer === "npm-deprecated-versions" || importer === "npm-version-depth";
    // New drafts have no checked-in evidence, so without the recorded responses every one fails its gates.
    const expanded =
      !npm &&
      (await access(join(dir, "registry-evidence.json")).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
          return false;
        },
      ));
    const plan = planImporter(
      registry,
      drafts,
      { ...state, ...(quarantinePending && { pending: quarantinePending }) },
      await loadAcknowledged(),
      source,
    );
    if (plan.decision.pending) state.pending = plan.decision.pending;
    events = plan.decision.events.map((event) => ({
      at,
      run,
      event,
      ...(plan.hash && { hash: plan.hash }),
      reasons: plan.reasons,
    }));
    if (plan.limited) holdAdditions(audits, importer, plan.limited);
    const counts = plan.limited?.carried ?? {};
    details = `Carried ${JSON.stringify(counts)}; ${plan.reasons.join(", ") || "no spike"}`;
    const batch = plan.limited?.batch;
    const reportDispositions =
      npm ||
      expanded ||
      importer === "pypi-status" ||
      importer === "pypi-inactive" ||
      importer === "pypi-yanked" ||
      importer === "java-2";
    const dispositions = new Map(
      drafts.rules.map(({ id }) => [
        id,
        { outcome: "covered" } as { outcome: string; reasons?: Record<string, string> },
      ]),
    );
    if (reportDispositions) {
      for (const id of plan.diff?.acknowledged ?? []) dispositions.set(id, { outcome: "acknowledged" });
      for (const { id } of [...(plan.diff?.added ?? []), ...(plan.diff?.changed ?? [])])
        dispositions.set(id, {
          outcome: plan.decision.allow && (plan.decision.only?.has(id) ?? true) ? "carried" : "quarantined",
        });
    }
    if (batch && plan.decision.allow) {
      const claimBatch = plan.limited?.supportContext;
      const ids = [...batch.added, ...batch.changed, ...(claimBatch?.added ?? []), ...(claimBatch?.changed ?? [])].map(
        ({ id }) => id,
      );
      const packRoutes = () =>
        execFileSync(process.execPath, ["dist/tools/site-data/pack-routes.js"], { stdio: "inherit" });
      try {
        const prepared = npm
          ? await prepareNpmEvidence(process.cwd(), dir, drafts, ids, day, registry)
          : expanded
            ? await prepareRegistryEvidence(process.cwd(), dir, drafts, ids, day)
            : undefined;
        const other = prepared
          ? (await registryRules(process.cwd())).filter(({ ecosystem }) => ecosystem !== drafts.ecosystem)
          : undefined;
        const admittedIds = prepared?.drafts.rules.map(({ id }) => id) ?? ids;
        // A vendor run records its new cases first, so only its own canary can judge them.
        const reviewed = vendor
          ? undefined
          : { rules: await registryRules(process.cwd()), cases: [...(await readCases(process.cwd())).values()].flat() };
        const fit = (selected: string[]) =>
          fitPackageBudget(
            selected,
            (selected) =>
              promoteDrafts(
                process.cwd(),
                registry,
                prepared?.drafts ?? drafts,
                selected,
                day,
                other,
                prepared?.validation,
              ),
            async ({ registry: proposed, promoted }) => {
              await writeFile(path, renderPromotion(original, proposed, promoted));
              packRoutes();
              const pack = packRelease();
              const limits = registryPackageBudgets(readSizeBudget(), packagedRegistries(pack.files));
              const errors = [...limits.ruleErrors, ...packageBudgetErrors(pack, limits)];
              if (errors.length) return errors;
              return npm ? npmBundleBudgetErrors() : workerBundleBudgetErrors();
            },
          );
        let { candidate, carried, reasons } = await fit(admittedIds);
        const blocked: Record<string, Record<string, string>> = {};
        if (reviewed) {
          const after = [
            ...reviewed.rules.filter(({ ecosystem }) => ecosystem !== drafts.ecosystem),
            ...candidate.registry.rules,
          ];
          for (const id of caseBreakers(reviewed.rules, after, reviewed.cases, candidate.promoted))
            blocked[id] = { canary: "Changes the verdict of a reviewed case" };
          if (Object.keys(blocked).length)
            ({ candidate, carried, reasons } = await fit(admittedIds.filter((id) => !Object.hasOwn(blocked, id))));
        }
        const withdrawals = plan.diff?.removed.map(({ id }) => id) ?? [];
        const failed = { ...prepared?.failed, ...candidate.failed, ...blocked };
        if (expanded) {
          for (const kind of ["added", "changed"] as const) {
            const last = batch[kind].at(-1)?.id;
            if (last && batch[kind].some(({ id }) => Object.hasOwn(failed, id)))
              (state.resumeAfterFailures ??= {})[kind] = last;
          }
        }
        // Drafts the registry already states show a healthy source even when nothing new passed.
        const stated = drafts.rules.length - (plan.diff?.added.length ?? 0) - (plan.diff?.changed.length ?? 0);
        clean = cleanBatch(Object.keys(failed).length, candidate.promoted.length + Math.max(0, stated));
        const report = { promoted: candidate.promoted, failed, carried: counts, withdrawals };
        for (const [id, reasons] of Object.entries(failed)) dispositions.set(id, { outcome: "failed-gate", reasons });
        details += `\n${JSON.stringify(report)}`;
        if (carried.length) {
          details += `\nCarried ${carried.length} rule(s) for bundle size: ${carried.join(", ")}. ${reasons.join("; ")}`;
        }
        if (candidate.promoted.length) {
          const accuracy = await checkAccuracy("HEAD", process.env.GITHUB_STEP_SUMMARY);
          const checkCandidate = () => checkCanary("HEAD", day, process.env.GITHUB_STEP_SUMMARY);
          const canary =
            vendor && prepared
              ? await prepared.validation.withCases([...other!, ...candidate.registry.rules], checkCandidate)
              : await checkCandidate();
          clean &&= accuracy.passed && canary;
          if (accuracy.passed && canary && !offAtStart) {
            await writeFile(join(dir, "candidate.json"), await readFile(path));
            await writeFile(join(dir, "ecosystem"), drafts.ecosystem);
            await writeFile(join(dir, "rule-count"), String(candidate.promoted.length));
            if (prepared)
              await prepared.save(candidate.registry, [...other!, ...candidate.registry.rules], candidate.promoted);
            for (const id of candidate.promoted) dispositions.set(id, { outcome: "queued-for-merge" });
            admitted = true;
          }
        }
      } finally {
        await writeFile(path, original);
        packRoutes();
      }
    } else {
      clean = plan.hash ? undefined : false;
      details += "\nQuarantined without promotion.";
    }
    if (reportDispositions)
      await writeFile(
        join(dir, npm ? "npm-promotion-report.json" : "promotion-report.json"),
        JSON.stringify(
          {
            importer,
            observedAt: drafts.observedAt,
            ...(!npm && { holds: plan.decision.allow ? [] : plan.reasons }),
            drafts: Object.fromEntries(dispositions),
          },
          null,
          2,
        ) + "\n",
      );
  } else {
    events = quarantine(quarantinePending, undefined, ["source failure"], false).events.map((event) => ({
      at,
      run,
      event,
      reasons: ["source failure"],
    }));
  }
  const next = precisionSwitch(audits, importer, nextSwitch(previous, day, clean, rollback))!;
  switches[importer] = next;
  state.events.push(...events);
  state.lastRun = Number(run);
  await writeFile(stateFile, `${JSON.stringify(metric(state), null, 2)}\n`);
  await writeFile(switchFile, `${JSON.stringify(switches, null, 2)}\n`);
  await writeFile(join(dir, "decision"), admitted ? "candidate" : clean && !offAtStart ? "clean" : "hold");
  const summary = `### ${importer} safety policy v${policy.version}\n\n${next.status} (${next.reason}), ${events.map(({ event }) => event).join(", ") || "no quarantine"}.\n\n${details}\n`;
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [importer, stateDir, run, attempt] = process.argv.slice(2);
  if (!importer || !stateDir || !run || !attempt)
    throw new Error("Usage: importer <importer> <state directory> <run> <attempt>");
  await makePlan(importer, stateDir, run, attempt);
}
