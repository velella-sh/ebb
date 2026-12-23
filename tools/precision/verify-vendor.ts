import { parse, type DefaultTreeAdapterMap } from "parse5";
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import type { Read, Verdict } from "./verify-registry.js";
type Node = DefaultTreeAdapterMap["node"];
function content(n: Node): string {
  if ("value" in n) return n.value;
  return "childNodes" in n ? n.childNodes.map(content).join(" ").replace(/\s+/g, " ").trim() : "";
}
function elements(n: Node, tag: string): Node[] {
  if (n.nodeName === tag) return [n];
  return "childNodes" in n ? n.childNodes.flatMap((child) => elements(child, tag)) : [];
}
function span(cell: unknown) {
  const { attrs = [] } = cell as { attrs?: { name: string; value: string }[] };
  return Number(attrs.find((a) => a.name === "colspan")?.value) || 1;
}
export function tables(body: string) {
  return elements(parse(body), "table").map((t) =>
    elements(t, "tr").map((row) =>
      // A header spanning several columns is repeated, so its index matches the data rows below it.
      [...elements(row, "th"), ...elements(row, "td")].flatMap((cell) => Array<string>(span(cell)).fill(content(cell))),
    ),
  );
}
function date(cell: string) {
  const month = cell.match(/^([A-Za-z]{3,9}) (\d{4})$/);
  if (month && Number.isFinite(Date.parse(cell)))
    return new Date(Date.UTC(Number(month[2]), new Date(month[1] + " 1, 2000 UTC").getUTCMonth() + 1, 0))
      .toISOString()
      .slice(0, 10);
  const raw = cell.match(/\b(?:\d{4}-\d\d-\d\d|[A-Za-z]{3,9} \d{1,2},? \d{4}|\d{1,2} [A-Za-z]{3,9} \d{4})\b/)?.[0];
  if (raw && Number.isFinite(Date.parse(raw)))
    return new Date(raw.includes("-") ? raw : raw + " UTC").toISOString().slice(0, 10);
}
// Whether a table cell names the release line or exact version a rule claims.
function names(rule: Rule, cell: string) {
  const vers = rule.vers.split("/")[1] ?? "";
  const exact = /^\d+(\.\d+)*$/.test(vers);
  const parts = vers.match(/^>=([\d.]+)/)?.[1]?.split(".");
  while (parts && parts.length > 1 && parts.at(-1) === "0") parts.pop();
  const line = exact ? vers : (parts?.join(".") ?? rule.purl.split("/").at(-1)!);
  // A minor line such as 8.0 keeps its zero, because vendor tables write it that way.
  const [, from, to] = vers.match(/^>=(\d+\.\d+)\|<(\d+\.\d+)$/) ?? [];
  const [major, minor] = from?.split(".") ?? [];
  const written = from && to === major + "." + (Number(minor) + 1) ? from : line;
  // "OpenSearch versions 1.0 to 1.2" states a span, which must equal the claimed range.
  const [, product, low, high] = cell.match(/^(\S+) versions? ([\d.]+) to ([\d.]+)$/i) ?? [];
  if (high && rule.purl.endsWith("/" + product!.toLowerCase())) {
    const next = high.split(".");
    next.push(String(Number(next.pop()) + 1));
    if (vers === `>=${low}|<${next.join(".")}`) return true;
  }
  // "Glue version 2.0 (Spark 2.4)" names line 2; only a labelled cell may drop a trailing zero.
  const labelled = cell.match(/^(?:OpenSearch|Glue) version ([\d.]+)/)?.[1];
  if (labelled) return labelled.replace(/(\.0)+$/, "") === line || labelled === line;
  return cell
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s.replace(/\*+$/, ""))
    .some(
      (s) =>
        s === line ||
        s === written ||
        (!exact &&
          s
            .replace(/^v/, "")
            .replace(/\.x$/, "")
            .replace(/\.0+(?=\d)/g, ".") === line),
    );
}
export function inspect(rule: Rule, body: string): Verdict {
  if (!rule.deadline) return "unverified";
  if (body.trim().startsWith("{") && rule.provenance.importer === "nodejs-schedule") {
    const end = JSON.parse(body)["v" + rule.vers.match(/>=(\d+)/)?.[1]]?.end;
    return !end ? "unverified" : end === rule.deadline ? "agree" : "disagree";
  }
  const wanted = rule.event.includes("extended")
    ? /end of (?:\w+ )?extended support|extended support end/i
    : rule.event.includes("active")
      ? /active|maintenance/i
      : rule.event.includes("support")
        ? /end of (?:standard )?support|standard support end|standard security maintenance/i
        : /end.of.life|end of (?:standard )?support|final release|deprecation date|eol|standard security maintenance/i;
  for (const table of tables(body)) {
    const index = table.findIndex((row) => row.some((h) => wanted.test(h)));
    if (index < 0) continue;
    const [head, ...rows] = table.slice(index);
    if (!head) continue;
    // Managed service tables also list the upstream community date and a superseded original date.
    const own = (pattern: RegExp) => head.findIndex((h) => pattern.test(h) && !/community|original/i.test(h));
    // An end-of-life claim reads the end-of-life column even when an earlier one ends support.
    const life = rule.event === "end-of-life" ? own(/end.of.life/i) : -1;
    const col = life < 0 ? own(wanted) : life;
    if (col < 0) continue;
    for (const row of rows) {
      // A leading "Type" column names the Glue job type, and the version follows it.
      const typed = head[0] === "Type";
      if (typed && !rule.purl.endsWith("/" + row[0]?.toLowerCase())) continue;
      if (!row.slice(0, typed || rule.purl.includes("runtime/") ? 2 : 1).some((cell) => names(rule, cell))) continue;
      // The Glue policy page writes dates as month/day/year.
      const cell = row[col] ?? "";
      const [, month, day, year] = (rule.purl.includes("aws-glue") && cell.match(/^(\d+)\/(\d+)\/(\d{4})$/)) || [];
      const value = date(year ? [year, month!.padStart(2, "0"), day!.padStart(2, "0")].join("-") : cell);
      if (value) return value === rule.deadline ? "agree" : "disagree";
    }
  }
  return "unverified";
}
export async function verifyVendor(rule: Rule, archive: Map<string, string>, read: Read): Promise<Verdict> {
  if (!rule.deadline) return "unverified";
  for (const source of rule.sources) {
    const recorded = archive.get(source.archiveUrl ?? "") ?? archive.get(source.url);
    if (recorded) {
      const result = inspect(rule, recorded);
      if (result !== "unverified") return result;
    }
  }
  const url = rule.sources[0]!.url;
  if (!url.startsWith("https://")) return "unverified";
  return inspect(
    rule,
    await read("https://web.archive.org/web/" + rule.provenance.reviewedAt.replaceAll("-", "") + "id_/" + url),
  );
}
