import { unpatchedAfterEol } from "../../src/data-update/unpatched.js";
import { checkRuntimeSupport, type RuntimeSupport } from "../../src/data-update/runtime-support.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

import type { ReleaseLogEntry } from "../../src/data-release-log.js";
import { isComponentRule, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { registeredRuleAlias } from "../../src/purl-alias.js";
import { visibleUnmaintained, type UnmaintainedEvidence } from "../../src/data-update/unmaintained.js";
import { releaseLineFromVers } from "../../src/rule-versions.js";
import { comparisonPages, supportRules } from "./comparisons.js";
import type { ComponentRecord } from "./components.js";
import type { ExplorerData } from "./explorer.js";
import type { ReleaseLineRecord } from "./lines.js";
import { readinessPages } from "./readiness.js";
import { siteReleaseRecords } from "./releases.js";
import { routeAliases } from "./routes.js";
import type { RuleRecord } from "./rules.js";
import { deadlineMonths, releaseTimeline } from "./timeline.js";
import { compileSiteDataSchema } from "./validate.js";
import { versionPickerPage } from "./version-picker.js";

type SiteRecord = ComponentRecord | ReleaseLineRecord | RuleRecord;

interface Claim {
  id: string;
  title: string;
  url: string;
}

function sourcesOf(rule: RuleRecord | undefined): Claim[] {
  return (rule?.sources ?? []).map((source, index) => ({
    id: `source-${index + 1}`,
    title: source.title,
    url: source.url,
  }));
}

function runtimeClaims(row: RuntimeSupport | undefined, day: string) {
  const result = checkRuntimeSupport(row, day);
  if (!result.runtimeSupport) return {};
  const { latest, runtime, source, constraint, lines, history } = result.runtimeSupport;
  const claims: Claim[] = [
    {
      id: "registry",
      title:
        latest +
        " · " +
        runtime +
        " · " +
        (constraint ?? "undeclared") +
        " · " +
        result.runtimeStatus +
        " (" +
        source.accessedAt +
        ")",
      url: source.url,
    },
  ];
  if (history) claims.push({ id: "history", title: "Runtime releases (" + history.accessedAt + ")", url: history.url });
  for (const line of lines ?? [])
    claims.push({
      id: line.ruleId,
      title: line.version + " · " + line.vers + " · end of life " + line.deadline,
      url: line.source.url,
    });
  return { result, claims };
}

function maintenanceClaims(observations: readonly UnmaintainedEvidence[], asOf: string): Claim[] | undefined {
  return visibleUnmaintained(observations, asOf).unmaintainedEvidence?.map((item, index) => {
    const description =
      item.kind === "publication-inactive"
        ? `Publication inactivity (low confidence, ${item.thresholdDays}-day threshold, last published ${item.lastPublishedAt})`
        : item.kind === "repository-archived"
          ? "Source repository archived"
          : "Registry declares the package abandoned";
    return {
      id: `unmaintained-${index + 1}`,
      title: `${description}, observed ${item.observedAt} · ${item.source.title}`,
      url: item.source.url,
    };
  });
}

function ruleLink(rule: RuleRecord): Claim {
  return { id: rule.id, title: rule.id, url: `/ebb/rules/${rule.slug}/` };
}

function monthPrecision(rule: RegistryV2Rule | undefined): string | undefined {
  return rule?.endOfLifeMonth;
}

function displayedDate(date: string | null | undefined, rule: RegistryV2Rule | undefined) {
  const month = monthPrecision(rule);
  if (month !== undefined) return { deadline: month, precision: "month" };
  if (date) return { deadline: date, precision: "day" };
  return { deadline: null, precision: "No published date" };
}

function uniqueLabels<T extends { title: string; summary: string; id: string }>(records: T[]): T[] {
  const titles = new Map<string, number>();
  const summaries = new Map<string, number>();
  for (const record of records) {
    titles.set(record.title, (titles.get(record.title) ?? 0) + 1);
    summaries.set(record.summary, (summaries.get(record.summary) ?? 0) + 1);
  }
  return records.map((record) => ({
    ...record,
    title: titles.get(record.title) === 1 ? record.title : `${record.title} (${record.id})`,
    summary: summaries.get(record.summary) === 1 ? record.summary : `Lifecycle evidence for ${record.id}.`,
  }));
}

export async function writeSitePages(options: {
  from: string;
  out: string;
  version: string;
  rules: readonly RegistryV2Rule[];
  registries?: readonly RegistryV2[] | undefined;
  packageMaintenance?:
    | { version: string; runtimeSupport?: RuntimeSupport[]; observations: NonNullable<RegistryV2["unmaintained"]> }
    | undefined;
  asOf?: string | undefined;
  releaseLog?: readonly ReleaseLogEntry[] | undefined;
}): Promise<void> {
  const { from, out, version, rules, asOf = version.split(".").slice(0, 3).join("-") } = options;
  const observations = new Map<string, UnmaintainedEvidence[]>();
  const runtimes = new Map(options.packageMaintenance?.runtimeSupport?.map((row) => [row.purl, row]));
  for (const registry of options.registries ?? []) {
    for (const row of registry.runtimeSupport ?? []) runtimes.set(row.purl, row);
    for (const { purl, evidence } of registry.unmaintained ?? []) {
      const items = observations.get(purl) ?? [];
      items.push(...evidence);
      observations.set(purl, items);
    }
  }
  const evidenceFor = (purl: string) =>
    observations.get(purl) ?? observations.get(registeredRuleAlias(purl) ?? "") ?? [];
  const fromPackage = new Map(options.packageMaintenance?.observations.map(({ purl, evidence }) => [purl, evidence]));
  const packageClaims = (purl: string) =>
    maintenanceClaims(fromPackage.get(purl) ?? [], asOf)?.map((claim) => ({
      ...claim,
      title: "Ebb " + options.packageMaintenance!.version + " package · " + claim.title,
    }));
  const validate = await compileSiteDataSchema();

  async function readCollection<T extends SiteRecord>(name: string): Promise<T[]> {
    const doc: unknown = JSON.parse(await readFile(join(from, `${name}.json`), "utf8"));
    if (
      !validate(doc) ||
      typeof doc !== "object" ||
      doc === null ||
      !("dataVersion" in doc) ||
      doc.dataVersion !== version ||
      !("records" in doc) ||
      !Array.isArray(doc.records)
    ) {
      throw new Error(`Invalid site collection ${name} for release ${version}: ${JSON.stringify(validate.errors)}`);
    }
    return doc.records;
  }

  const [components, lines, ruleRecords] = await Promise.all([
    readCollection<ComponentRecord>("components"),
    readCollection<ReleaseLineRecord>("lines"),
    readCollection<RuleRecord>("rules"),
  ]);
  const redirects = JSON.parse(await readFile(join(from, "redirects.json"), "utf8")) as Record<string, string>;
  const aliases = routeAliases({ products: components, "release-lines": lines, rules: ruleRecords }, redirects);
  const recordsById = new Map(ruleRecords.map((rule) => [rule.id, rule]));
  const rulesById = new Map(rules.map((rule) => [rule.id, rule]));
  const componentsBySlug = new Map(components.map((component) => [component.slug, component]));

  const releaseLines = lines.map((line) => {
    const component = componentsBySlug.get(line.links.component);
    if (!component) throw new Error(`Missing product for release line ${line.id}.`);
    const rule = line.ruleId ? recordsById.get(line.ruleId) : undefined;
    if (line.ruleId && !rule) throw new Error(`Missing rule ${line.ruleId} from release line ${line.id}.`);
    const rawRule = rulesById.get(line.ruleId);
    const date = displayedDate(line.endDate, rawRule);
    const osv =
      rawRule && line.status === "ended" && line.vers === rawRule.vers && line.endDate === rawRule.deadline
        ? unpatchedAfterEol(rawRule, asOf)
        : undefined;
    const eligible = component.rules.flatMap((id) => {
      const record = rulesById.get(id);
      return record === undefined ? [] : [record];
    });
    const { standard, extended } = supportRules(line.vers, eligible);
    const supportDate = (records: readonly RegistryV2Rule[]) =>
      [...new Set(records.flatMap((record) => displayedDate(record.deadline, record).deadline ?? []))]
        .sort()
        .join(", ") || "No published date";
    const supportClaims = (records: readonly RegistryV2Rule[]) =>
      records.flatMap((record) => {
        const source = recordsById.get(record.id);
        return source === undefined
          ? []
          : [ruleLink(source), ...sourcesOf(source).map((claim) => ({ ...claim, id: `${record.id}-${claim.id}` }))];
      });
    const replacement =
      rawRule?.replacement ??
      rawRule?.replacements?.map(({ name, purl, vers }) => [name, purl, vers].filter(Boolean).join(" ")).join("; ");
    return {
      id: line.id,
      slug: line.slug,
      aliases: aliases.get(line.slug),
      title: line.title,
      summary: line.summary,
      status: line.status,
      line: line.line,
      vers: line.vers,
      purl: component.purl,
      product: component.id,
      dataVersion: version,
      ...date,
      event: rawRule?.event ?? "No published event",
      lifecycleDate: date.deadline ?? "No published date",
      standardSupport: supportDate(standard),
      extendedSupport: supportDate(extended),
      replacement: replacement || "No published replacement",
      ruleId: line.ruleId || null,
      ...(osv && { unpatchedCount: osv.count, osvObservedAt: osv.observedAt, osvSource: osv.source }),
      claims: {
        ...(osv && { unpatchedCount: osv.advisories.map(({ id, url }) => ({ id, title: id, url })) }),
        deadline: sourcesOf(rule),
        ruleId: rule ? [ruleLink(rule), ...sourcesOf(rule)] : [],
        lifecycleDate: sourcesOf(rule),
        standardSupport: supportClaims(standard),
        extendedSupport: supportClaims(extended),
        replacement: replacement && rule ? [ruleLink(rule), ...sourcesOf(rule)] : [],
      },
    };
  });

  const linesBySlug = new Map(releaseLines.map((line) => [line.slug, line]));
  const comparisons: ReturnType<typeof comparisonPages> = [];
  const pickers: NonNullable<ReturnType<typeof versionPickerPage>>[] = [];
  const products = components.map((component) => {
    const componentRules = component.rules.map((id) => {
      const rule = recordsById.get(id);
      if (!rule) throw new Error(`Missing rule ${id} from product ${component.id}.`);
      return rule;
    });
    const date = component.dates.earliestDeadline;
    const first = date ? componentRules.find((rule) => rule.dates.deadline === date) : undefined;
    const productLines = component.links.lines.map((slug) => {
      const line = linesBySlug.get(slug);
      if (!line) throw new Error(`Missing release line ${slug} from product ${component.id}.`);
      return line;
    });

    const timelineLines = [...productLines].sort((a, b) => {
      const first = a.deadline ?? "9999-12-31";
      const second = b.deadline ?? "9999-12-31";
      return first === second ? (a.slug < b.slug ? -1 : 1) : first < second ? -1 : 1;
    });

    // Keep comparisons for the site's explicitly declared lines. A grouped deadline can name
    // many new lines at once, but it does not create every pair of historical comparison pages.
    const explicitLines = new Set(
      component.rules.flatMap((id) => {
        const rule = rulesById.get(id);
        if (!rule || !isComponentRule(rule) || rule.provenance.observedAt > asOf) return [];
        const line = releaseLineFromVers(rule.vers);
        return line ? [line.id] : [];
      }),
    );
    const choices = comparisonPages(
      component,
      productLines.filter(({ line }) => explicitLines.has(line)),
      version,
    );
    comparisons.push(...choices);
    const picker = versionPickerPage(
      component,
      component.rules.flatMap((id) => rulesById.get(id) ?? []),
      version,
      asOf,
    );
    if (picker) pickers.push(picker);
    const pickerUrl = picker ? `/ebb/versions/${picker.id}/` : undefined;
    const unmaintained = maintenanceClaims(evidenceFor(component.purl), asOf);
    const comparisonUrl = choices.length ? `/ebb/release-comparisons/${component.slug}/` : undefined;

    return {
      id: component.id,
      title: component.title,
      summary: component.summary,
      slug: component.slug,
      aliases: aliases.get(component.slug),
      ecosystem: component.ecosystem,
      status: component.status,
      purl: component.purl,
      dataVersion: version,
      ...displayedDate(date, first ? rulesById.get(first.id) : undefined),
      ruleCount: componentRules.length,
      releaseLines: productLines.map((line) => line.id),
      timeline: timelineLines.length > 0 ? releaseTimeline(timelineLines) : undefined,
      pickerUrl,
      comparisonUrl,
      ...(unmaintained && { unmaintained: true }),
      claims: {
        ...(unmaintained && { unmaintained }),
        deadline: sourcesOf(first),
        ruleCount: componentRules.map(ruleLink),
        ...(pickerUrl && { pickerUrl: [{ id: component.id, title: "Choose a version", url: pickerUrl }] }),
        comparisonUrl: comparisonUrl ? [{ id: component.id, title: "Compare release lines", url: comparisonUrl }] : [],
        timeline: timelineLines.flatMap((line) => {
          const reference = {
            id: `line-${line.slug}`,
            title: `${line.line} release line`,
            url: `/ebb/release-lines/${line.slug}/`,
          };
          const rule = line.ruleId ? recordsById.get(line.ruleId) : undefined;
          return rule
            ? [reference, { ...ruleLink(rule), id: `rule-${line.slug}`, title: `${line.line} lifecycle rule` }]
            : [reference];
        }),
      },
    };
  });

  const rulePages = ruleRecords.map((record) => {
    const rule = rulesById.get(record.id);
    const component = componentsBySlug.get(record.links.component);
    if (!rule || !component) throw new Error(`Missing signed rule or product for ${record.id}.`);
    const support = runtimeClaims(rule.runtimeSupport ?? runtimes.get(rule.purl), asOf);
    const { provenance } = rule;
    const unmaintained =
      maintenanceClaims([...evidenceFor(rule.purl), ...(rule.unmaintainedEvidence ?? [])], asOf) ??
      packageClaims(rule.purl);
    return {
      id: record.id,
      slug: record.slug,
      aliases: aliases.get(record.slug),
      title: record.title,
      summary: record.summary,
      status: rule.event,
      purl: rule.purl,
      vers: record.affectedRange,
      product: component.id,
      dataVersion: version,
      ...displayedDate(record.dates.deadline, rule),
      announced: record.dates.announced,
      observedAt: provenance.observedAt,
      reviewedAt: provenance.reviewedAt,
      reviewDue: record.reviewDue,
      checks: record.checks?.map(({ check, result, at, tool }) => `${check}: ${result} (${at}, ${tool})`),
      reviewers: provenance.reviewers?.length ? provenance.reviewers : [provenance.reviewer],
      method: provenance.method,
      importer: provenance.importer,
      replacement: record.replacement,
      replacements: rule.replacements?.map(({ name, purl, kind, vers, note }) =>
        [`${name} (${kind})`, purl, vers, note].filter(Boolean).join(" · "),
      ),
      requires: rule.requires && Object.entries(rule.requires).map(([runtime, minimum]) => `${runtime} ≥ ${minimum}`),
      apiUrl: record.links.apiUrl,
      ...(unmaintained && { unmaintained: true }),
      ...support.result,
      claims: {
        status: sourcesOf(record),
        ...(support.claims && { runtimeStatus: support.claims }),
        ...(unmaintained && { unmaintained }),
      },
    };
  });

  const months = deadlineMonths({
    asOf,
    version,
    rules,
    ruleSlugs: new Map(rulePages.map(({ id, slug }) => [id, slug])),
  });
  const releases = siteReleaseRecords(options.releaseLog ?? [], version, rules);
  const explorer: ExplorerData = {
    dataVersion: version,
    rules: rulePages.map(({ id, slug, purl, vers, status, deadline, claims }) => {
      const rule = rulesById.get(id);
      return {
        id,
        slug,
        purl,
        vers,
        event: status,
        deadline,
        source: claims.status[0]?.url ?? "",
        versionRule: rule === undefined || isComponentRule(rule),
      };
    }),
  };

  await mkdir(out, { recursive: true });
  await Promise.all([
    writeFile(join(out, "version-picker.json"), `${JSON.stringify(pickers)}\n`),
    writeFile(join(out, "readiness.json"), `${JSON.stringify(readinessPages(releaseLines, rules, version, asOf))}\n`),
    writeFile(join(out, "products.json"), `${JSON.stringify(uniqueLabels(products), null, 2)}\n`),
    writeFile(join(out, "release-lines.json"), `${JSON.stringify(uniqueLabels(releaseLines), null, 2)}\n`),
    build({
      entryPoints: {
        explorer: fileURLToPath(new URL("./explorer.js", import.meta.url)),
        "time-slider": fileURLToPath(new URL("./time-slider/tool.js", import.meta.url)),
        xray: fileURLToPath(new URL("./xray/tool.js", import.meta.url)),
      },
      outdir: out,
      bundle: true,
      format: "esm",
      platform: "browser",
      minify: true,
      target: "es2022",
    }),
    writeFile(join(out, "explorer.json"), `${JSON.stringify(explorer)}\n`),
    writeFile(join(out, "rules.json"), `${JSON.stringify(uniqueLabels(rulePages), null, 2)}\n`),
    writeFile(join(out, "comparisons.json"), `${JSON.stringify(uniqueLabels(comparisons))}\n`),
    writeFile(join(out, "data-releases.json"), `${JSON.stringify(releases, null, 2)}\n`),
    writeFile(join(out, "deadline-months.json"), `${JSON.stringify(months, null, 2)}\n`),
  ]);
}
