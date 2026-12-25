import type { EnrichSbomOptions } from "./index.js";
import { predictionFor, predictionProfile } from "./predictions.js";
import type { PredictionWrite } from "./predictions.js";
import {
  type JsonRecord,
  type SbomLifecycle,
  type SbomRelease,
  type SbomSummary,
  enrichmentRelease,
  evidenceComment,
  evidenceFor,
  isEbbReference,
  isRecord,
  previousValue,
  profilePrefix,
  records,
  unmaintainedProfile,
} from "./model.js";

const endOfLife = "cdx:lifecycle:milestone:endOfLife";
const endOfSupport = "cdx:lifecycle:milestone:endOfSupport";
const sourceComment = "Ebb lifecycle source";
const propertyMarker = "; ebb:lifecycle:properties ";
const propertyNames = ["ruleId", "evidenceUrl", "replacement"].map((key) => profilePrefix + key);

function ownedProperties(ref: JsonRecord): JsonRecord[] {
  const comment = ref.comment;
  if (typeof comment !== "string") return [];
  const offset = comment.indexOf(propertyMarker);
  if (offset === -1) return [];
  try {
    return records(JSON.parse(comment.slice(offset + propertyMarker.length)), "owned properties").filter(
      (property) =>
        typeof property.name === "string" &&
        propertyNames.includes(property.name) &&
        typeof property.value === "string",
    );
  } catch {
    return [];
  }
}

function enrichComponent(
  component: JsonRecord,
  summary: SbomSummary,
  type: "documentation" | "evidence",
  ebb: SbomLifecycle | undefined,
  release: SbomRelease | undefined,
): void {
  const { evidence, unmaintained } = evidenceFor(component, release, summary, ebb);
  writeProperties(
    component,
    unmaintainedProfile,
    unmaintained.map((item) => JSON.stringify(item)),
  );
  const refs = records(component.externalReferences, "externalReferences");
  const profileRefs = refs.filter((ref) => ref.type === type);
  const old = profileRefs.filter((ref) => isEbbReference(ref.url, ref.comment));
  const retainedRefs = refs.filter(
    (ref) => !old.includes(ref) && !(profileRefs.includes(ref) && ref.comment === sourceComment),
  );
  if (!evidence.length && retainedRefs.length === refs.length) return;

  const properties = [...records(component.properties, "properties")];
  for (const ref of old) {
    const previous = [
      ...[endOfLife, endOfSupport].map((name) => ({ name, value: previousValue(ref, name) })),
      ...ownedProperties(ref),
    ];
    for (const { name, value } of previous) {
      const index = properties.findIndex(
        (property) => value !== undefined && property.name === name && property.value === value,
      );
      if (index !== -1) properties.splice(index, 1);
    }
  }

  const added = evidence.map((entry) => {
    const name =
      entry.event === "end-of-support"
        ? endOfSupport
        : entry.event === "end-of-life" || entry.event === "scheduled-end-of-life"
          ? endOfLife
          : undefined;
    const writes = [];
    if (name && entry.date && !properties.some((property) => property.name === name)) {
      properties.push({ name, value: entry.date });
      writes.push(`${name}=${entry.date}`);
    }
    const profile = [
      { name: `${profilePrefix}ruleId`, value: entry.ruleId },
      ...entry.evidenceUrls.map((url) => ({
        name: `${profilePrefix}evidenceUrl`,
        value: JSON.stringify({ ruleId: entry.ruleId, url }),
      })),
    ];
    if (entry.replacement) {
      profile.push({
        name: `${profilePrefix}replacement`,
        value: JSON.stringify({ ruleId: entry.ruleId, ...entry.replacement }),
      });
    }
    const owned = profile.filter(
      ({ name, value }) => !properties.some((property) => property.name === name && property.value === value),
    );
    properties.push(...owned);
    const ownership = owned.length ? propertyMarker + JSON.stringify(owned) : "";
    return { type, url: entry.url, comment: evidenceComment(entry, writes) + ownership };
  });

  if (properties.length || component.properties !== undefined) component.properties = properties;
  const knownUrls = new Set([...retainedRefs, ...added].filter((ref) => ref.type === type).map((ref) => ref.url));
  const sources = [...new Set(evidence.flatMap((entry) => entry.evidenceUrls))]
    .filter((url) => !knownUrls.has(url))
    .map((url) => ({ type, url, comment: sourceComment }));
  component.externalReferences = [...retainedRefs, ...added, ...sources];
}

/** Replace every property of one Ebb-owned name, leaving the component untouched when there is nothing to do. */
function writeProperties(component: JsonRecord, name: string, values: string[]): void {
  const properties = records(component.properties, "properties");
  const retained = properties.filter((property) => property.name !== name);
  if (retained.length === properties.length && !values.length) return;
  component.properties = [...retained, ...values.map((value) => ({ name, value }))];
}

function writePrediction(component: JsonRecord, prediction: PredictionWrite): void {
  if (prediction === undefined) return;
  writeProperties(component, predictionProfile, prediction ? [JSON.stringify(prediction)] : []);
}

export function enrichCycloneDx(document: JsonRecord, summary: SbomSummary, options: EnrichSbomOptions): void {
  const ebb = options.ebb;
  const type = document.specVersion === "1.3" || document.specVersion === "1.4" ? "documentation" : "evidence";
  const components = [...records(document.components, "components")];
  if (isRecord(document.metadata) && isRecord(document.metadata.component))
    components.unshift(document.metadata.component);

  for (const component of components) {
    const release = enrichmentRelease(component.purl, component.version, [component.cpe]);
    enrichComponent(component, summary, type, ebb, release);
    writePrediction(component, predictionFor(release, ebb !== undefined, options.predictions));
    for (const child of records(component.components, "components")) components.push(child);
    if (isRecord(component.pedigree)) {
      for (const key of ["ancestors", "descendants", "variants"]) {
        for (const child of records(component.pedigree[key], `pedigree.${key}`)) components.push(child);
      }
    }
  }
}
