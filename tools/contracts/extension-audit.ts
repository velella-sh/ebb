import { metric } from "../metrics/header.js";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { registryRules } from "../rules/rule-cases.js";

const core: Record<string, string> = {
  "x-release-line-deadlines": "releaseLineDeadlines",
  "x-usage.scope": "usageScope",
  "x-ical.sequence": "calendarSequence",
  "x-ruby.estimated": "estimated",
  "x-estimated": "estimated",
  "x-renamed-from": "renamedFrom",
};
const derived = new Set(["x-npm.package", "x-dart.package", "x-github-actions.action"]);
const fields = new Map<string, { count: number; shapes: Set<string> }>();
function record(key: string, value: unknown) {
  const row = fields.get(key) ?? { count: 0, shapes: new Set<string>() };
  row.count++;
  row.shapes.add(Array.isArray(value) ? "array" : value === null ? "null" : typeof value);
  fields.set(key, row);
}
for (const rule of await registryRules(".")) {
  for (const [key, value] of Object.entries(rule)) {
    if (!key.startsWith("x-")) continue;
    record(key, value);
    if (key === "x-release-line-deadlines" || key === "x-release-line-sources") continue;
    for (const [name, item] of Object.entries(value)) record(key + "." + name, item);
  }
}
for (const key of [
  "x-cle",
  "x-cle.terminal",
  "x-cle.supersession",
  "x-cle.distributionChannel",
  "x-estimated",
  "x-renamed-from",
])
  fields.set(key, fields.get(key) ?? { count: 0, shapes: new Set() });
const modules = ["src", "tools"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && f !== "extension-audit.ts")
    .sort()
    .map((f) => [dir + "/" + f, readFileSync(dir + "/" + f, "utf8")] as const),
);
const rows = [...fields.keys()].sort().map((field) => {
  const { count, shapes } = fields.get(field)!;
  const [key, name] = field.split(".") as [string, string?];
  const month = name === "endOfLifeMonth";
  const target = month ? "endOfLifeMonth" : core[field];
  const readers = modules
    .filter(
      ([file, source]) =>
        (source.includes('"' + key + '"') && (!name || source.includes(name))) ||
        (month && source.includes(".endOfLifeMonth")) ||
        (file === "src/registry.ts" &&
          !target &&
          !key.startsWith("x-release-line") &&
          !["x-cle", "x-ical", "x-usage", "x-pypi", "x-container-tags"].includes(key)),
    )
    .map(([file]) => file);
  return {
    field,
    count,
    shapes: [...shapes].sort(),
    readers,
    derivable: derived.has(field) ? "purl" : null,
    outcome: derived.has(field) ? "derived" : target ? "core field" : "keep as extension",
    target,
  };
});
writeFileSync("metrics/extensions/audit.json", JSON.stringify(metric(rows), null, 2) + "\n");
