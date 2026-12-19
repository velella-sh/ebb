import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import type { RegistryV2 } from "../../src/registry.js";
import { gateVersion, previousGateVersions } from "../../src/evidence-gates.js";
import type { PypiObservations } from "../importers/pypi-audit.js";
import { readMavenSelection, MAVEN_CANDIDATES } from "../importers/maven-candidates.js";
import { readPypiSelection } from "../importers/selection/pypi-top.js";
import { measurePypiInactive, selectionForPypiObservations, type PypiObservation } from "./pypi-inactive.js";
import { versContains } from "../../src/vers.js";

const reviewed = (reviewer: string | undefined) =>
  [gateVersion, ...previousGateVersions].some((version) => version === reviewer);

export const COVERAGE_PATH = "metrics/coverage/pypi-maven-full.json";
const INPUT_PATH = "metrics/coverage/pypi-maven-full-observations.json";
const FULL_PYPI_PATH = "metrics/coverage/pypi-full-observations.json.gz";
const json = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, "utf8")) as T;

interface Sample {
  pypi: {
    pin: string;
    sourceUrl: string;
    depth: number;
    base: string;
    extended: {
      date: string;
      rankStep: number;
      firstRank: number;
      lastRank: number;
      checked: number;
      findings: PypiObservation[];
      names: string[];
    };
  };
  maven: {
    pin: string;
    date: string;
    checked: number;
    requests: number;
    relocations: {
      id: string;
      purl: string;
      version: string;
      url: string;
      vers: string;
    }[];
    workflowObservation: {
      date: string;
      run: string;
      observed: number;
      drafts: number;
      captures: number;
      claimPointers: number;
    };
  };
}

export async function fullCoverage() {
  const [sample, pypi, maven, pythonRegistry, javaRegistry, audit] = await Promise.all([
    json<Sample>(INPUT_PATH),
    readPypiSelection(),
    readMavenSelection(),
    json<RegistryV2>("registry/python.json"),
    json<RegistryV2>("registry/java.json"),
    readFile(FULL_PYPI_PATH).then((bytes) => JSON.parse(gunzipSync(bytes).toString("utf8")) as PypiObservations),
  ]);
  const base = await json<PypiObservations>(sample.pypi.base);
  const extended = sample.pypi.extended;
  const sampled = extended.names.map((name, index) => ({
    name,
    rank: extended.firstRank + index * extended.rankStep,
  }));
  const byName = new Map(extended.findings.map((item) => [item.name, item]));
  const mavenCoordinates = new Set([
    ...MAVEN_CANDIDATES,
    ...[...maven.rows, ...maven.additional.rows].map((row) => row[1]),
  ]);
  if (
    base.selectionSha256 !== sample.pypi.pin ||
    extended.checked !== sampled.length ||
    sampled.at(-1)?.rank !== extended.lastRank ||
    (pypi.sha256 === sample.pypi.pin && sampled.some(({ name, rank }) => pypi.packages[rank - 1]?.name !== name)) ||
    extended.findings.some(({ name }) => !sampled.some((item) => item.name === name)) ||
    maven.sha256 !== sample.maven.pin ||
    mavenCoordinates.size !== sample.maven.checked ||
    sample.maven.workflowObservation.observed !== mavenCoordinates.size ||
    !audit.dependencyParents ||
    audit.selection?.count !== audit.observations.length
  ) {
    throw new Error("Coverage observations do not match their candidate pins.");
  }

  const original = base.observations.map(({ name }, index) => ({
    name,
    rank: index + 1,
  }));
  const auditSelection = await selectionForPypiObservations(audit);
  const auditCoverage = measurePypiInactive(auditSelection, audit.date, audit.observations, pythonRegistry);
  const depths = [5_000, 10_000, sample.pypi.depth].map((depth) => {
    const tail = sampled.filter(({ rank }) => rank <= depth);
    const selection = { ...pypi, packages: [...original, ...tail] };
    const observations = [
      ...base.observations,
      ...tail.map(({ name }) => byName.get(name) ?? { name, status: "active" }),
    ];
    const { totals, failed } = measurePypiInactive(selection, extended.date, observations, pythonRegistry, true);
    const flags =
      totals.archived.flagged +
      totals.deprecated.flagged +
      totals.quarantined.flagged +
      totals["inactive-classifier"].flagged;
    const baselineFlags = base.observations.filter(
      ({ status, evidence }) =>
        status === "archived" || status === "deprecated" || status === "quarantined" || evidence?.classifier,
    ).length;
    return {
      depth,
      checked: observations.length,
      failed: failed.length,
      totals,
      estimatedRegistryFlags: baselineFlags + (flags - baselineFlags) * extended.rankStep,
      weeklyRequestsBeforeClosure: depth * 3,
      estimatedMinutesAtFourRequestsPerSecond: Math.ceil((depth * 3) / 240),
    };
  });
  const relocationOutcomes = sample.maven.relocations.map(({ id, purl, version, url }) => {
    const existing = javaRegistry.rules.find((rule) => rule.id === id && versContains(rule.vers, version));
    return {
      id,
      purl,
      version,
      url,
      outcome: !existing ? "uncovered" : reviewed(existing.provenance.reviewer) ? "verified" : "previously-reviewed",
    };
  });
  const newCoverage = [
    ...extended.findings.flatMap(({ name, evidence }) => {
      const rule = pythonRegistry.rules.find(
        ({ purl, provenance }) => purl === `pkg:pypi/${name}` && reviewed(provenance.reviewer),
      );
      if (!evidence?.version || !rule) return [];
      return [{ id: rule.id, purl: rule.purl, version: evidence.version }];
    }),
    ...relocationOutcomes
      .filter(({ outcome }) => outcome === "verified")
      .map(({ id, purl, version }) => ({ id, purl, version })),
  ];
  return {
    pypi: {
      sourceUrl: sample.pypi.sourceUrl,
      sha256: sample.pypi.pin,
      selectedDepth: sample.pypi.depth,
      baselineDate: base.date,
      sampleDate: extended.date,
      sampleStep: extended.rankStep,
      depths,
      fullAudit: {
        ...auditCoverage,
        dependencyCandidates: Object.keys(audit.dependencyParents).length,
      },
    },
    maven: {
      sourceUrls: [maven.sourceUrl, maven.additional.sourceUrl],
      sha256: sample.maven.pin,
      date: sample.maven.date,
      selectedDepth: sample.maven.checked,
      checked: sample.maven.checked,
      weeklyRequests: sample.maven.requests,
      relocations: relocationOutcomes,
      workflowObservation: sample.maven.workflowObservation,
    },
    packedChecks: newCoverage,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await writeFile(COVERAGE_PATH, JSON.stringify(metric(await fullCoverage()), null, 2) + "\n");
}
