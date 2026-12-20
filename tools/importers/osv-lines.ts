import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { releaseLineFromVers } from "../../src/rule-versions.js";
import { versionScheme } from "../../src/vers.js";
import { liveContext } from "./kit/http.js";
import { fetchJson, type ImporterContext } from "./types.js";

const query = "https://api.osv.dev/v1/query";
const stdlib = { ecosystem: "Go", name: "stdlib" };
type Event = { introduced?: string; fixed?: string };
interface Advisory {
  id: string;
  published: string;
  withdrawn?: string;
  affected: { package: typeof stdlib; ranges: { type: string; events: Event[] }[] }[];
}
interface Page {
  vulns?: Advisory[];
  next_page_token?: string;
}

export async function readStdlib(context: ImporterContext) {
  const advisories: Advisory[] = [];
  const seen = new Set<string>();
  let page_token: string | undefined;
  do {
    const page: Page = await fetchJson(context, query, {
      accept: "application/json",
      body: JSON.stringify({ package: stdlib, page_token }),
    });
    if (!Array.isArray(page.vulns)) throw new Error("Missing OSV coverage");
    for (const { id, published, withdrawn, affected } of page.vulns) {
      if (withdrawn) continue;
      if (
        !/^GO-\d{4}-\d+$/.test(id) ||
        !isIsoDate(published?.slice(0, 10)) ||
        !published.endsWith("Z") ||
        !Number.isFinite(Date.parse(published))
      )
        throw new Error("Invalid OSV identity or publication");
      const entries = affected.filter(
        (a) => a.package?.ecosystem === stdlib.ecosystem && a.package.name === stdlib.name,
      );
      if (!entries.length) throw new Error("Missing stdlib evidence");
      advisories.push({
        id,
        published,
        affected: entries.map(({ ranges }) => ({
          package: stdlib,
          ranges: ranges.map(({ type, events }) => ({ type, events })),
        })),
      });
    }
    page_token = page.next_page_token;
    if (page_token) {
      if (seen.has(page_token)) throw new Error("Repeated OSV page");
      seen.add(page_token);
    }
  } while (page_token);
  if (!advisories.length) throw new Error("Empty stdlib response");
  return { observedAt: context.now.toISOString().slice(0, 10), advisories };
}

const semver = versionScheme("semver");
export function lineSnapshot(
  rules: RegistryV2Rule[],
  { observedAt, advisories }: Awaited<ReturnType<typeof readStdlib>>,
) {
  return rules.flatMap((rule) => {
    const bounds = /^vers:golang\/>=(\d+\.\d+\.0)\|<(\d+\.\d+\.0)$/.exec(rule.vers);
    const deadline = rule.deadline;
    if (
      rule.purl !== "pkg:generic/golang" ||
      rule.event !== "end-of-support" ||
      !deadline ||
      deadline >= observedAt ||
      !bounds ||
      !releaseLineFromVers(rule.vers)
    )
      return [];
    // Exclude next-line previews, including Go’s synthetic N.0-0 introduction.
    const lower = bounds[1]!,
      upper = bounds[2]! + "-0";
    const affected = new Set<string>(),
      fixed = new Set<string>();
    for (const advisory of advisories) {
      const day = advisory.published.slice(0, 10);
      if (day <= deadline || day > observedAt) continue;
      for (const entry of advisory.affected) {
        if (!entry.ranges.length) throw new Error("Missing OSV ranges");
        for (const range of entry.ranges) {
          if (range.type !== "SEMVER" || !range.events.length) throw new Error("Unsupported OSV range");
          let start: string | undefined;
          for (const event of range.events) {
            if (event.introduced && !start && !event.fixed) {
              start = event.introduced === "0" ? "0.0.0" : event.introduced;
            } else if (event.fixed && start && !event.introduced && semver.compare(start, event.fixed) < 0) {
              if (semver.compare(event.fixed, lower) >= 0 && semver.compare(event.fixed, upper) < 0)
                fixed.add(advisory.id);
              if (semver.compare(start, upper) < 0 && semver.compare(event.fixed, lower) > 0) affected.add(advisory.id);
              start = undefined;
            } else throw new Error("Unsupported OSV event sequence");
          }
          if (start && semver.compare(start, upper) < 0) affected.add(advisory.id);
        }
      }
    }
    return [
      {
        ruleId: rule.id,
        vers: rule.vers,
        deadline,
        observedAt,
        ids: [...affected].filter((id) => !fixed.has(id)).sort(),
      },
    ];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { rules }: RegistryV2 = JSON.parse(await readFile("registry/go.json", "utf8"));
  const recording = await readStdlib(liveContext());
  const snapshot = lineSnapshot(rules, recording);
  if (!snapshot.length) throw new Error("No reviewed lines");
  await writeFile("tests/importers/recordings/osv-lines.json", JSON.stringify(recording) + "\n");
  await writeFile(
    "src/data-update/osv-lines.ts",
    "// Generated by tools/importers/osv-lines.ts\nexport const osvLines = " + JSON.stringify(snapshot) + ";\n",
  );
}
