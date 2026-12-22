import type { CompatibilityRequirement, CompatibilityRow, CompatibilityTable } from "../../src/compat.js";
import { formatVers, parseVers, versionScheme } from "../../src/vers.js";
import { isoDate } from "./canonical.js";
import { readDatabaseDriverCompatibilitySelection } from "./selection/database-driver-compatibility.js";
import type { CompatibilityImporter, ImporterContext } from "./types.js";

export const PGJDBC_URL = "https://jdbc.postgresql.org/download/";
export const CONNECTOR_J_URL = "https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html";
export const CONNECTOR_J_8_1_URL = "https://dev.mysql.com/doc/connector-j/8.1/en/connector-j-versions.html";

export interface ConnectorJSnapshot {
  version: string;
  url: string;
  sourceUrl: string;
  archivedAt?: string;
}

export const CONNECTOR_J_SNAPSHOTS: readonly ConnectorJSnapshot[] = [
  {
    version: "8.1",
    url: "https://web.archive.org/web/20231005035936id_/https://dev.mysql.com/doc/connector-j/8.1/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_8_1_URL,
    archivedAt: "2023-10-05",
  },
  {
    version: "9.0",
    url: "https://web.archive.org/web/20240907202919id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2024-09-07",
  },
  {
    version: "9.2",
    url: "https://web.archive.org/web/20250125190009id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2025-01-25",
  },
  {
    version: "9.3",
    url: "https://web.archive.org/web/20250429183341id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2025-04-29",
  },
  {
    version: "9.4",
    url: "https://web.archive.org/web/20250814110921id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2025-08-14",
  },
  {
    version: "9.5",
    url: "https://web.archive.org/web/20251023173638id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2025-10-23",
  },
  {
    version: "9.6",
    url: "https://web.archive.org/web/20260207010255id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2026-02-07",
  },
  {
    version: "9.7",
    url: "https://web.archive.org/web/20260615044738id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2026-06-15",
  },
  {
    version: "26.7",
    url: "https://web.archive.org/web/20260831083725id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2026-08-31",
  },
  {
    version: "26.10",
    url: "https://web.archive.org/web/20261119183501id_/https://dev.mysql.com/doc/connector-j/en/connector-j-versions.html",
    sourceUrl: CONNECTOR_J_URL,
    archivedAt: "2026-11-19",
  },
];

const PGJDBC_SUBJECT = "pkg:maven/org.postgresql/postgresql";
const CONNECTOR_J_SUBJECT = "pkg:maven/com.mysql/mysql-connector-j";
const JAVA = "pkg:generic/java";
const POSTGRESQL = "pkg:generic/postgresql";
const MYSQL = "pkg:generic/mysql";
const COMPAT_SCHEMA = "https://velella.sh/ebb/api/v1/schemas/compat.v1.schema.json";

function decode(text: string): string {
  return text
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/gu, " ")
    .replace(/&gt;/gu, ">")
    .replace(/&lt;/gu, "<")
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&quot;/gu, '"')
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ")
    .trim();
}

function semverFloor(raw: string): string {
  const parts = raw.split(".").map((part) => Number(part));
  if (!parts.length || parts.some((part) => !Number.isInteger(part) || part < 0))
    throw new Error(`Unsupported server version: ${raw}`);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0].join(".");
}

function serverVers(range: string): string {
  return `vers:semver/${range}`;
}

function lineRange(version: string): string {
  const parts = version.split(".").map(Number);
  if (!parts.length || parts.some((part) => !Number.isInteger(part) || part < 0))
    throw new Error(`Unsupported driver line: ${version}`);
  const major = parts[0]!;
  const minor = parts[1] ?? 0;
  return `>=${major}.${minor}.0|<${major}.${minor + 1}.0`;
}

function mavenUnionVersions(versions: readonly string[]): string {
  return formatVers(parseVers(`vers:maven/${[...new Set(versions)].join("|")}`));
}

function parseConnectorJServerRange(raw: string): string {
  const phrase = raw.trim().replace(/\.$/u, "").trim();
  const open = /^(.+?)\s+and\s+(?:up|higher)$/iu.exec(phrase);
  if (open) return serverVers(`>=${semverFloor(open[1]!.trim())}`);
  const tokens = phrase
    .split(/,|\s+and\s+/iu)
    .map((token) => token.trim())
    .filter(Boolean);
  if (!tokens.length) throw new Error(`Unsupported MySQL server phrase: ${raw}`);
  const ranges: { lower: string; upper: string }[] = [];
  for (const token of tokens) {
    if (!/^\d+(?:\.\d+){1,2}$/u.test(token)) throw new Error(`Unsupported MySQL server version: ${token}`);
    const parts = token.split(".").map(Number);
    const major = parts[0]!;
    const minor = parts[1]!;
    ranges.push({ lower: `${major}.${minor}.0`, upper: `${major}.${minor + 1}.0` });
  }
  ranges.sort((left, right) => left.lower.localeCompare(right.lower, undefined, { numeric: true }));
  const merged: { lower: string; upper: string }[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && last.upper === range.lower) last.upper = range.upper;
    else merged.push({ ...range });
  }
  return serverVers(merged.map(({ lower, upper }) => `>=${lower}|<${upper}`).join("|"));
}

export function parsePgJdbcDownload(html: string, accessedAt: string): CompatibilityRow[] {
  const text = decode(html);
  const server = /supports PostgreSQL\s+([0-9]+(?:\.[0-9]+)*)\s+or newer/iu.exec(text)?.[1];
  const cards = [
    ...html.matchAll(
      /<div[^>]*class=["']?card__title["']?[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class=["']?card__subtitle["']?[^>]*>([\s\S]*?)<\/div>\s*<p[^>]*class=["']?card__desc["']?[^>]*>([\s\S]*?)<\/p>/giu,
    ),
  ];
  const parsed = cards
    .map((match) => {
      const java = /Java\s+([0-9]+)/iu.exec(decode(match[1] ?? ""))?.[1];
      const version = decode(match[2] ?? "").replace(/^v/u, "");
      const description = decode(match[3] ?? "");
      const jdbc = /JDBC\s+([0-9]+\.[0-9]+)/iu.exec(description)?.[1];
      if (!java || !/^\d+(?:\.\d+){1,2}$/u.test(version) || !jdbc) return undefined;
      return { java: Number(java), version, description, jdbc };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);
  if (!parsed.length) return [];
  const compare = versionScheme("maven").compare;
  const latest = [...parsed].sort((left, right) => compare(left.version, right.version)).at(-1)!.version;
  return parsed.map(({ java, version, description, jdbc }) => {
    const requires: CompatibilityRequirement[] = [{ purl: JAVA, vers: `vers:intdot/>=${java}` }];
    const isLatest = version === latest && server !== undefined;
    if (isLatest) requires.push({ purl: POSTGRESQL, vers: serverVers(`>=${semverFloor(server)}`) });
    const versions = java < 8 ? [version, `${version}.jre${java}`] : [version];
    const note = isLatest
      ? `JDBC ${jdbc} build. ${description} The download page states PostgreSQL ${server} or newer; testing is limited to PostgreSQL 9.1 and newer, and releases since 42.7.4 are not guaranteed with older servers.`
      : `JDBC ${jdbc} build. ${description} The download page does not state a PostgreSQL server range for this build, so the server axis stays unknown.`;
    return {
      subject: PGJDBC_SUBJECT,
      subjectVers: mavenUnionVersions(versions),
      requires,
      kind: "documented" as const,
      source: {
        url: PGJDBC_URL,
        title: "pgJDBC download and compatibility",
        accessedAt,
      },
      note,
      id: `database-driver-compatibility.pgjdbc.${version}`,
    };
  });
}

export function parseConnectorJCompatibility(
  html: string,
  accessedAt: string,
  sourceUrl = CONNECTOR_J_URL,
  observedAt?: string,
): CompatibilityRow | undefined {
  const text = decode(html);
  const version =
    /Connector\/J\s+(\d+(?:\.\d+)+)\s+implements JDBC\s+(\d+(?:\.\d+)+)/iu.exec(text) ??
    /compatibility information for Connector\/J\s+(\d+(?:\.\d+)+)/iu.exec(text);
  if (!version?.[1]) return undefined;
  const driverVersion = version[1];
  const jdbc = version[2] ?? /implements JDBC\s+(\d+(?:\.\d+)+)/iu.exec(text)?.[1];
  const serverPhrase =
    /supports MySQL\s+([\s\S]*?)(?=\s*(?:JRE versions|JDK Required|Connector\/J \d|$))/iu.exec(text)?.[1] ??
    /supports MySQL\s+([\s\S]*?)(?=\.\s|$)/iu.exec(text)?.[1];
  const jre = /supports JRE\s+(\d+(?:\.\d+)*)\s+or higher/iu.exec(text)?.[1];
  const requires: CompatibilityRequirement[] = [];
  if (jre) requires.push({ purl: JAVA, vers: `vers:intdot/>=${jre}` });
  if (serverPhrase) requires.push({ purl: MYSQL, vers: parseConnectorJServerRange(serverPhrase) });
  if (!requires.length) return undefined;
  const notes = [
    jdbc ? `JDBC ${jdbc}.` : "",
    serverPhrase
      ? `MySQL server range follows the official compatibility chapter.`
      : "MySQL server range is not stated.",
    jre ? `JRE ${jre} or higher.` : "JRE minimum is not stated.",
  ].filter(Boolean);
  return {
    subject: CONNECTOR_J_SUBJECT,
    subjectVers: formatVers(parseVers(`vers:maven/${lineRange(driverVersion)}`)),
    requires,
    kind: "documented",
    source: {
      url: sourceUrl,
      title: `MySQL Connector/J ${driverVersion} compatibility with MySQL and Java versions`,
      accessedAt,
    },
    note: notes.join(" "),
    ...(observedAt ? { observedAt } : {}),
    id: `database-driver-compatibility.connectorj.${driverVersion}`,
  };
}

export function sortCompatibilityRows(rows: readonly CompatibilityRow[]): CompatibilityRow[] {
  return [...rows].sort((left, right) => {
    const a = `${left.subject}\n${left.kind}\n${left.subjectVers}\n${JSON.stringify(left.requires)}`;
    const b = `${right.subject}\n${right.kind}\n${right.subjectVers}\n${JSON.stringify(right.requires)}`;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export function databaseDriverCompatibilityImporter(): CompatibilityImporter {
  return {
    format: "compatibility",
    id: "database-driver-compatibility",
    ecosystem: "database-driver-compatibility",
    description:
      "Joint pgJDBC and Connector/J driver rows binding releases to JVM minima and PostgreSQL or MySQL server ranges.",
    async import(context: ImporterContext) {
      await readDatabaseDriverCompatibilitySelection();
      const accessedAt = isoDate(context.now);
      const [pgHtml, ...connectorPages] = await Promise.all([
        context.fetchText(PGJDBC_URL, { accept: "text/html" }),
        ...CONNECTOR_J_SNAPSHOTS.map(({ url }) => context.fetchText(url, { accept: "text/html" })),
      ]);
      const notes: string[] = [];
      const pgRows = parsePgJdbcDownload(pgHtml, accessedAt);
      if (!pgRows.length) throw new Error("pgJDBC download page did not contain the expected build cards.");
      const connectorRows = CONNECTOR_J_SNAPSHOTS.flatMap((snapshot, index) => {
        const row = parseConnectorJCompatibility(
          connectorPages[index] ?? "",
          accessedAt,
          snapshot.sourceUrl,
          snapshot.archivedAt,
        );
        if (!row) {
          notes.push(`Connector/J ${snapshot.version} compatibility chapter did not state the expected ranges.`);
          return [];
        }
        return [row];
      });
      const table: CompatibilityTable = {
        $schema: COMPAT_SCHEMA,
        schemaVersion: "ebb.compat.v1",
        rows: sortCompatibilityRows([...pgRows, ...connectorRows]),
      };
      return { table, notes };
    },
  };
}
