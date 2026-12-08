import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadRegistries } from "../../check-sources.js";
import { readRecording } from "../../importers/recording.js";
import { type Capture, type ClaimReference, matchingClaimReferences, recordsClaim } from "./claim.js";

import { recordsSuccessor } from "./successor.js";

export type GateEvidence = { captures: Capture[]; claims: Record<string, ClaimReference[]> };

export async function readGateEvidence(root: string): Promise<GateEvidence> {
  try {
    return JSON.parse(await readFile(join(root, "tools/rule-checks/evidence.json"), "utf8")) as GateEvidence;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { captures: [], claims: {} };
    throw error;
  }
}

export async function importGateRecording(root: string, file: string, ids: readonly string[]) {
  if (!ids.length) throw new Error("Specify the rule IDs whose sources are in the importer recording.");
  const [recording, registries, evidence] = await Promise.all([
    readRecording(file),
    loadRegistries(join(root, "registry")),
    readGateEvidence(root),
  ]);
  if (recording.synthetic) throw new Error("Synthetic recordings cannot serve as rule evidence.");
  const selected = registries.flatMap(({ registry }) => registry.rules).filter(({ id }) => ids.includes(id));
  if (ids.some((id) => !selected.some((rule) => rule.id === id))) throw new Error("A requested rule ID is missing.");
  const captures = new Map(evidence.captures.map((entry) => [entry.url, entry]));
  for (const { body, url, sha256, requestBody } of recording.responses) {
    if (
      requestBody !== undefined ||
      !body ||
      !sha256 ||
      !selected.some((rule) => recordsClaim(rule, url) || recordsSuccessor(rule, url))
    )
      continue;
    const previous = captures.get(url);
    if (previous?.sha256 !== sha256 && previous && recording.recordedAt < previous.at)
      throw new Error(`The response for ${url} predates the checked-in capture.`);
    captures.set(url, { url, sha256, at: recording.recordedAt, body });
  }
  for (const rule of selected) {
    const references = matchingClaimReferences(rule, captures);
    if (references.length) evidence.claims[rule.id] = references;
    else delete evidence.claims[rule.id];
  }
  evidence.captures = [...captures.values()].sort((a, b) => a.url.localeCompare(b.url));
  evidence.claims = Object.fromEntries(Object.entries(evidence.claims).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(join(root, "tools/rule-checks/evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`);
}
