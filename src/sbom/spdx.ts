import {
  type Evidence,
  type JsonRecord,
  type SbomSummary,
  enrichmentRelease,
  evidenceComment,
  evidenceFor,
  isEbbReference,
  isRecord,
  isSupportDeadline,
  previousValue,
  records,
  spdxHasType,
} from "./model.js";
import type { UnmaintainedEvidence } from "../data-update/unmaintained.js";
import type { EnrichSbomOptions } from "./index.js";
import { type PredictionWrite, predictionFor } from "./predictions.js";
import { annotatePredictionSpdx2, annotateSpdx2, spdx3Annotations } from "./spdx-annotations.js";

const spdx2ReferenceType = "LocationRef-ebb-lifecycle";
const supportLevel = "endOfSupport";

function jsonLdRecords(value: unknown, key: string): JsonRecord[] {
  return isRecord(value) ? [value] : records(value, key);
}

/** The declared Package URL and version of an SPDX package, with the JSON path of each. */
export function spdxPackageIdentity(
  pkg: JsonRecord,
  spdx3: boolean,
): { purl: unknown; purlPath: (string | number)[]; version: unknown; versionPath: [string] } {
  let purl: unknown = pkg.software_packageUrl;
  let purlPath: (string | number)[] = ["software_packageUrl"];
  if (spdx3 && purl === undefined) {
    const identifiers = jsonLdRecords(pkg.externalIdentifier, "externalIdentifier");
    const index = identifiers.findIndex((id) => id.externalIdentifierType === "packageUrl");
    purl = identifiers[index]?.identifier;
    purlPath = ["externalIdentifier", ...(Array.isArray(pkg.externalIdentifier) ? [index] : []), "identifier"];
  } else if (!spdx3) {
    const refs = records(pkg.externalRefs, "externalRefs");
    const index = refs.findIndex((ref) => ref.referenceCategory === "PACKAGE-MANAGER" && ref.referenceType === "purl");
    purl = refs[index]?.referenceLocator;
    purlPath = ["externalRefs", index, "referenceLocator"];
  }
  return {
    purl,
    purlPath,
    version: spdx3 ? pkg.software_packageVersion : pkg.versionInfo,
    versionPath: [spdx3 ? "software_packageVersion" : "versionInfo"],
  };
}

function enrichPackage(
  pkg: JsonRecord,
  summary: SbomSummary,
  spdx3: boolean,
  options: EnrichSbomOptions,
): { evidence: Evidence[]; unmaintained: UnmaintainedEvidence[]; prediction: PredictionWrite } {
  const ebb = options.ebb;
  const refKey = spdx3 ? "externalRef" : "externalRefs";
  const refs = spdx3 ? jsonLdRecords(pkg[refKey], refKey) : records(pkg[refKey], refKey);
  const old = refs.filter((ref) => {
    if (spdx3) {
      const locator = Array.isArray(ref.locator) ? ref.locator[0] : ref.locator;
      return ref.type === "ExternalRef" && isEbbReference(locator, ref.comment);
    }
    return (
      ref.referenceCategory === "OTHER" &&
      ref.referenceType === spdx2ReferenceType &&
      isEbbReference(ref.referenceLocator, ref.comment)
    );
  });
  const identity = spdxPackageIdentity(pkg, spdx3);
  let cpes: unknown[] = [];
  if (identity.purl === undefined) {
    cpes = spdx3
      ? jsonLdRecords(pkg.externalIdentifier, "externalIdentifier")
          .filter((id) => id.externalIdentifierType === "cpe23")
          .map((id) => id.identifier)
      : refs
          .filter(
            (ref) =>
              ref.referenceCategory === "SECURITY" &&
              ["cpe23Type", "cpe23", "http://spdx.org/rdf/references/cpe23Type"].includes(String(ref.referenceType)),
          )
          .map((ref) => ref.referenceLocator);
  }
  const release = enrichmentRelease(identity.purl, identity.version, cpes);
  const { evidence, unmaintained } = evidenceFor(pkg, release, summary, ebb);
  const prediction = predictionFor(release, ebb !== undefined, options.predictions);
  if (!old.length && !evidence.length) return { evidence, unmaintained, prediction };

  const dateKey = spdx3 ? "validUntilTime" : "validUntilDate";
  const ownedDate = typeof pkg[dateKey] === "string" && old.some((ref) => previousValue(ref, dateKey) === pkg[dateKey]);
  const ownedSupport =
    spdx3 &&
    Array.isArray(pkg.supportLevel) &&
    pkg.supportLevel.length === 1 &&
    pkg.supportLevel[0] === supportLevel &&
    old.some((ref) => previousValue(ref, "supportLevel") === supportLevel);
  let date = ownedDate ? undefined : pkg[dateKey];
  let support = ownedSupport ? undefined : pkg.supportLevel;

  const added = evidence.map((entry) => {
    const writes = [];
    if (entry.date && isSupportDeadline(entry) && date === undefined) {
      const timestamp = `${entry.date}T00:00:00Z`;
      date = timestamp;
      writes.push(`${dateKey}=${timestamp}`);
      if (spdx3 && support === undefined) {
        support = [supportLevel];
        writes.push(`supportLevel=${supportLevel}`);
      }
    }
    const comment = evidenceComment(entry, writes);
    if (spdx3) {
      return {
        type: "ExternalRef",
        externalRefType: ["end-of-life", "scheduled-end-of-life"].includes(entry.event) ? "eolNotice" : "other",
        locator: [entry.url],
        comment,
      };
    }
    return { referenceCategory: "OTHER", referenceType: spdx2ReferenceType, referenceLocator: entry.url, comment };
  });
  if (date !== undefined) pkg[dateKey] = date;
  else if (ownedDate) delete pkg[dateKey];
  if (spdx3 && support !== undefined) pkg.supportLevel = support;
  else if (ownedSupport) delete pkg.supportLevel;
  pkg[refKey] = [...refs.filter((ref) => !old.includes(ref)), ...added];
  return { evidence, unmaintained, prediction };
}

export function enrichSpdx(
  document: JsonRecord,
  summary: SbomSummary,
  timestamp: string,
  spdx3Version: string | undefined,
  options: EnrichSbomOptions,
): void {
  if (spdx3Version === undefined) {
    for (const pkg of records(document.packages, "packages")) {
      const { evidence, unmaintained, prediction } = enrichPackage(pkg, summary, false, options);
      annotateSpdx2(pkg, evidence, unmaintained, timestamp);
      annotatePredictionSpdx2(pkg, prediction, timestamp);
    }
    return;
  }
  const { "@context": _context, ...compactNode } = document;
  const compact = document["@graph"] === undefined;
  const graph = compact ? [compactNode] : records(document["@graph"], "@graph");
  const annotations = spdx3Annotations(graph, spdx3Version, timestamp, options.predictions === true);
  for (const node of graph) {
    if (spdxHasType(node, "software_Package")) {
      const { evidence, unmaintained, prediction } = enrichPackage(node, summary, true, options);
      annotations.add(node, evidence, unmaintained, prediction);
    }
  }
  const enrichedGraph = annotations.finish();
  if (enrichedGraph) {
    if (compact) {
      // A graph keeps the compact package and its new annotation as peers in the default graph.
      for (const key of Object.keys(compactNode)) delete document[key];
    }
    document["@graph"] = enrichedGraph;
  } else if (compact) {
    Object.assign(document, compactNode);
  }
}
