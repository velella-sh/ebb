import { readFile } from "node:fs/promises";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { hasArchiveReference, matchesCaptureSource, replayTimestamp } from "../sources/archive-reference.js";
import { draftEndedImageLines, endedImageLines, type ImageMapping, type ImageTagSnapshot } from "./container-tags.js";
import type { ImporterOutput } from "./types.js";

export interface HistoricalTagLine {
  line: string;
  committedAt: string;
  snapshot: ImageTagSnapshot;
  vendorArchive: { url: string; archiveUrl: string; archivedAt: string };
}

export async function readContainerTagHistory(): Promise<HistoricalTagLine[]> {
  const path = new URL("../../../tools/importers/selection/official-image-tag-history.json", import.meta.url);
  return JSON.parse(await readFile(path, "utf8")) as HistoricalTagLine[];
}

/** Rehearse versioned aliases from immutable definitions without folding them into the current inventory. */
export function historicalTagEvidence(
  history: readonly HistoricalTagLine[],
  mappings: Record<string, ImageMapping>,
  rules: readonly RegistryV2Rule[],
) {
  const drafts: ImporterOutput = { rules: [], notes: [] };
  const observations = history.map(({ line, committedAt, snapshot, vendorArchive }) => {
    const [file] = snapshot.files;
    const timestamp = replayTimestamp(vendorArchive.archiveUrl);
    const original = vendorArchive.archiveUrl.split(`/web/${timestamp}/`)[1];
    if (
      !file ||
      snapshot.files.length !== 1 ||
      !/^\d+(?:\.\d+)?$/u.test(line) ||
      !/^[a-f0-9]{40}$/u.test(snapshot.commit) ||
      !/^[a-f0-9]{40}$/u.test(file.blob) ||
      !isIsoDate(committedAt) ||
      !file.tags.length ||
      file.tags.some(({ tag }) => tag !== line && !tag.startsWith(`${line}.`) && !tag.startsWith(`${line}-`)) ||
      !hasArchiveReference(vendorArchive.archiveUrl, vendorArchive.archivedAt) ||
      !original ||
      !matchesCaptureSource(new URL(vendorArchive.url), new URL(original))
    ) {
      throw new Error(`Invalid historical official image evidence for ${file?.name ?? "unknown"}:${line}.`);
    }
    const [entry, ...extra] = endedImageLines(snapshot, mappings, rules);
    if (!entry || extra.length || entry.line !== line || entry.source.url !== vendorArchive.url) {
      throw new Error(`The archived claim needs review for ${file.name}:${line}.`);
    }
    const proposed = draftEndedImageLines(snapshot, [entry], rules);
    for (const rule of proposed.rules) {
      rule.sources[0] = {
        ...rule.sources[0]!,
        archiveUrl: vendorArchive.archiveUrl,
        archivedAt: vendorArchive.archivedAt,
      };
      rule.sources[1] = {
        ...rule.sources[1]!,
        archiveUrl: `https://raw.githubusercontent.com/docker-library/official-images/${snapshot.commit}/library/${file.name}`,
        archivedAt: committedAt,
      };
      drafts.rules.push(rule);
    }
    const notes = proposed.rules.length ? proposed.notes : proposed.notes.slice(0, -1);
    drafts.notes.push(...notes);
    return {
      image: file.name,
      line,
      commit: snapshot.commit,
      declaredTags: file.tags.length,
      event: entry.claim.event,
      deadline: entry.claim.deadline,
      draft: proposed.rules[0]?.id ?? null,
      notes,
    };
  });
  return { drafts, observations };
}
