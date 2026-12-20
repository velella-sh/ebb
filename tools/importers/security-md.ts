import { createHash } from "node:crypto";
import { declarationRangesOverlap } from "../../src/validate/semantic.js";
import { parseVers } from "../../src/vers.js";
import { npmLocation } from "./declared.js";
import { repositoryGate } from "./declared-validate.js";
import { fetchJson, type Importer, type DraftRule } from "./types.js";

// Review the surrounding prose and release identity before changing a pin.
export const policies = [
  {
    name: "axios",
    version: "1.22.0",
    repository: "axios/axios",
    commit: "c3ce6ee3de8fe82bed2141f14846e2722021865a",
    digest: "229bcfcb0f5bce4df41ef62ab49c78678270b0a21145fbba9e2f386456246d33",
  },
  {
    name: "nanoid",
    version: "6.0.2",
    repository: "ai/nanoid",
    commit: "3167e108865702c0539d8e552365ed840ac9d8d9",
    digest: "83004180fc52994447fe09e82647904ece0053828ad662211f32d7c0a7c14421",
    quarantine: "3.x policy conflicts with the table and gives only a seasonal plan",
  },
  {
    name: "protobufjs",
    version: "8.8.1",
    repository: "protobufjs/protobuf.js",
    commit: "798b4c942cca81a7ae0a2694f28ecd2985d386c9",
    digest: "36e32ed2f4ab45a085c578d08679e9c16a5a906c625f652796fca2439082dc24",
  },
  {
    name: "socket.io",
    version: "4.8.4",
    repository: "socketio/socket.io",
    commit: "c239eb5d8945cee40a696a26e4aca00016f9565f",
    digest: "a6aee460801ca5c993ffd0e4253352195b26b35235b3823231af0ac55d51fcbd",
  },
].map((pin) => ({ ...pin, url: `https://raw.githubusercontent.com/${pin.repository}/${pin.commit}/SECURITY.md` }));

function range(label: string) {
  const upper = /^< *(0|[1-9]\d{0,7})(?:\.(0|[1-9]\d{0,7})(?:\.(0|[1-9]\d{0,7}))?)?$/.exec(label);
  if (upper) return `vers:npm/<${upper[1]}.${upper[2] ?? 0}.${upper[3] ?? 0}`;
  const line = /^(0|[1-9]\d{0,7})\.(?:x(?:\.x)?|(0|[1-9]\d{0,7})\.x)$/.exec(label);
  if (!line) return;
  const major = Number(line[1]),
    minor = line[2];
  const end = minor === undefined ? `${major + 1}.0.0` : `${major}.${Number(minor) + 1}.0`;
  return `vers:npm/>=${major}.${minor ?? 0}.0|<${end}`;
}

type Row = { label: string; vers: string; supported: boolean };
export function supportTable(body: string): { rows: Row[]; reason?: string } {
  const lines = body.split(/\r?\n/);
  const headings = lines.flatMap((line, i) => (/^## Supported Versions *$/i.test(line) ? [i] : []));
  const reject = (reason: string) => ({ rows: [], reason });
  if (headings.length !== 1) return reject("missing or repeated section");
  const start = headings[0]! + 1;
  const stop = lines.findIndex((line, i) => i >= start && /^#{1,6} /.test(line));
  const section = lines.slice(start, stop < 0 ? undefined : stop);
  if (
    lines
      .slice(0, stop < 0 ? undefined : stop)
      .some(
        (line) =>
          line !== "<!-- TOC -->" && (/^ {0,3}(?:```|~~~)/.test(line) || line.includes("<!--") || line.includes("-->")),
      )
  )
    return reject("commented or fenced table");
  const header = section.findIndex((line) => /^\| *(Version|Release line) *\| *Supported *\| *$/i.test(line));
  if (
    header < 0 ||
    section.slice(0, header).some((line) => line.includes("|")) ||
    !/^\| *:?-{3,}:? *\| *:?-{3,}:? *\| *$/.test(section[header + 1] ?? "")
  )
    return reject("unexpected table");
  const rows: Row[] = [];
  for (const line of section
    .slice(header + 2)
    .join("\n")
    .trimEnd()
    .split("\n")) {
    const cells = /^\|([^|]+)\|([^|]+)\| *$/.exec(line);
    if (!cells) return reject("malformed or multiple tables");
    const label = cells[1]!.trim(),
      marker = cells[2]!.trim();
    const vers = range(label);
    if (!vers) return reject("ambiguous version: " + label);
    const supported = [":white_check_mark:", "✅"].includes(marker);
    if (!supported && ![":x:", "❌"].includes(marker)) return reject("ambiguous support: " + marker);
    if (rows.some((row) => declarationRangesOverlap(parseVers(vers), parseVers(row.vers))))
      return reject("overlapping versions: " + label);
    rows.push({ label, vers, supported });
  }
  return { rows };
}

export function policyDocument(url: string, body: string) {
  const pin = policies.find((p) => p.url === url);
  if (!pin || createHash("sha256").update(body).digest("hex") !== pin.digest)
    return { rows: [], reason: "unverified policy bytes" };
  if (pin.quarantine) return { rows: [], reason: pin.quarantine };
  return supportTable(body);
}

export const securityMd: Importer = {
  id: "security-md-lines",
  ecosystem: "npm",
  provenanceMethod: "upstream",
  description: "Security support tables at reviewed npm release commits",
  sources: policies.map(({ name, url }) => ({ title: name + " security policy", url })),
  async import(context) {
    const rules: DraftRule[] = [],
      notes: string[] = [];
    const day = context.now.toISOString().slice(0, 10);
    for (const pin of policies) {
      const { name, version, repository, url } = pin;
      const skip = (reason: string) => notes.push(`Quarantined ${name} at ${url}: ${reason}`);
      const metadata = await fetchJson<Record<string, unknown>>(
        context,
        `https://registry.npmjs.org/${name}/${version}`,
      );
      const location = metadata && npmLocation(metadata);
      if (
        metadata?.name !== name ||
        metadata.version !== version ||
        location?.repository !== repository ||
        location.prefix.length ||
        location.commit !== pin.commit
      ) {
        skip("release identity mismatch");
        continue;
      }
      const ownership = await repositoryGate(context, repository, true);
      if (ownership.result !== "pass") {
        skip(ownership.reason ?? "unverified repository");
        continue;
      }
      const table = policyDocument(url, await context.fetchText(url, { redirect: "error" }));
      if (table.reason) {
        skip(table.reason);
        continue;
      }
      for (const row of table.rows) {
        if (row.supported) {
          notes.push(`${name} ${row.label} is explicitly supported at ${url}`);
          continue;
        }
        rules.push({
          id: `npm.package.${name}.security-${row.vers.slice("vers:npm/".length).replaceAll(">=", "from-").replaceAll("|", "-").replaceAll("<", "before-")}`,
          ecosystem: "npm",
          purl: "pkg:npm/" + name,
          vers: row.vers,
          event: "end-of-support",
          severity: "medium",
          title: `${name} ${row.label} no longer receives security support`,
          summary: `The ${name} security policy marks ${row.label} as unsupported.`,
          noDeadline: { reason: "vendor-gives-no-date", source: url, checkedAt: day },
          noSuccessor: { reason: "vendor-names-none", source: url },
          singleSource: {
            reason: "sole-publisher",
            note: `The ${name} maintainers publish the security support table for their package.`,
          },
          sources: [
            {
              title: name + " security policy",
              url,
              archiveUrl: url,
              archivedAt: day,
            },
          ],
        });
      }
    }
    return { rules, notes };
  },
};
