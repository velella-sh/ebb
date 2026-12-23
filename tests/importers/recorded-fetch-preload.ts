// Preloaded into importer CLI children (`node --import`): fetch answers from one recording, never the network.
import { readFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";

const timers = createRequire(import.meta.url)("node:timers/promises") as { setTimeout: () => Promise<void> };
timers.setTimeout = async () => undefined;
syncBuiltinESMExports();

type Row = { url: string; body?: string; accept?: string; requestBody?: string };
const rows: Row[] = process.env.EBB_RECORDING
  ? (JSON.parse(readFileSync(process.env.EBB_RECORDING, "utf8")) as { responses: Row[] }).responses
  : [];

// Scanners also pause one second between hosts with the global timer.
const later = globalThis.setTimeout;
globalThis.setTimeout = ((run: () => void, ms?: number, ...args: unknown[]) =>
  later(run, ms === 1000 ? 0 : ms, ...(args as []))) as typeof setTimeout;

function answer(url: string, body: string, status = 200): Response {
  const response = new Response(body, { status });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const saved = /^https:\/\/web\.archive\.org\/(?:save|web\/2id_)\/(.+)$/u.exec(url)?.[1];
  if (saved) return answer(`https://web.archive.org/web/20260101000000/${saved}`, "");
  const original = /^https:\/\/web\.archive\.org\/web\/\d{14}id_\/(.+)$/u.exec(url)?.[1];
  const accept = new Headers(init?.headers).get("accept");
  const matches = rows.filter((row) => row.url === url || row.url === original);
  const row =
    matches.find(
      (item) => (item.requestBody ?? null) === (init?.body ?? null) && (!item.accept || item.accept === accept),
    ) ?? matches[0];
  return row?.body === undefined ? answer(url, "", 404) : answer(url, row.body);
}) as typeof fetch;
