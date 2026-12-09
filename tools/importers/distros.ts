import { isIsoDate } from "../../src/registry.js";
import { isoDate } from "./canonical.js";
import { ImporterError, type DraftRule, type Importer } from "./types.js";
import { vendorLineRule } from "./vendor-lines.js";

const distroInfo = "https://salsa.debian.org/debian/distro-info-data/-/raw/main";
export const distroSources = {
  ubuntu: { title: "distro-info-data Ubuntu releases", url: `${distroInfo}/ubuntu.csv` },
  debian: { title: "distro-info-data Debian releases", url: `${distroInfo}/debian.csv` },
  alpine: { title: "Alpine Linux release branches", url: "https://alpinelinux.org/releases.json" },
};

function distroCsv(content: string, required: string[]) {
  // The upstream files use unquoted fields and omit trailing undefined columns.
  const [header, ...rows] = content
    .trim()
    .split(/\r?\n/u)
    .map((row) => row.split(","));
  if (!header || required.some((column) => !header.includes(column)))
    throw new ImporterError("Unexpected distro-info-data columns.");
  return rows.map((row) => {
    if (row.length > header.length || row.some((field) => field.includes('"')))
      throw new ImporterError("Unexpected distro-info-data row.");
    return Object.fromEntries(header.map((column, i) => [column, row[i]]));
  });
}

function distroLine(distro: "ubuntu" | "debian", version: string | undefined) {
  return distro === "ubuntu"
    ? /^(\d+\.\d{2})(?: LTS)?$/u.exec(version ?? "")?.[1]
    : /^\d+$/u.test(version ?? "")
      ? version
      : undefined;
}

type AlpineBranch = { rel_branch?: string; eol_date?: unknown; branch_date?: unknown };

function alpineBranches(body: string): AlpineBranch[] {
  const feed = JSON.parse(body) as { release_branches?: AlpineBranch[] };
  if (!Array.isArray(feed.release_branches)) throw new ImporterError("Missing Alpine release branches.");
  return feed.release_branches;
}

export function supportedDistroLines(distro: keyof typeof distroSources, body: string, today: string): string[] {
  const supported = (start: unknown, end: unknown) =>
    isIsoDate(start) && start <= today && isIsoDate(end) && end >= today;
  if (distro === "alpine")
    return alpineBranches(body).flatMap((entry) => {
      const line = /^v(\d+\.\d+)$/u.exec(entry?.rel_branch ?? "")?.[1];
      return line && supported(entry.branch_date, entry.eol_date) ? [line] : [];
    });
  return distroCsv(body, ["version", "release", "eol"]).flatMap((row) => {
    const line = distroLine(distro, row.version);
    return line && supported(row.release, row["eol-server"] || row.eol) ? [line] : [];
  });
}

export function distroDrafts(distro: keyof typeof distroSources, body: string, today: string): DraftRule[] {
  const name = { ubuntu: "Ubuntu", debian: "Debian", alpine: "Alpine Linux" }[distro];
  function draft(line: string, deadline: unknown, active = false) {
    if (!isIsoDate(deadline)) return [];
    return [
      vendorLineRule(
        "container",
        `pkg:generic/${distro}`,
        `container.host-${distro}.${active ? "end-of-active-support" : "eol"}-${line}`,
        name,
        line,
        deadline,
        today,
        distroSources[distro],
        active ? "end-of-active-support" : "end-of-life",
      ),
    ];
  }
  switch (distro) {
    case "ubuntu":
      return distroCsv(body, ["version", "eol", "eol-server"]).flatMap((row) => {
        const match = /^(\d+\.\d{2})(?: LTS)?$/u.exec(row.version ?? "");
        return match && Number(match[1]) >= 22 ? draft(match[1]!, row["eol-server"] || row.eol) : [];
      });
    case "debian":
      return distroCsv(body, ["version", "eol", "eol-lts"]).flatMap((row) => {
        const line = row.version ?? "";
        return /^\d+$/u.test(line) && Number(line) >= 12
          ? [...draft(line, row.eol, true), ...draft(line, row["eol-lts"])]
          : [];
      });
    case "alpine": {
      return alpineBranches(body).flatMap((entry) => {
        const match = /^v(\d+)\.(\d+)$/u.exec(entry?.rel_branch ?? "");
        if (!match || Number(match[1]) < 3 || (match[1] === "3" && Number(match[2]) < 21)) return [];
        return draft(match[0].slice(1), entry.eol_date);
      });
    }
  }
}

export const distroImporters = (Object.keys(distroSources) as (keyof typeof distroSources)[]).map(
  (distro): Importer => ({
    id: `distro-${distro}`,
    ecosystem: "container",
    description: `Lifecycle dates from ${distroSources[distro].title}`,
    sources: [distroSources[distro]],
    async import(context) {
      const source = distroSources[distro];
      return {
        rules: distroDrafts(distro, await context.fetchText(source.url), isoDate(context.now)),
        notes: [],
      };
    },
  }),
);
