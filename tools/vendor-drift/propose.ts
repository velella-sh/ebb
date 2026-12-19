import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RegistryV2 } from "../../src/registry.js";
import { renderPromotion } from "../importers/promote.js";
import { archiveSource } from "../sources/archive-sources.js";
import { findArchivedSnapshot } from "../source-heal/archive.js";
import type { Drift } from "./compare.js";

export interface Capture {
  url: string;
  day: string;
}

export function documentKey(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 20);
}

export function prBody(source: string, changes: readonly Drift[], capture: Capture): string {
  return [
    "Vendor evidence changed. The required registry checks verify the affected versions, claims, calendar sequence and review metadata.",
    "",
    `Source <${source}>`,
    `Verified archive <${capture.url}> (${capture.day})`,
    "",
    "| Rule | Release line | Recorded | Observed | Evidence |",
    "| --- | --- | --- | --- | --- |",
    ...changes.map(
      ({ target, previous, observed, evidence }) =>
        `| ${target.ruleId} | ${target.releaseLine ?? "—"} | ${previous ?? "—"} | ${observed} | ${evidence.replaceAll("|", "&#124;")} |`,
    ),
    "",
    `<!-- ebb-vendor-drift:${documentKey(source)} -->`,
    "",
  ].join("\n");
}

export async function freshCapture(
  source: string,
  today: string,
): Promise<{ capture: Capture; content: string } | null> {
  const url = new URL(source);
  url.hash = "";
  // Availability and replay must confirm a real timestamp. Older snapshots are not evidence of this observation.
  const fetchBounded: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) });
  let result = await findArchivedSnapshot(url.href, { fetchFn: fetchBounded });
  if (result.archivedAt !== today) {
    await archiveSource(url.href, fetchBounded).catch(() => undefined);
    result = await findArchivedSnapshot(url.href, { fetchFn: fetchBounded });
  }
  if (result.archivedAt !== today || !result.archiveUrl) return null;
  const captureUrl = new URL(result.archiveUrl);
  const match = /^\/web\/(\d{14})\//.exec(captureUrl.pathname);
  if (captureUrl.hostname !== "web.archive.org" || !match || match[1]!.endsWith("000000")) return null;
  const snapshotSource = new URL(captureUrl.href.slice(captureUrl.href.indexOf(match[0]) + match[0].length));
  if (snapshotSource.href !== url.href) return null;
  const playback = new URL(captureUrl.href);
  playback.protocol = "https:";
  playback.pathname = playback.pathname.replace(`/web/${match[1]}/`, `/web/${match[1]}id_/`);
  const response = await fetchBounded(playback);
  if (!response.ok || response.url !== playback.href) return null;
  captureUrl.protocol = "https:";
  return { capture: { url: captureUrl.href, day: today }, content: await response.text() };
}

export async function updateDraftFiles(
  directory: string,
  source: string,
  changes: readonly Drift[],
  capture: Capture,
  registries: ReadonlyMap<string, string>,
): Promise<string[]> {
  const files = [...new Set(changes.map(({ target }) => registries.get(target.ruleId)!))];
  for (const file of files) {
    const path = join(directory, "registry", `${file}.json`);
    const original = await readFile(path, "utf8");
    const registry = JSON.parse(original) as RegistryV2;
    for (const { target, observed } of changes.filter(({ target }) => registries.get(target.ruleId) === file)) {
      const rule = registry.rules.find(({ id }) => id === target.ruleId)!;
      if (target.releaseLine) {
        const lines = (rule.releaseLineDeadlines ??= { ...rule["x-release-line-deadlines"] } as Record<string, string>);
        lines[target.releaseLine] = observed;
        rule["x-release-line-deadlines"] = { ...lines };
      } else rule.deadline = observed;
      const evidence = rule.sources.find(({ url }) => url === source)!;
      evidence.archiveUrl = capture.url;
      evidence.archivedAt = capture.day;
      evidence.accessedAt = capture.day;
    }
    for (const rule of registry.rules) {
      if (changes.some(({ target }) => target.ruleId === rule.id)) {
        const revision = (rule["x-ical"] ??= {});
        const sequence = typeof revision.sequence === "number" ? revision.sequence : 0;
        rule.calendarSequence = (rule.calendarSequence ?? sequence) + 1;
        revision.sequence = rule.calendarSequence;
      }
    }
    await writeFile(
      path,
      renderPromotion(
        original,
        registry,
        changes.map(({ target }) => target.ruleId),
      ),
    );
  }
  return files.map((name) => `registry/${name}.json`);
}
