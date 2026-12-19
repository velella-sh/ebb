import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { loadRegistries } from "../../sources/check-sources.js";
import { readRecording } from "../../importers/recording.js";
import { type Capture, type ClaimReference, matchingClaimReferences, recordsClaim } from "./claim.js";

import { recordsSuccessor } from "./successor.js";

export type GateEvidence = { captures: Capture[]; claims: Record<string, ClaimReference[]> };

type StoredEvidence = Omit<GateEvidence, "captures"> & {
  captures: (Omit<Capture, "body"> & { body?: string })[];
};

async function readStoredEvidence(root: string): Promise<StoredEvidence> {
  try {
    return JSON.parse(await readFile(join(root, "tools/rule-checks/evidence.json"), "utf8")) as StoredEvidence;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { captures: [], claims: {} };
    throw error;
  }
}

async function captureBodies(root: string, stored: StoredEvidence): Promise<Capture[]> {
  const bodies = new Map<string, string>();
  const captures: Capture[] = [];
  for (const capture of stored.captures) {
    let body = capture.body ?? bodies.get(capture.sha256);
    if (body === undefined) {
      if (!/^[a-f0-9]{64}$/u.test(capture.sha256)) throw new Error("Invalid compressed capture digest.");
      const compressed = await readFile(join(root, "tools/rule-checks/captures", `${capture.sha256}.gz`));
      body = gunzipSync(compressed, { maxOutputLength: 16 * 1024 * 1024 }).toString("utf8");
      bodies.set(capture.sha256, body);
    }
    captures.push({ ...capture, body });
  }
  return captures;
}

export async function readGateEvidence(root: string): Promise<GateEvidence> {
  const stored = await readStoredEvidence(root);
  return { ...stored, captures: await captureBodies(root, stored) };
}

export async function importGateRecording(root: string, file: string, ids: readonly string[]) {
  if (!ids.length) throw new Error("Specify the rule IDs whose sources are in the importer recording.");
  const [recording, registries, evidence] = await Promise.all([
    readRecording(file),
    loadRegistries(join(root, "registry")),
    readStoredEvidence(root),
  ]);
  if (recording.synthetic) throw new Error("Synthetic recordings cannot serve as rule evidence.");
  const selected = registries.flatMap(({ registry }) => registry.rules).filter(({ id }) => ids.includes(id));
  if (ids.some((id) => !selected.some((rule) => rule.id === id))) throw new Error("A requested rule ID is missing.");
  const compressed = new Set(evidence.captures.filter(({ body }) => body === undefined).map(({ sha256 }) => sha256));
  const captures = new Map((await captureBodies(root, evidence)).map((entry) => [entry.url, entry]));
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
  evidence.captures = [...captures.values()]
    .sort((a, b) => a.url.localeCompare(b.url))
    .map(({ body, ...capture }) => (compressed.has(capture.sha256) ? capture : { ...capture, body }));
  evidence.claims = Object.fromEntries(Object.entries(evidence.claims).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(join(root, "tools/rule-checks/evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`);
}

/** Content-address large bodies so refresh commits never add vendor HTML to the index. */
export async function saveGateEvidence(root: string, evidence: GateEvidence) {
  const previous = await readStoredEvidence(root);
  const old = new Map(previous.captures.map((entry) => [entry.url, entry]));
  const directory = join(root, "tools/rule-checks/captures");
  await mkdir(directory, { recursive: true });
  const captures: StoredEvidence["captures"] = [];
  for (const { body, ...entry } of evidence.captures.sort((a, b) => a.url.localeCompare(b.url))) {
    const existing = old.get(entry.url);
    if (existing?.sha256 === entry.sha256 && (existing.finalUrl ?? existing.url) === (entry.finalUrl ?? entry.url)) {
      captures.push(existing);
    } else {
      await writeFile(join(directory, `${entry.sha256}.gz`), gzipSync(body));
      captures.push(entry);
    }
  }
  const claims = Object.fromEntries(Object.entries(evidence.claims).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(
    join(root, "tools/rule-checks/evidence.json"),
    `${JSON.stringify({ captures, claims }, null, 2)}
`,
  );
}
