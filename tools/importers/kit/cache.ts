import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";

export const responseHash = (body: string | Uint8Array) => createHash("sha256").update(body).digest("hex");

export async function readCache<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export async function writeCache(file: string, value: unknown): Promise<void> {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value));
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export interface CandidateEntry<Fields = unknown> {
  url: string;
  sha256: string;
  modified?: string;
  cursor: number;
  week: number;
  status: number;
  fields?: Fields;
}

/** Keep an unchanged candidate until its deterministic rotation or the maximum age. */
export function candidateIsCurrent(
  entry: CandidateEntry,
  marker: number,
  week: number,
  rotationWeeks: number,
): boolean {
  const rotation = Number.parseInt(responseHash(entry.url).slice(0, 6), 16) % rotationWeeks;
  const rotate = entry.week < week && (week % rotationWeeks === rotation || week - entry.week >= rotationWeeks);
  return entry.cursor >= marker && !rotate;
}
