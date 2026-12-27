import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { purlIdentity } from "../../src/purl.js";
import { supportedVersions } from "../../src/pick-version.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { summarize, type Report } from "../accuracy/compare.js";
import { readSiteRegistries } from "../site-data/release.js";

const file = "docs/_data/numbers.json";
const read = (path: string) => readFileSync(path, "utf8");
const outputs = ["README.md", "llms.txt", "llms-full.txt"];
const pages = () =>
  readdirSync("docs", { recursive: true, encoding: "utf8" })
    .filter((p) => /\.(md|html)$/u.test(p) && !p.startsWith("."))
    .map((p) => join("docs", p));

interface Sample {
  size: number;
  precision: number;
  ids: string[];
}

export function measures(
  rules: RegistryV2Rule[],
  groups: Sample[],
  report: Report,
  packedBytes: number,
  day: string,
  removed: string[] = [],
) {
  const byPurl = new Map<string, RegistryV2Rule[]>();
  for (const rule of rules) {
    const key = purlIdentity(rule.purl);
    const list = byPurl.get(key) ?? [];
    list.push(rule);
    byPurl.set(key, list);
  }
  // An audit is a dated sample; a rule it covered may have been removed since.
  const ids = new Set([...rules.map((r) => r.id), ...removed]);
  const { compared, counts } = summarize(report.rows);
  let confirmed = 0;
  let sampled = 0;
  for (const group of groups) {
    if (
      group.size !== group.ids.length ||
      !group.ids.every((id) => ids.has(id)) ||
      !(group.precision >= 0 && group.precision <= 1)
    )
      throw Error("Invalid release precision sample");
    confirmed += Math.round(group.size * group.precision);
    sampled += group.size;
  }
  if (!sampled || !compared || !Number.isSafeInteger(packedBytes) || packedBytes <= 0)
    throw Error("Missing release measurements");
  return {
    rules: rules.length,
    components: byPurl.size,
    renovate: [...byPurl].filter(([key, entries]) => supportedVersions(key, { rules: entries, asOf: day }).lines.length)
      .length,
    sampled,
    confirmed,
    compared,
    agreed: compared - counts.differ,
    packedMiB: Number((packedBytes / 2 ** 20).toFixed(1)),
  };
}

async function generate(bundlePath: string, version: string, root: string) {
  const sha256 = createHash("sha256").update(readFileSync(bundlePath)).digest("hex");
  const registries = await readSiteRegistries({
    bundlePath,
    signaturePath: bundlePath + ".sigstore.json",
    version,
    sha256,
  });
  const rules = registries.flatMap((r) => r.rules);
  const dir = join(root, "metrics/precision");
  const latest = readdirSync(dir)
    .filter((p) => /^\d{4}-\d\d-\d\d\.json$/u.test(p))
    .sort()
    .at(-1);
  if (!latest) throw Error("Missing precision audit");
  const audit = JSON.parse(read(join(dir, latest)));
  const report: Report = JSON.parse(read(join(root, "docs-agreement.json")));
  const day = version.slice(0, 10).replaceAll(".", "-");
  if (audit.date > day || report.fetchedAt.slice(0, 10) > day) throw Error("Measurement after release");
  const log = join(root, "DATA-CHANGELOG.md");
  const removed = existsSync(log) ? [...read(log).matchAll(/\*\*Removed\*\* \[`([^`]+)`\]/gu)].map((m) => m[1]!) : [];
  return {
    version,
    sha256,
    registries: registries.length,
    precisionDate: audit.date,
    benchmarkDate: report.fetchedAt.slice(0, 10),
    ...measures(rules, audit.groups, report, Number(read(join(root, "docs-packed.txt"))), day, removed),
  };
}

type Numbers = Awaited<ReturnType<typeof generate>>;
export const loadNumbers = (): Numbers => JSON.parse(read(file));
export function headline(n: Numbers) {
  return `Data ${n.version} · ${n.rules} rules · ${n.registries} registries · ${n.components} components · ${((100 * n.agreed) / n.compared).toFixed(1)}% date agreement · ${n.packedMiB} MiB packed`;
}
const block = /<!-- numbers:start -->[\s\S]*?<!-- numbers:end -->/gu;
export function render(source: string, n: Numbers) {
  return source.replace(
    /\{\{numbers\.(summary|registries|renovate)\}\}/gu,
    (_, key: "summary" | "registries" | "renovate") => (key === "summary" ? headline(n) : String(n[key])),
  );
}
export function refresh(source: string, n: Numbers) {
  if (source.match(block)?.length !== 1) throw Error("Expected one numbers block");
  return source
    .replace(block, `<!-- numbers:start -->\n${headline(n)}\n<!-- numbers:end -->`)
    .replace(/\d+(?= (?:bundled )?ecosystems \(e\.g\.| bundled ecosystems\.)/gu, String(n.registries));
}

export function scan(path: string, source: string) {
  const results = [];
  let history = false;
  let example = false;
  let generated = false;
  for (const [index, line] of source.split("\n").entries()) {
    if (/^\s*(?:```|~~~)/u.test(line)) example = !example;
    if (/<!-- numbers:start -->/u.test(line)) generated = true;
    if (/<!-- numbers:end -->/u.test(line)) generated = false;
    if (path === "docs/SIZE.md" && line === "## Raising a Budget") history = true;
    if (/<!-- (?:coverage:begin|precision:start|safety-results:start)/u.test(line)) history = true;
    if (/<!-- (?:coverage|precision|safety-results):end/u.test(line)) history = false;
    const dated =
      history ||
      /\b20\d\d[-.]\d\d|\b(?:January|February|March|April|May|June|July|August|September|October|November|December) .*20\d\d|registry snapshot|historical measurements|measured candidate|candidate .*measured|adjusted limits/iu.test(
        line,
      ) ||
      /(?:tide-report|data-changelog)/u.test(path);
    for (const m of line.matchAll(/\b\d[\d,]*(?:\.\d+)*(?:%|\s?[KMG]i?B\b)?/giu)) {
      const before = line.slice(0, m.index);
      const after = line.slice(m.index + m[0].length);
      const metric =
        /^\s+(?:(?:bundled|tracked|supported|total|reviewed|lifecycle|distinct) )*(?:ecosystems|registries|rules|components)\b/iu.test(
          after,
        ) ||
        /(?:coverage|precision|accuracy|agreement|packed size|package size|rule count|registries|rules)\s*(?:is|of|:|=)?\s*$/iu.test(
          before,
        ) ||
        /^\s*(?:coverage|precision|accuracy|date agreement|packed)\b/iu.test(after);
      const fromTemplate =
        generated || (path === "llms-full.txt" && /^ (?:bundled ecosystems\.|ecosystems \(e\.g\.)/u.test(after));
      const kind = fromTemplate
        ? "data-derived"
        : dated
          ? "dated history"
          : metric && !example && !/fixture|synthetic|example/iu.test(line)
            ? "data-derived"
            : "other";
      results.push({ path, line: index + 1, column: m.index + 1, value: m[0], kind, generated: fromTemplate });
    }
  }
  return results;
}

export function checkText(n: Numbers) {
  for (const path of [...outputs, ...pages()]) {
    const source = read(path);
    if (outputs.includes(path) && refresh(source, n) !== source) throw Error("Stale numbers in " + path);
    if (!outputs.includes(path) && source.includes("<!-- numbers:")) throw Error("Use site references in " + path);
    const handwritten = scan(path, source).find((item) => item.kind === "data-derived" && !item.generated);
    if (handwritten) throw Error("Handwritten metric " + JSON.stringify(handwritten));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, bundle, version, root] = process.argv.slice(2);
  if (mode === "scan") {
    for (const path of [...outputs, ...pages()])
      for (const item of scan(path, read(path))) console.log(JSON.stringify(item));
  } else if (mode === "site") {
    const numbers = loadNumbers();
    for (const path of pages()) {
      const source = read(path);
      const rendered = render(source, numbers);
      if (source !== rendered) writeFileSync(path, rendered);
    }
  } else if ((mode === "write" || mode === "check") && bundle && version && root) {
    const n = await generate(bundle, version, root);
    const json = JSON.stringify(n, null, 2) + "\n";
    if (mode === "write") {
      writeFileSync(file, json);
      for (const path of outputs) writeFileSync(path, refresh(read(path), n));
    } else if (read(file) !== json) throw Error("Stale " + file + "\n" + json);
    checkText(n);
  } else throw Error("Expected scan, site, or write/check BUNDLE VERSION BUILT_RELEASE_ROOT");
}
