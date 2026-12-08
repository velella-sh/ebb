import { execFileSync } from "node:child_process";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { validateRegistryV2, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { canonicalRule } from "../importers/canonical.js";
import { diffDrafts, loadAcknowledged } from "../importers/diff.js";
import type { DraftRegistry } from "../importers/types.js";
import { writeMachineTrails } from "../rule-checks/machine/backfill.js";
import { detectAnomalies, quarantine, sourceHash, type QuarantineEvent } from "./anomaly.js";
import { budget, changeKinds, policy } from "./budget.js";
import { checkAccuracy } from "./accuracy.js";
import { checkCanary } from "./canary.js";
import { git } from "./git.js";
import { nextSwitch, type ImporterSwitch } from "./switches.js";

export interface SafetyState {
  version: number;
  lastRun: number;
  pending?: { hash: string; confirmed: boolean };
  events: { at: string; run: string; event: QuarantineEvent; hash?: string; reasons: string[] }[];
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export function planImporter(
  registry: RegistryV2,
  drafts: DraftRegistry | undefined,
  state: SafetyState,
  acknowledged = {},
  source?: string,
) {
  const diff = drafts ? diffDrafts(drafts, registry, acknowledged) : undefined;
  const limited = diff ? budget(diff, registry.rules.length) : undefined;
  const reasons = detectAnomalies(drafts, diff, registry.rules);
  const hash = drafts?.rules.length ? sourceHash(drafts, source) : undefined;
  const carried = !!limited && Object.values(limited.carried).some(Boolean);
  return { diff, limited, reasons, hash, decision: quarantine(state.pending, hash, reasons, carried) };
}

export function applyBatch(registry: RegistryV2, drafts: DraftRegistry, plan: ReturnType<typeof planImporter>) {
  const existing = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const proposed = new Map(drafts.rules.map((rule) => [rule.id, rule]));
  const batch = plan.limited?.batch;
  if (!batch || !plan.diff || !plan.decision.allow) return { registry, ids: [], removed: [] };
  const duplicateIds = new Set(plan.diff.duplicates.map(({ draft }) => draft));
  const ids: string[] = [];
  for (const { id } of [...batch.added, ...batch.changed]) {
    const current = existing.get(id);
    const draft = proposed.get(id)!;
    if (duplicateIds.has(id) || (current && current.provenance.importer !== drafts.importer)) continue;
    const updated = canonicalRule({
      ...current,
      ...draft,
      provenance: {
        ...current?.provenance,
        ...draft.provenance,
        observedAt: current?.provenance.observedAt ?? draft.provenance.observedAt,
        reviewers: current?.provenance.reviewers ?? draft.provenance.reviewers,
      },
    }) as unknown as RegistryV2Rule;
    existing.set(id, updated);
    ids.push(id);
  }
  // An absent draft is not proof that the lifecycle fact ceased to be true. Carry
  // removal candidates in the budgeted draft PR for explicit evidence review.
  return {
    registry: { ...registry, rules: [...existing.values()].sort((a, b) => a.id.localeCompare(b.id)) },
    ids,
    removed: batch.removed.map(({ id }) => id),
  };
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
  const previous = switches[importer];
  const rollback = rollbackFor(importer);
  const switchedByRevert = rollback !== undefined && rollback !== previous?.rollback;
  const offAtStart = previous?.status === "off" || switchedByRevert;
  const status = (await readFile(join(dir, "generation-status"), "utf8")).trim();
  if (status === "skipped" || status === "cancelled") return;
  const drafts =
    status === "success" ? (JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as DraftRegistry) : undefined;
  if (drafts && (!slug.test(drafts.ecosystem) || drafts.importer !== importer))
    throw new Error("Unexpected draft artifact.");
  let clean = !!drafts?.rules.length;
  let admitted = false;
  let proposal = false;
  let details = "No valid source data";
  let events: SafetyState["events"] = [];
  const quarantinePending = state.pending;
  delete state.pending;
  if (drafts) {
    const path = `registry/${drafts.ecosystem}.json`;
    const original = await readFile(path, "utf8");
    const registry = validateRegistryV2(JSON.parse(original));
    const source = await readFile(join(dir, "source-hash"), "utf8").then(
      (value) => value.trim(),
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      },
    );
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
    const counts = plan.limited?.carried ?? {};
    details = `Carried ${JSON.stringify(counts)}; ${plan.reasons.join(", ") || "no spike"}`;
    const batch = plan.limited?.batch;
    if (batch && plan.decision.allow) {
      // Preserve the full source observation in the next run. The review artifact only includes
      // additions and amendments in this batch, while removal IDs are reported separately.
      const ids = new Set([...batch.added, ...batch.changed].map(({ id }) => id));
      proposal = changeKinds.some((kind) => batch[kind].length > 0) && !offAtStart;
      if (proposal) {
        const batchDrafts = {
          ...drafts,
          rules: drafts.rules.filter(({ id }) => ids.has(id)),
          observedPurls: [],
          notes: [...drafts.notes, details, ...batch.removed.map(({ id }) => `Removal candidate: ${id}`)],
        };
        await writeFile(join(dir, "drafts.json"), `${JSON.stringify(batchDrafts, null, 2)}\n`);
      }
      const candidate = applyBatch(registry, drafts, plan);
      if (candidate.ids.length) {
        try {
          await writeFile(path, `${JSON.stringify(candidate.registry, null, 2)}\n`);
          const { failures } = await writeMachineTrails(process.cwd(), {
            today: day,
            ids: candidate.ids,
            write: true,
            existingIds: new Set(registry.rules.map(({ id }) => id)),
          });
          clean = Object.keys(failures).length === 0;
          if (!clean) details += `\nEvidence gaps: ${JSON.stringify(failures)}`;
          if (clean && !switchedByRevert) {
            execFileSync(process.execPath, ["dist/tools/site-data/pack-routes.js"], { stdio: "inherit" });
            const accuracy = await checkAccuracy("HEAD", process.env.GITHUB_STEP_SUMMARY);
            const canary = await checkCanary("HEAD", day, process.env.GITHUB_STEP_SUMMARY);
            clean = accuracy.passed && canary;
          }
          if (clean && !offAtStart) {
            await writeFile(join(dir, "candidate.json"), await readFile(path));
            await writeFile(join(dir, "ecosystem"), drafts.ecosystem);
            await writeFile(join(dir, "rule-count"), String(candidate.ids.length));
            admitted = true;
          }
        } finally {
          await writeFile(path, original);
          execFileSync(process.execPath, ["dist/tools/site-data/pack-routes.js"], { stdio: "inherit" });
        }
      } else if (batch.added.length || batch.changed.length || batch.removed.length) {
        clean = false;
      }
    } else clean = false;
  } else {
    events = quarantine(quarantinePending, undefined, ["source failure"], false).events.map((event) => ({
      at,
      run,
      event,
      reasons: ["source failure"],
    }));
  }
  const next = nextSwitch(previous, day, clean, rollback);
  switches[importer] = next;
  state.events.push(...events);
  state.lastRun = Number(run);
  await writeFile(stateFile, `${JSON.stringify(state, null, 2)}\n`);
  await writeFile(switchFile, `${JSON.stringify(switches, null, 2)}\n`);
  await writeFile(
    join(dir, "decision"),
    admitted ? "candidate" : proposal ? "review" : clean && !offAtStart ? "clean" : "hold",
  );
  const summary = `### ${importer} safety policy v${policy.version}\n\n${next.status} (${next.reason}), ${events.map(({ event }) => event).join(", ") || "no quarantine"}.\n\n${details}\n`;
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [importer, dir, run, attempt] = process.argv.slice(2);
  if (!importer || !dir || !run || !attempt)
    throw new Error("Usage: importer <importer> <output dir> <run id> <attempt>");
  await makePlan(importer, dir, run, attempt);
}
