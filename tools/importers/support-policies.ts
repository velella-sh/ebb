import { isIsoDate, type LifecycleEvent } from "../../src/registry.js";
import { pageText } from "../vendor-drift/content.js";
import { isoDate } from "./canonical.js";
import { packageMetadataUrl } from "./npm.js";
import type { DraftRule, Importer } from "./types.js";

/** The three shapes of docs/spec/support-policies.md. */
export type Shape = { kind: "latest"; count: number } | { kind: "after-release" | "after-successor"; months: number };

export interface Release {
  line: number;
  date: string;
}

function addMonths(day: string, months: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  const target = date.getUTCMonth() + months;
  const last = new Date(Date.UTC(date.getUTCFullYear(), target + 1, 0)).getUTCDate();
  return isoDate(new Date(Date.UTC(date.getUTCFullYear(), target, Math.min(date.getUTCDate(), last))));
}

/** End day of each line the recorded releases decide. A missing successor line leaves the line undated. */
export function lineEnds(shape: Shape, releases: readonly Release[]): Release[] {
  const released = new Map(releases.map(({ line, date }) => [line, date]));
  return [...released]
    .sort(([left], [right]) => left - right)
    .flatMap(([line, date]) => {
      if (shape.kind === "after-release") return [{ line, date: addMonths(date, shape.months) }];
      const steps = shape.kind === "latest" ? shape.count : 1;
      for (let step = 1; step <= steps; step++) if (!released.has(line + step)) return [];
      const successor = released.get(line + steps)!;
      return [{ line, date: shape.kind === "latest" ? successor : addMonths(successor, shape.months) }];
    });
}

export interface Policy {
  product: string;
  name: string;
  /** `minor` reads 0.N release lines, `major` reads N. */
  level: "major" | "minor";
  /** First line this importer owns. Earlier lines are recorded by other importers or by hand. */
  first: number;
  shape: Shape;
  event: LifecycleEvent;
  source: { title: string; url: string };
  /** The policy sentence. When the page no longer says it, no date is derived. */
  statement: string;
  id: (line: number) => string;
}

export const rollingPolicies: readonly Policy[] = [
  {
    product: "eslint",
    name: "ESLint",
    level: "major",
    first: 9,
    shape: { kind: "after-successor", months: 6 },
    event: "end-of-life",
    source: { title: "ESLint version support", url: "https://eslint.org/version-support/" },
    statement: "six months of limited support for the previous version",
    id: (line) => `npm.package.eslint.${line}.support-policy`,
  },
  {
    product: "electron",
    name: "Electron",
    level: "major",
    first: 43,
    shape: { kind: "latest", count: 3 },
    event: "end-of-life",
    source: {
      title: "Electron version support policy",
      url: "https://raw.githubusercontent.com/electron/electron/main/docs/tutorial/electron-timelines.md",
    },
    statement: "The latest three _stable_ major versions are supported by the Electron team.",
    id: (line) => `npm.framework.electron.electron.${line}.support`,
  },
  {
    product: "react-native",
    name: "React Native",
    level: "minor",
    first: 87,
    shape: { kind: "latest", count: 3 },
    event: "end-of-support",
    source: {
      title: "React Native releases support policy",
      url: "https://raw.githubusercontent.com/reactwg/react-native-releases/main/docs/support.md",
    },
    statement: "while maintaining the previous two minors",
    id: (line) => `npm.framework.react-native.react-native.0.${line}.support`,
  },
];

export const releasesUrl = (policy: Policy): string => packageMetadataUrl(policy.product);

/** The policy a rule was derived from, recognised by its component and policy source. */
export function rollingPolicyOf(rule: { purl: string; sources: readonly { url: string }[] }): Policy | undefined {
  return rollingPolicies.find(
    (policy) => rule.purl === `pkg:npm/${policy.product}` && rule.sources.some(({ url }) => url === policy.source.url),
  );
}

/** Stable first releases of each line, from the registry's publication times. */
function registryReleases(policy: Policy, body: string): Release[] {
  const document = JSON.parse(body) as { name?: unknown; time?: Record<string, unknown> };
  if (document.name !== policy.product || !document.time) throw new Error(`Unrelated npm response: ${policy.product}`);
  const pattern = policy.level === "major" ? /^([1-9]\d*)\.0\.0$/u : /^0\.([1-9]\d*)\.0$/u;
  return Object.entries(document.time).flatMap(([version, published]) => {
    const line = pattern.exec(version)?.[1];
    const date = typeof published === "string" ? published.slice(0, 10) : "";
    return line && isIsoDate(date) ? [{ line: Number(line), date }] : [];
  });
}

export function policyRules(policy: Policy, page: string, releases: string, today: string): DraftRule[] {
  if (!pageText(page).replace(/\s+/gu, " ").includes(policy.statement)) return [];
  const { product, name, level, event, source, shape } = policy;
  return lineEnds(shape, registryReleases(policy, releases))
    .filter(({ line }) => line >= policy.first)
    .map(({ line, date }) => {
      const label = level === "major" ? `${line}` : `0.${line}`;
      const range = level === "major" ? `>=${line}.0.0|<${line + 1}.0.0-0` : `>=0.${line}.0|<0.${line + 1}.0-0`;
      const ended = date <= today;
      return {
        id: policy.id(line),
        ecosystem: "npm",
        purl: `pkg:npm/${product}`,
        vers: `vers:npm/${range}`,
        event,
        severity: "high",
        title: `${name} ${label} ${ended ? "is no longer" : "stops being"} supported`,
        summary: `The ${name} support policy and npm publication dates put the end of ${name} ${label} support on ${date}.`,
        deadline: date,
        noSuccessor: { reason: "vendor-names-none", source: source.url },
        singleSource: {
          reason: "sole-publisher",
          note: `The ${name} maintainers publish the support policy for their package.`,
        },
        sources: [{ ...source }],
      };
    });
}

export const supportPolicies: Importer = {
  id: "support-policies",
  ecosystem: "npm",
  description: "Release lines closed by rolling support policies and npm publication dates",
  sources: rollingPolicies.map(({ source }) => source),
  async import(context) {
    const rules: DraftRule[] = [];
    const notes: string[] = [];
    const today = isoDate(context.now);
    for (const policy of rollingPolicies) {
      const page = await context.fetchText(policy.source.url);
      const drafts = policyRules(policy, page, await context.fetchText(releasesUrl(policy)), today);
      notes.push(`${policy.name}: ${drafts.length} line(s) dated from line ${policy.first}.`);
      rules.push(...drafts);
    }
    return { rules, notes };
  },
};
