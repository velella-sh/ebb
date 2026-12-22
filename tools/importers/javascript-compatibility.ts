import type { CompatibilityRequirement, CompatibilityRow, CompatibilityTable } from "../../src/compat.js";
import { formatVers, parseVers, versionScheme } from "../../src/vers.js";
import { isoDate } from "./canonical.js";
import { nodeEnginesVers } from "./compat-ranges.js";
import { readJavascriptCompatibilitySelection } from "./selection/javascript-compatibility.js";
import type { CompatibilityImporter, ImporterContext } from "./types.js";

export const ANGULAR_VERSIONS_URL = "https://angular.dev/reference/versions";
export const NEXT_PACKUMENT_URL = "https://registry.npmjs.org/next";
export const NEXT_DOCS = {
  13: "https://nextjs.org/docs/pages/guides/upgrading/version-13",
  14: "https://nextjs.org/docs/pages/guides/upgrading/version-14",
  15: "https://nextjs.org/docs/15/pages/getting-started/installation",
  16: "https://nextjs.org/docs/app/guides/upgrading/version-16",
} as const;

const NODE = "pkg:generic/nodejs";
const TYPESCRIPT = "pkg:npm/typescript";
const RXJS = "pkg:npm/rxjs";
const REACT = "pkg:npm/react";
const REACT_DOM = "pkg:npm/react-dom";
const COMPAT_SCHEMA = "https://velella.sh/ebb/api/v1/schemas/compat.v1.schema.json";

function decode(text: string): string {
  return text
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/&gt;/gu, ">")
    .replace(/&lt;/gu, "<")
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&quot;/gu, '"')
    .replace(/\s+/gu, " ")
    .trim();
}

function tableRows(html: string): string[][][] {
  const tables = [...html.matchAll(/<table\b[\s\S]*?<\/table>/giu)].map(([table]) =>
    [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/giu)].map(([row]) =>
      [...row.matchAll(/<t[dh]\b[\s\S]*?<\/t[dh]>/giu)].map(([cell]) => decode(cell)),
    ),
  );
  return tables;
}

function npmRange(raw: string): string {
  const vers = nodeEnginesVers(raw);
  if (!vers.startsWith("vers:semver/")) throw new Error(`Expected a semver range, got: ${raw}`);
  return `vers:npm/${vers.slice("vers:semver/".length)}`;
}

function angularSubjectVers(label: string): string {
  const lines = label
    .split("||")
    .map((part) => part.trim().split("."))
    .map(([major, minor]) => {
      if (!/^\d+$/u.test(major ?? "")) throw new Error(`Unsupported Angular version label: ${label}`);
      const majorNumber = Number(major);
      if (minor === undefined || minor === "x" || minor === "X") {
        return { lower: `${majorNumber}.0.0`, upper: `${majorNumber + 1}.0.0` };
      }
      if (!/^\d+$/u.test(minor)) throw new Error(`Unsupported Angular version label: ${label}`);
      return { lower: `${majorNumber}.${Number(minor)}.0`, upper: `${majorNumber}.${Number(minor) + 1}.0` };
    })
    .sort((left, right) => left.lower.localeCompare(right.lower, undefined, { numeric: true }));
  const merged: { lower: string; upper: string }[] = [];
  for (const line of lines) {
    const previous = merged.at(-1);
    if (previous && previous.upper === line.lower) previous.upper = line.upper;
    else merged.push({ ...line });
  }
  return `vers:npm/${merged.map(({ lower, upper }) => `>=${lower}|<${upper}`).join("|")}`;
}

export function parseAngularVersions(html: string, accessedAt: string): CompatibilityRow[] {
  const rows: CompatibilityRow[] = [];
  for (const table of tableRows(html)) {
    const header = table[0];
    if (
      !header ||
      header[0] !== "Angular" ||
      header[1] !== "Node.js" ||
      header[2] !== "TypeScript" ||
      header[3] !== "RxJS"
    )
      continue;
    for (const cells of table.slice(1)) {
      const [label, node, typescript, rxjs] = cells;
      if (!label || !node || !typescript || !rxjs) continue;
      if (!/^\d+(?:\.\d+)?\.x(?:\.x)?(?:\s*\|\|\s*\d+(?:\.\d+)?\.x(?:\.x)?)*$/u.test(label)) continue;
      const major = Number(label.split(".")[0]);
      if (major < 15) continue;
      const key = label.replaceAll(/\s+/gu, "");
      rows.push({
        subject: "pkg:npm/%40angular/core",
        subjectVers: angularSubjectVers(label),
        requires: [
          { purl: NODE, vers: nodeEnginesVers(node) },
          { purl: TYPESCRIPT, vers: npmRange(typescript) },
          { purl: RXJS, vers: npmRange(rxjs) },
        ],
        kind: "documented",
        source: { url: ANGULAR_VERSIONS_URL, title: "Angular version compatibility", accessedAt },
        id: `javascript-compatibility.angular.${key}`,
      });
    }
  }
  return rows;
}

function firstMatch(patterns: readonly RegExp[], text: string): string | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

export function parseNextDocumentation(
  html: string,
  major: keyof typeof NEXT_DOCS,
  accessedAt: string,
): CompatibilityRow | undefined {
  const text = decode(html);
  const node = firstMatch(
    [
      /minimum Node\.js version has been bumped from \d+(?:\.\d+)* to (\d+(?:\.\d+)+)/iu,
      /Minimum Node\.js version[:\s]+v?(\d+(?:\.\d+)+)/iu,
      /Node\.js\s+(\d+(?:\.\d+)+)\s+or later/iu,
      /Node\.js\s+(\d+(?:\.\d+)+)\+/iu,
      /Node\.js\s+(\d+(?:\.\d+)+)\s+minimum/iu,
    ],
    text,
  );
  if (!node) return undefined;
  const typescript = firstMatch(
    [
      /Minimum TypeScript version[:\s]+v?(\d+(?:\.\d+)+)/iu,
      /TypeScript\s+\d+\+[^.]{0,80}?Minimum version now\s+(\d+(?:\.\d+)+)/iu,
    ],
    text,
  );
  const requires = [{ purl: NODE, vers: nodeEnginesVers(`>=${node}`) }];
  if (typescript) requires.push({ purl: TYPESCRIPT, vers: npmRange(`>=${typescript}`) });
  const url = NEXT_DOCS[major];
  return {
    subject: "pkg:npm/next",
    subjectVers: `vers:npm/>=${major}.0.0|<${major + 1}.0.0`,
    requires,
    kind: "documented",
    source: { url, title: `Next.js ${major} documented requirements`, accessedAt },
    id: `javascript-compatibility.next.documented.${major}`,
  };
}

interface Packument {
  versions?: Record<
    string,
    {
      version?: string;
      engines?: { node?: string };
      peerDependencies?: Record<string, string>;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    }
  >;
}

export function parseNextManifests(body: string, accessedAt: string): CompatibilityRow[] {
  const packument = JSON.parse(body) as Packument;
  if (!packument.versions || typeof packument.versions !== "object") throw new Error("Missing Next.js versions.");
  const groups = new Map<string, { versions: string[]; requires: CompatibilityRequirement[] }>();
  for (const [version, manifest] of Object.entries(packument.versions)) {
    const match = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version);
    if (!match) continue;
    const major = Number(match[1]);
    if (major < 13 || major > 16) continue;
    const node = manifest.engines?.node;
    if (!node) continue;
    const requires: CompatibilityRequirement[] = [{ purl: NODE, vers: nodeEnginesVers(node) }];
    for (const peer of [
      [REACT, "react"],
      [REACT_DOM, "react-dom"],
    ] as const) {
      const range = manifest.peerDependencies?.[peer[1]];
      if (range && !manifest.peerDependenciesMeta?.[peer[1]]?.optional)
        requires.push({ purl: peer[0], vers: npmRange(range) });
    }
    const key = JSON.stringify(requires.map(({ purl, vers }) => [purl, vers]));
    const group = groups.get(key) ?? { versions: [], requires };
    group.versions.push(version);
    groups.set(key, group);
  }
  const compare = versionScheme("npm").compare;
  return [...groups.values()].map(({ versions, requires }) => ({
    subject: "pkg:npm/next",
    subjectVers: formatVers(parseVers(`vers:npm/${[...new Set(versions)].sort(compare).join("|")}`)),
    requires,
    kind: "declared",
    source: { url: NEXT_PACKUMENT_URL, title: "Next.js npm manifest metadata", accessedAt },
  }));
}

export function sortCompatibilityRows(rows: readonly CompatibilityRow[]): CompatibilityRow[] {
  return [...rows].sort((left, right) => {
    const a = `${left.subject}\n${left.kind}\n${left.subjectVers}\n${JSON.stringify(left.requires)}`;
    const b = `${right.subject}\n${right.kind}\n${right.subjectVers}\n${JSON.stringify(right.requires)}`;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export function javascriptCompatibilityImporter(): CompatibilityImporter {
  return {
    format: "compatibility",
    id: "javascript-compatibility",
    ecosystem: "javascript-compatibility",
    description:
      "Joint Angular Node.js, TypeScript and RxJS compatibility rows plus release-scoped Next.js documented and declared minima.",
    async import(context: ImporterContext) {
      await readJavascriptCompatibilitySelection();
      const accessedAt = isoDate(context.now);
      const [angular, next13, next14, next15, next16, nextManifest] = await Promise.all([
        context.fetchText(ANGULAR_VERSIONS_URL, { accept: "text/html" }),
        context.fetchText(NEXT_DOCS[13], { accept: "text/html" }),
        context.fetchText(NEXT_DOCS[14], { accept: "text/html" }),
        context.fetchText(NEXT_DOCS[15], { accept: "text/html" }),
        context.fetchText(NEXT_DOCS[16], { accept: "text/html" }),
        context.fetchText(NEXT_PACKUMENT_URL),
      ]);
      const notes: string[] = [];
      const angularRows = parseAngularVersions(angular, accessedAt);
      if (!angularRows.length)
        throw new Error("Angular versions page did not contain the expected compatibility table.");
      const documentedNext = [
        parseNextDocumentation(next13, 13, accessedAt),
        parseNextDocumentation(next14, 14, accessedAt),
        parseNextDocumentation(next15, 15, accessedAt),
        parseNextDocumentation(next16, 16, accessedAt),
      ];
      for (const [index, row] of documentedNext.entries()) {
        if (!row) notes.push(`Next.js ${[13, 14, 15, 16][index]} documentation did not state a Node.js minimum.`);
      }
      const rows = sortCompatibilityRows([
        ...angularRows,
        ...documentedNext.filter((row): row is CompatibilityRow => row !== undefined),
        ...parseNextManifests(nextManifest, accessedAt),
      ]);
      const table: CompatibilityTable = {
        $schema: COMPAT_SCHEMA,
        schemaVersion: "ebb.compat.v1",
        rows,
      };
      return { table, notes };
    },
  };
}
