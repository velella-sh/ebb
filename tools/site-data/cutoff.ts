import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { recent } from "../../src/recent.js";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { addDays, addMonths } from "../../src/upcoming.js";

export const budget = 16384;

interface Snapshot {
  model: string;
  cutoff?: string;
  trainingCutoff?: string;
  cutoffSource?: string;
}

export function cutoffDigest(snapshot: Snapshot, dataVersion: string, rules: readonly RegistryV2Rule[]) {
  const { model, cutoffSource } = snapshot;
  const cutoff = snapshot.trainingCutoff ?? snapshot.cutoff;
  if (!cutoff || !cutoffSource) return;
  const cutoffKind = snapshot.trainingCutoff ? "training" : "knowledge";
  const asOf = dataVersion.split(".").slice(0, 3).join("-");
  const month = cutoff.length === 7;
  const start = month ? cutoff + "-01" : cutoff;
  if (!isIsoDate(start) || !isIsoDate(asOf) || !/^[a-z0-9.-]+$/u.test(model) || !cutoffSource.startsWith("https://")) {
    throw new Error("Invalid cutoff metadata for " + model);
  }
  const through = month ? addDays(addMonths(start, 1), -1) : start;
  const within = (Date.parse(asOf) - Date.parse(through)) / 86400000;
  const items = within > 0 ? recent({ rules, asOf, within }).items : [];
  const eligible = items.filter(
    (item) =>
      item.deadline > through &&
      !item.estimated &&
      item.datePrecision !== "month" &&
      item.reviewedAt &&
      item.sources.length,
  );
  const events: { ruleId: string; deadline: string; event: string; purl: string; source: string }[] = [];
  const digest = {
    model,
    cutoff,
    cutoffKind,
    cutoffSource,
    dataVersion,
    asOf,
    total: eligible.length,
    truncated: true,
    events,
  };
  for (const { ruleId, deadline, event, purl, sources } of eligible) {
    events.push({ ruleId, deadline, event, purl, source: sources[0]!.url });
    digest.truncated = events.length < eligible.length;
    if (Buffer.byteLength(json(digest)) > budget || Buffer.byteLength(markdown(digest)) > budget) {
      events.pop();
      break;
    }
  }
  digest.truncated = events.length < eligible.length;
  if (Buffer.byteLength(json(digest)) > budget || Buffer.byteLength(markdown(digest)) > budget)
    throw new Error("Cutoff metadata exceeds byte budget");
  return digest;
}

export type Digest = NonNullable<ReturnType<typeof cutoffDigest>>;
export function json(digest: Digest) {
  return JSON.stringify(digest) + "\n";
}

export function markdown(digest: Digest): string {
  const { model, cutoff, cutoffKind, cutoffSource, dataVersion, asOf, total, events } = digest;
  return [
    "# Lifecycle events after the declared " + cutoffKind + " cutoff for " + model,
    "",
    "Cutoff [" + cutoff + "](<" + cutoffSource + ">) · Ebb " + dataVersion + " · As of " + asOf,
    "",
    "Showing " + events.length + " of " + total + " events.",
    "",
    ...events.map(
      (e) => "- " + e.deadline + " · " + e.event + " · `" + e.purl + "` · [" + e.ruleId + "](<" + e.source + ">)",
    ),
    "",
  ].join("\n");
}

export async function writeCutoffs(
  root: string,
  out: string,
  version: string,
  rules: readonly RegistryV2Rule[],
  modulePath?: string,
) {
  const snapshots: Snapshot[] = JSON.parse(await readFile(join(root, "evals/cutoff/models.json"), "utf8"));
  await mkdir(out, { recursive: true });
  const rows = [];
  for (const snapshot of snapshots) {
    const digest = cutoffDigest(snapshot, version, rules);
    if (!digest) continue;
    const base = join(out, digest.model);
    await writeFile(base + ".json", json(digest));
    await writeFile(base + ".md", markdown(digest));
    rows.push("  " + JSON.stringify(digest.model) + ": " + JSON.stringify(json(digest)) + ",");
  }
  if (modulePath)
    await writeFile(
      modulePath,
      [
        "// Generated from the verified site release by tools/site-data/cutoff.ts.",
        "export const cutoffData: Record<string, string> = {",
        ...rows,
        "};",
        "",
      ].join("\n"),
    );
}
