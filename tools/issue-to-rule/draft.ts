import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { gateVersion } from "../../src/evidence-gates.js";
import { renderPromotion } from "../importers/promote.js";
import { addRule } from "../contrib/new-rule.js";
import { readPage, evidenceUrl, type ReadEvidence } from "../contrib/new-rule-source.js";
import { registryRules } from "../rules/rule-cases.js";
import { matchingClaimReferences } from "../rule-checks/machine/claim.js";
import { readGateEvidence, saveGateEvidence, type GateEvidence } from "../rule-checks/machine/recording.js";
import { machineGates } from "../rule-checks/machine/run.js";
import { writeMachineTrails } from "../rule-checks/machine/backfill.js";
import { target, changes } from "./correct.js";
import { refreshIndexes } from "./derived.js";
import { FormError, type Form } from "./parse.js";

async function direct(url: string) {
  const response = await readPage(evidenceUrl(url));
  if (response.status !== 200) throw Error();
  return response.text;
}
export async function draft(form: Form, rules: Rule[], today: string, read: ReadEvidence = direct) {
  const old = form.correction ? target(form, rules) : undefined;
  const { ecosystem, purl, event, vers, deadline, url, archiveUrl, archivedAt } = form;
  if (!rules.some((r) => r.ecosystem === ecosystem)) throw new FormError("Choose an existing registry ecosystem.");
  if (!old && rules.some((r) => r.id === form.id)) throw new FormError("Choose an unused Rule ID.");
  const title = purl + " " + event;
  const rule: Rule = {
    ...(old ?? {}),
    id: old?.id ?? form.id,
    ecosystem,
    purl,
    event,
    vers,
    title,
    summary: title + " for " + vers + (deadline ? " on " + deadline : "") + ".",
    severity: old?.severity ?? "low",
    sources: [{ url, title: new URL(url).hostname, accessedAt: today }],
    provenance: {
      ...old?.provenance,
      method: "imported",
      importer: "contrib",
      importerVersion: "1",
      reviewer: gateVersion,
      reviewedAt: today,
      observedAt: old?.provenance.observedAt ?? today,
    },
  };
  if (!old) {
    const reason = form.reason === "sole-publisher" ? "sole-publisher" : "second-source-unavailable";
    rule.singleSource = {
      reason,
      note:
        reason === "sole-publisher"
          ? "The cited publisher maintains the official lifecycle notice."
          : "No second independent official notice could be verified for this submission.",
    };
    if (form.successor === "vendor-names-none") rule.noSuccessor = { reason: "vendor-names-none", source: url };
    else rule.replacements = [{ purl, kind: "upgrade", vers: form.successor, name: purl + " " + form.successor }];
  }
  if (old) {
    if (rule.noSuccessor) rule.noSuccessor = { ...rule.noSuccessor, source: url };
    if (!rule.noSuccessor && !rule.replacements?.length)
      throw new FormError("The existing rule needs structured successor evidence before automatic correction.");

    if (old.event === event) rule.title = old.title;
    if (old.vers === vers && old.event === event) {
      rule.summary = old.deadline && deadline ? old.summary.replaceAll(old.deadline, deadline) : rule.summary;
      if (old.deadline && deadline) rule.title = rule.title.replaceAll(old.deadline, deadline);
    }
    if (old.sources[0]!.url === url) rule.sources[0]!.title = old.sources[0]!.title;
  }
  delete rule.noDeadline;
  if (deadline) rule.deadline = deadline;
  else {
    delete rule.deadline;
    rule.noDeadline = { reason: "vendor-gives-no-date", source: url, checkedAt: today };
  }
  const log = old ? changes(old, rule) : undefined;
  const evidence: GateEvidence = { captures: [], claims: {} };
  async function capture(location: string) {
    const body = await read(location).catch(() => {
      throw new FormError(
        location === url
          ? "Check the public source URL. Use a direct, readable page."
          : "Check the Wayback timestamp. Use a direct snapshot of this URL.",
      );
    });
    evidence.captures.push({ url: location, at: today, body, sha256: createHash("sha256").update(body).digest("hex") });
    evidence.claims[rule.id] = matchingClaimReferences(rule, new Map(evidence.captures.map((c) => [c.url, c])));
  }
  await capture(url);
  const evaluate = await machineGates(".", [rule], today, evidence);
  for (const { entry } of evaluate(rule, !!old)) {
    if (entry.check === "claim-on-source" && entry.result !== "pass")
      throw new FormError(
        "claim-on-source failed. Link an official supported page matching the PURL, range and event.",
      );
    if (entry.check === "date-on-source" && entry.result !== "pass")
      throw new FormError("date-on-source failed. Correct the Deadline to match the source.");
  }
  Object.assign(rule.sources[0]!, { archiveUrl, archivedAt });
  await capture(archiveUrl);
  return { rule, evidence, log };
}

export async function prepare(form: Form, today: string, read: ReadEvidence = direct) {
  const rules = await registryRules(".");
  const { rule, evidence, log } = await draft(form, rules, today, read);
  const registryPath = "registry/" + form.ecosystem + ".json";
  const original = readFileSync(registryPath, "utf8");
  const files = await addRule(".", rule, form.match, form.miss, undefined, form.correction);
  const stored = await readGateEvidence(".");
  stored.captures = stored.captures
    .filter((c) => !evidence.captures.some((f) => f.url === c.url))
    .concat(evidence.captures);
  Object.assign(stored.claims, evidence.claims);
  await saveGateEvidence(".", stored);
  const { failures } = await writeMachineTrails(".", {
    today,
    ids: [rule.id],
    write: true,
    existingIds: new Set(form.correction ? [rule.id] : []),
  });
  const failed = Object.keys(failures[rule.id] ?? {});
  if (failed.length) throw new FormError("Correct the evidence or cases for " + failed.join(", ") + ".");
  writeFileSync(registryPath, renderPromotion(original, JSON.parse(readFileSync(registryPath, "utf8")), [rule.id]));
  if (log) {
    const path = "DATA-CHANGELOG.md";
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace("\n---\n", () => "\n---\n\n## Correction on " + today + "\n\n" + log + "\n"),
    );
    files.push(path);
  }
  files.push(...(await refreshIndexes(rule, form.match, evidence.captures[0]!.body)));
  return { id: rule.id, files: [...files, "tools/rule-checks/evidence.json", "tools/rule-checks/captures"] };
}
