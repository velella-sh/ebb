import { precisionGate } from "../safety/precision-gate.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { Report } from "./report.js";
import type { ImporterSwitch } from "../safety/switches.js";

export function route(rule: RegistryV2Rule, date: string, passed = true) {
  // Failed replays retain historical statements. The new failed check still derives tentative.
  if (!passed) return;
  rule.confidence = "tentative";
  rule.confidenceNote = "Independent precision audit disagreed. Queued for reverification.";
  rule.provenance.checks = [
    ...(rule.provenance.checks ?? []).filter((c) => c.tool !== "ebb-precision@1"),
    { tool: "ebb-precision@1", check: "claim-on-source", result: "fail", at: date },
  ];
}

export function precisionSwitch(
  reports: Report[],
  owner: string,
  previous?: ImporterSwitch,
): ImporterSwitch | undefined {
  const last = reports.at(-1),
    prior = reports.at(-2);
  if (last && precisionGate(reports, owner)?.paused) {
    if (previous?.status === "off" && previous.precisionDay === last.date && !previous.cleanRuns) return previous;
    return {
      ...previous,
      status: "off",
      reason: "below precision floor",
      day: last.date,
      precisionDay: last.date,
      failures: 0,
      cleanRuns: 0,
    };
  }
  if (!last || !prior || owner === "manual" || previous?.precisionDay === last.date) return previous;
  const week = (r: Report) => Math.floor((Date.parse(r.date) - 4 * 86400000) / 604800000);
  if (
    week(last) !== week(prior) + 1 ||
    ![last, prior].every((r) => r.groups.find((g) => g.importer === owner)?.disagreements.length)
  )
    return previous;
  return {
    ...previous,
    status: "off",
    reason: "two consecutive weekly precision disagreements",
    day: last.date,
    precisionDay: last.date,
    failures: 0,
    cleanRuns: 0,
  };
}
