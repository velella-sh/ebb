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
export function inspect(rule: Rule, body: string): Verdict {
  if (!rule.deadline) return "unverified";
  const lower = rule.vers.split("/")[1]?.match(/^>=([\d.]+)/)?.[1];
  const parts = lower?.split(".");
  while (parts && parts.length > 1 && parts.at(-1) === "0") parts.pop();
  const line = parts?.join(".") ?? rule.purl.split("/").at(-1)!;
  if (body.trim().startsWith("{") && rule.provenance.importer === "nodejs-schedule") {
    const end = JSON.parse(body)["v" + line]?.end;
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
    // A managed service table also lists the upstream community date, which is not the service date.
    const col = head.findIndex((h) => wanted.test(h) && !/community/i.test(h));
    if (col < 0) continue;
    for (const row of rows) {
      if (
        !row.slice(0, rule.purl.includes("runtime/") ? 2 : 1).some((cell) =>
          cell
            .split(/\s+/)
            .slice(0, 2)
            .some(
              (s) =>
                s === line ||
                s
                  .replace(/^v/, "")
                  .replace(/\.x$/, "")
                  .replace(/\.0+(?=\d)/g, ".") === line,
            ),
        )
      )
        continue;
      const value = date(row[col] ?? "");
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
