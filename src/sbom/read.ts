import { EbbError } from "../errors.js";
import type { EolPrediction } from "../predict.js";
import { type DetectedSbom, type SbomFamily, detectSbom } from "./detect.js";
import { type JsonRecord, isRecord, records, spdxHasType } from "./model.js";
import { predictionFromProperty, predictionFromStatement, predictionProfile } from "./predictions.js";
import { spdxPackageIdentity } from "./spdx.js";

/** One software component found in an SBOM, with the exact JSON locations of its identity. */
export interface SbomComponent {
  /** Component name, when the document gives one. */
  readonly name?: string;
  /** Declared Package URL, exactly as written in the document. */
  readonly purl?: string;
  /** Declared version, exactly as written in the document. A version inside `purl` is not copied here. */
  readonly version?: string;
  /** Component identifier: CycloneDX `bom-ref`, SPDX 2.3 `SPDXID` or SPDX 3 `spdxId`. */
  readonly id?: string;
  /** RFC 6901 JSON Pointer to the component object. The empty string is the whole document. */
  readonly pointer: string;
  /** JSON Pointer to the string that holds `purl`. */
  readonly purlPointer?: string;
  /** JSON Pointer to the string that holds `version`. */
  readonly versionPointer?: string;
  /** Ebb lifecycle predictions already stored in the document for this component. */
  readonly predictions: readonly EolPrediction[];
}

export interface SbomReadResult {
  /** `cyclonedx`, `spdx2` (SPDX 2.3) or `spdx3` (SPDX 3.0 JSON-LD). */
  readonly format: SbomFamily;
  /** CycloneDX `specVersion`, `SPDX-2.3`, or the SPDX 3 context version. */
  readonly specVersion: string;
  /** Components in document order. Components without a Package URL are included. */
  readonly components: readonly SbomComponent[];
}

export interface ReadSbomOptions {
  /** Require a family instead of accepting any supported one. */
  readonly format?: "cyclonedx" | "spdx";
}

/** Encode path segments as an RFC 6901 JSON Pointer. */
function pointer(path: readonly (string | number)[]): string {
  return path.map((segment) => `/${String(segment).replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function located(base: (string | number)[], extra: Record<string, string | undefined>): SbomComponent {
  const found: Record<string, string> = {};
  for (const [key, value] of Object.entries(extra)) if (value !== undefined) found[key] = value;
  return { pointer: pointer(base), predictions: [], ...found };
}

function cycloneDxComponents(document: JsonRecord): SbomComponent[] {
  const queue: { node: JsonRecord; path: (string | number)[] }[] = [];
  if (isRecord(document.metadata) && isRecord(document.metadata.component)) {
    queue.push({ node: document.metadata.component, path: ["metadata", "component"] });
  }
  records(document.components, "components").forEach((node, index) =>
    queue.push({ node, path: ["components", index] }),
  );

  const found: SbomComponent[] = [];
  for (let at = 0; at < queue.length; at++) {
    const { node, path } = queue[at]!;
    const predictions = records(node.properties, "properties")
      .filter((property) => property.name === predictionProfile)
      .flatMap((property) => predictionFromProperty(property.value) ?? []);
    const purl = text(node.purl);
    const version = text(node.version);
    found.push({
      ...located(path, {
        name: text(node.name),
        id: text(node["bom-ref"]),
        purl,
        version,
        purlPointer: purl === undefined ? undefined : pointer([...path, "purl"]),
        versionPointer: version === undefined ? undefined : pointer([...path, "version"]),
      }),
      predictions,
    });
    records(node.components, "components").forEach((child, index) =>
      queue.push({ node: child, path: [...path, "components", index] }),
    );
    if (isRecord(node.pedigree)) {
      for (const key of ["ancestors", "descendants", "variants"]) {
        records(node.pedigree[key], `pedigree.${key}`).forEach((child, index) =>
          queue.push({ node: child, path: [...path, "pedigree", key, index] }),
        );
      }
    }
  }
  return found;
}

function spdxComponent(
  node: JsonRecord,
  path: (string | number)[],
  spdx3: boolean,
  predictions: EolPrediction[],
): SbomComponent {
  const identity = spdxPackageIdentity(node, spdx3);
  const purl = text(identity.purl);
  const version = text(identity.version);
  return {
    ...located(path, {
      name: text(node.name),
      id: text(spdx3 ? node.spdxId : node.SPDXID),
      purl,
      version,
      purlPointer: purl === undefined ? undefined : pointer([...path, ...identity.purlPath]),
      versionPointer: version === undefined ? undefined : pointer([...path, ...identity.versionPath]),
    }),
    predictions,
  };
}

function spdx3Components(document: JsonRecord): SbomComponent[] {
  const compact = document["@graph"] === undefined;
  const graph = compact ? [document] : records(document["@graph"], "@graph");
  const stored = new Map<string, EolPrediction[]>();
  for (const node of graph) {
    if (node.type !== "Annotation" || typeof node.subject !== "string") continue;
    const prediction = predictionFromStatement(node.statement);
    if (prediction) stored.set(node.subject, [...(stored.get(node.subject) ?? []), prediction]);
  }
  const found: SbomComponent[] = [];
  graph.forEach((node, index) => {
    if (!spdxHasType(node, "software_Package")) return;
    const id = text(node.spdxId);
    found.push(spdxComponent(node, compact ? [] : ["@graph", index], true, (id && stored.get(id)) || []));
  });
  return found;
}

function spdx2Components(document: JsonRecord): SbomComponent[] {
  return records(document.packages, "packages").map((node, index) =>
    spdxComponent(
      node,
      ["packages", index],
      false,
      records(node.annotations, "annotations").flatMap(
        (annotation) => predictionFromStatement(annotation.comment) ?? [],
      ),
    ),
  );
}

function parseDocument(input: unknown): JsonRecord {
  let value = input;
  if (input instanceof Uint8Array) value = new TextDecoder().decode(input);
  if (typeof value === "string") {
    const trimmed = value.trimStart();
    if (trimmed.startsWith("<")) {
      throw new EbbError("data-unavailable", "SBOM XML is not supported. Convert it to JSON first.");
    }
    if (/^SPDXVersion:/u.test(trimmed)) {
      throw new EbbError("data-unavailable", "SPDX tag-value is not supported. Convert it to JSON first.");
    }
    try {
      value = JSON.parse(trimmed);
    } catch {
      throw new EbbError("data-unavailable", "Expected a JSON SBOM document.");
    }
  }
  if (!isRecord(value)) throw new EbbError("data-unavailable", "Expected a JSON SBOM object.");
  return value;
}

/**
 * Read the components of a CycloneDX 1.3–1.7 JSON, SPDX 2.3 JSON or SPDX 3.0 JSON-LD SBOM.
 * Accepts a parsed object, or JSON text. XML and SPDX tag-value are rejected.
 * The input is never changed.
 */
export function readSbom(input: unknown, options: ReadSbomOptions = {}): SbomReadResult {
  const document = parseDocument(input);
  const detected: DetectedSbom | undefined = detectSbom(document);
  const wanted = options.format;
  if (!detected || (wanted && (wanted === "cyclonedx") !== (detected.family === "cyclonedx"))) {
    throw new EbbError(
      "data-unavailable",
      "Expected CycloneDX 1.3–1.7 JSON, SPDX 2.3 JSON, or SPDX 3.0 JSON-LD matching the requested format.",
    );
  }
  const components =
    detected.family === "cyclonedx"
      ? cycloneDxComponents(document)
      : detected.family === "spdx2"
        ? spdx2Components(document)
        : spdx3Components(document);
  return { format: detected.family, specVersion: detected.specVersion, components };
}
