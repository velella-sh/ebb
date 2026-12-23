#!/usr/bin/env -S node --experimental-strip-types --no-warnings
// Query the Ebb Static JSON API without installing any npm packages.
// Usage: ./check.ts [purl] [base_url]
import { existsSync, readFileSync } from "node:fs";

const DEFAULT_BASE = "https://velella.sh/ebb/api/v1";
const [purl = "pkg:npm/request", base = DEFAULT_BASE] = process.argv.slice(2);
console.log(`Querying Ebb Static API for: ${purl}`);

// Relative API path from the purl (pkg:npm/request -> npm/request.json).
const clean = purl.replace(/^pkg:/u, "");
const slash = clean.indexOf("/");
const path = `${clean.slice(0, slash)}/${clean.slice(slash + 1).replace(/@[^@]*$/u, "")}.json`;
// The local pre-built static API serves offline runs and tests.
const local = new URL(`../../dist/site/api/v1/${path}`, import.meta.url);

let text: string;
if (base === DEFAULT_BASE && existsSync(local)) {
  console.log("Reading from local static API build...");
  text = readFileSync(local, "utf8");
} else {
  console.log(`Fetching: ${base}/${path}`);
  const response = await fetch(`${base}/${path}`).catch(() => undefined);
  if (!response?.ok) {
    console.error(`Component not found or network unavailable for ${base}/${path}`);
    process.exit(1);
  }
  text = await response.text();
}
const { name, type, purl: found, rules } = JSON.parse(text);
const summary = rules.map(({ id, event, replacement, deadline }: Record<string, unknown>) => ({
  id,
  event,
  replacement: replacement ?? null,
  deadline: deadline ?? null,
}));
console.log(JSON.stringify({ component: name, type, purl: found, rules: summary }, null, 2));
