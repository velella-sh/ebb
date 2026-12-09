// Preloaded into child processes (`node --import`) so importer CLIs run against an in-memory npm universe.
// It replaces the global fetch and removes rate-limit sleeps. Nothing here touches the network.
import { createRequire, syncBuiltinESMExports } from "node:module";

const timers = createRequire(import.meta.url)("node:timers/promises") as { setTimeout: () => Promise<void> };
timers.setTimeout = async () => undefined;
syncBuiltinESMExports();

const count = Number(process.env.FAKE_NPM_PACKAGES ?? 10_100);
const names = Array.from({ length: count }, (_, index) => `pkg-${String(index).padStart(5, "0")}`);
const week = { start: "2026-11-28", end: "2026-12-04" };
const sha = "a".repeat(40);
const missing = new Set(["pkg-00007", "pkg-00009"]);
const extras = ["@scope/scoped", "dep-extra"];

function weekly(name: string): number {
  if (name === "dep-extra") return 9_000_000;
  if (name === "@scope/scoped") return 8_000_000;
  return Math.max(1, 1_100_000 - Number(name.slice(4)) * 100);
}

const index = (name: string): number => (/^pkg-\d+$/u.test(name) ? Number(name.slice(4)) : -1);

function manifest(name: string): Record<string, unknown> {
  const position = index(name);
  const flagged = position >= 0 && position % 250 === 3;
  return {
    name,
    version: "2.0.0",
    ...(flagged ? { deprecated: position % 500 === 3 ? "Use pkg-00002 instead" : "no longer maintained" } : {}),
    ...(position === 1 ? { dependencies: { "dep-extra": "^1.0.0", "Not A Name": "1" } } : {}),
  };
}

function packument(name: string): Record<string, unknown> {
  const position = index(name);
  const latest = manifest(name);
  const old = position >= 0 && position % 250 === 5 ? { deprecated: "this major is obsolete" } : {};
  return {
    name,
    "dist-tags": { latest: "2.0.0" },
    versions: {
      "1.0.0": old,
      "1.0.1": old,
      "2.0.0": latest.deprecated === undefined ? {} : { deprecated: latest.deprecated },
    },
  };
}

const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status });
const known = (name: string): boolean => !missing.has(name) && (extras.includes(name) || index(name) >= 0);

function seedBody(file: string): string {
  const half = Math.floor(count / 2);
  if (file.endsWith(".csv")) {
    return `name,description\n${names
      .slice(0, half)
      .map((name) => `${name},demo`)
      .join("\n")}\n`;
  }
  return JSON.stringify([
    ...names.slice(half).map((name) => ({ ecosystem: "npm", name })),
    { ecosystem: "npm", name: "@scope/scoped" },
    { ecosystem: "pypi", name: "ignored" },
    { ecosystem: "npm", name: "Bad Name" },
  ]);
}

function downloads(path: string): Response {
  const row = (name: string) => ({ downloads: weekly(name), start: week.start, end: week.end, package: name });
  const list = decodeURIComponent(path.split("/").slice(4).join("/")).split(",");
  if (list.length === 1) return known(list[0]!) ? json(row(list[0]!)) : json({}, 404);
  return json(Object.fromEntries(list.map((name) => [name, known(name) ? row(name) : null])));
}

globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const path = url.pathname;
  if (url.hostname === "api.npmjs.org") {
    return path.endsWith("/last-week") ? json(row()) : downloads(path);
  }
  if (url.hostname === "replicate.npmjs.com") return json({ update_seq: 10 });
  if (url.hostname === "api.github.com") return json([{ sha }]);
  if (url.hostname === "raw.githubusercontent.com") return new Response(seedBody(path));
  if (url.hostname === "registry.npmjs.org") {
    const latest = path.endsWith("/latest");
    const name = decodeURIComponent(latest ? path.slice(1, -"/latest".length) : path.slice(1));
    if (!known(name)) return json({ error: "Not found" }, 404);
    return json(latest ? manifest(name) : packument(name));
  }
  return json({}, 404);
}) as typeof fetch;

function row() {
  return { downloads: 1, start: week.start, end: week.end, package: "all" };
}
