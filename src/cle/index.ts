import { CLE_SCHEMA } from "../export/cle.js";
import {
  type LifecycleDocumentIssue,
  type LifecycleDocumentRead,
  type ReadLifecycleDocumentOptions,
  type SkippedLifecycleStatement,
  LifecycleDocumentError,
  componentIdentity,
  draftRule,
  finishRead,
  isRecord,
  isUtcTimestamp,
  parseJsonInput,
  pointerOf,
  readerOptions,
} from "../lifecycle-docs.js";
import type { RegistryV2Rule } from "../registry.js";

export {
  type LifecycleDocumentIssue,
  type LifecycleDocumentRead,
  type ReadLifecycleDocumentOptions,
  type SkippedLifecycleStatement,
  LifecycleDocumentError,
};

/** The result of {@link readCle}. */
export interface CleRead extends LifecycleDocumentRead {
  readonly format: "cle";
  /** URL of the next page of newer events. The reader never fetches it. */
  readonly next?: string;
  /** URL of the index of all pages. */
  readonly index?: string;
}

const SCHEMA_IDS = [CLE_SCHEMA, "https://ecma-tc54.github.io/ECMA-428/cle.v1.0.0.schema.json"];

/** Required and allowed properties per event type, from the CLE 1.0.0 schema. */
const SHAPES: Record<string, { required: string[]; allowed: string[] }> = {
  released: { required: ["version"], allowed: ["version", "license"] },
  endOfDevelopment: { required: ["versions", "supportId"], allowed: ["versions", "supportId"] },
  endOfSupport: { required: ["versions", "supportId"], allowed: ["versions", "supportId"] },
  endOfLife: { required: ["versions"], allowed: ["versions"] },
  endOfDistribution: { required: ["versions"], allowed: ["versions"] },
  endOfMarketing: { required: ["versions"], allowed: ["versions"] },
  supersededBy: { required: ["supersededByVersion"], allowed: ["supersededByVersion", "versions"] },
  componentRenamed: { required: ["identifiers"], allowed: ["identifiers", "description", "references"] },
  withdrawn: { required: ["eventId"], allowed: ["eventId", "references", "reason"] },
};
const BASE = ["id", "type", "effective", "published"];

type Problem = (pointer: string, message: string) => void;

function objectKeys(value: Record<string, unknown>, allowed: readonly string[], base: string, problem: Problem) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key))
      problem(pointerOf(...(base ? [base] : []), key).replace(/^\/\//u, "/"), `unknown property "${key}"`);
  }
}

function checkUrls(value: unknown, pointer: string, problem: Problem, what: string) {
  if (!Array.isArray(value) || value.length === 0) return problem(pointer, `${what} must be a non-empty array`);
  value.forEach((item, index) => {
    if (typeof item !== "string" || !URL.canParse(item)) problem(`${pointer}/${index}`, `${what} must hold URLs`);
  });
  if (new Set(value).size !== value.length) problem(pointer, `${what} must not repeat a value`);
}

interface ParsedEvent {
  index: number;
  id: number;
  type: string;
  effective: string;
  record: Record<string, unknown>;
}

function validateDocument(
  doc: unknown,
  problem: Problem,
): { events: ParsedEvent[]; support: Map<string, string | undefined> } {
  const events: ParsedEvent[] = [];
  const support = new Map<string, string | undefined>();
  if (!isRecord(doc)) {
    problem("", "the document must be a JSON object");
    return { events, support };
  }
  const top = ["$schema", "identifier", "updatedAt", "events", "definitions", "index", "next"];
  for (const key of Object.keys(doc)) if (!top.includes(key)) problem(pointerOf(key), `unknown property "${key}"`);
  for (const key of ["$schema", "identifier", "updatedAt", "events"]) {
    if (doc[key] === undefined) problem(pointerOf(key), `required property "${key}" is missing`);
  }
  if (doc.$schema !== undefined && (typeof doc.$schema !== "string" || !SCHEMA_IDS.includes(doc.$schema))) {
    problem("/$schema", `must be the CLE 1.0.0 schema URL ${CLE_SCHEMA}`);
  }
  if (doc.updatedAt !== undefined && !isUtcTimestamp(doc.updatedAt))
    problem("/updatedAt", "must be a UTC timestamp ending in Z");
  for (const key of ["index", "next"] as const) {
    const value = doc[key];
    if (value !== undefined && (typeof value !== "string" || !URL.canParse(value)))
      problem(pointerOf(key), "must be a URL");
  }
  if (doc.identifier !== undefined) {
    const ids = typeof doc.identifier === "string" ? [doc.identifier] : doc.identifier;
    if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string")) {
      problem("/identifier", "must be a Package URL string or a non-empty array of them");
    } else {
      ids.forEach((id: string, index) => {
        if (!componentIdentity(id)) {
          problem(
            typeof doc.identifier === "string" ? "/identifier" : `/identifier/${index}`,
            `"${id}" is not a valid Package URL`,
          );
        }
      });
      if (new Set(ids).size !== ids.length) problem("/identifier", "must not repeat an identifier");
    }
  }
  if (doc.definitions !== undefined) {
    if (!isRecord(doc.definitions)) problem("/definitions", "must be an object");
    else {
      objectKeys(doc.definitions, ["support"], "/definitions", problem);
      const list = doc.definitions.support;
      if (list !== undefined) {
        if (!Array.isArray(list) || list.length === 0) problem("/definitions/support", "must be a non-empty array");
        else {
          list.forEach((item: unknown, index) => {
            const at = `/definitions/support/${index}`;
            if (!isRecord(item) || typeof item.id !== "string" || typeof item.description !== "string") {
              return problem(at, 'each support policy needs a string "id" and "description"');
            }
            objectKeys(item, ["id", "description", "url"], at, problem);
            if (item.url !== undefined && (typeof item.url !== "string" || !URL.canParse(item.url)))
              problem(`${at}/url`, "must be a URL");
            if (support.has(item.id)) problem(`${at}/id`, `support policy "${item.id}" is defined twice`);
            support.set(item.id, typeof item.url === "string" ? item.url : undefined);
          });
        }
      }
    }
  }
  if (!Array.isArray(doc.events) || doc.events.length === 0) {
    if (doc.events !== undefined) problem("/events", "must be a non-empty array");
    return { events, support };
  }
  let previous = Infinity;
  doc.events.forEach((raw: unknown, index) => {
    const at = `/events/${index}`;
    if (!isRecord(raw)) return problem(at, "each event must be an object");
    const type = raw.type;
    const shape = typeof type === "string" ? SHAPES[type] : undefined;
    if (!shape) return problem(`${at}/type`, `must be one of ${Object.keys(SHAPES).join(", ")}`);
    const before = events.length;
    for (const key of [...BASE, ...shape.required]) {
      if (raw[key] === undefined) problem(`${at}/${key}`, `required property "${key}" is missing for ${type}`);
    }
    for (const key of Object.keys(raw)) {
      if (![...BASE, ...shape.allowed].includes(key))
        problem(`${at}/${key}`, `property "${key}" is not allowed on ${type}`);
    }
    const id = raw.id;
    if (raw.id !== undefined && (!Number.isInteger(id) || (id as number) < 1))
      problem(`${at}/id`, "must be an integer of at least 1");
    else if (typeof id === "number") {
      if (id >= previous) problem(`${at}/id`, "events must be ordered by id, highest first, without repeats");
      previous = id;
    }
    for (const key of ["effective", "published"]) {
      if (raw[key] !== undefined && !isUtcTimestamp(raw[key]))
        problem(`${at}/${key}`, "must be a UTC timestamp ending in Z");
    }
    if (raw.versions !== undefined) {
      const versions = raw.versions;
      if (!Array.isArray(versions) || versions.length === 0) problem(`${at}/versions`, "must be a non-empty array");
      else {
        versions.forEach((item: unknown, i) => {
          if (!isRecord(item) || typeof item.range !== "string")
            return problem(`${at}/versions/${i}`, 'must be an object with a string "range"');
          objectKeys(item, ["range"], `${at}/versions/${i}`, problem);
        });
        if (new Set(versions.map((v) => JSON.stringify(v))).size !== versions.length)
          problem(`${at}/versions`, "must not repeat a range");
      }
    }
    for (const key of ["supportId", "supersededByVersion", "version", "license", "description", "reason"]) {
      if (raw[key] !== undefined && typeof raw[key] !== "string") problem(`${at}/${key}`, "must be a string");
    }
    if (raw.eventId !== undefined) {
      if (!Number.isInteger(raw.eventId) || (raw.eventId as number) < 1)
        problem(`${at}/eventId`, "must be an integer of at least 1");
      else if (typeof id === "number" && (raw.eventId as number) >= id)
        problem(`${at}/eventId`, "must name an earlier event");
    }
    if (raw.references !== undefined) checkUrls(raw.references, `${at}/references`, problem, "references");
    if (raw.identifiers !== undefined) {
      const list = raw.identifiers;
      if (
        !Array.isArray(list) ||
        list.length === 0 ||
        list.some((item) => !isRecord(item) || typeof item.type !== "string" || typeof item.value !== "string")
      ) {
        problem(`${at}/identifiers`, 'must be a non-empty array of objects with string "type" and "value"');
      }
    }
    if (type === "endOfSupport" && typeof raw.supportId === "string" && !support.has(raw.supportId)) {
      problem(`${at}/supportId`, `"${raw.supportId}" is not defined in definitions.support`);
    }
    if (
      typeof id === "number" &&
      typeof type === "string" &&
      typeof raw.effective === "string" &&
      events.length === before
    ) {
      events.push({ index, id, type, effective: raw.effective, record: raw });
    }
  });
  return { events, support };
}

function supportEvent(supportId: string): RegistryV2Rule["event"] {
  if (/^ebb-active(?:-policy-\d+)?$/u.test(supportId)) return "end-of-active-support";
  if (/^ebb-extended(?:-policy-\d+)?$/u.test(supportId)) return "end-of-extended-support";
  return "end-of-support";
}

/**
 * Read one page of a CLE 1.0.0 document into lifecycle rules.
 * Accepts a parsed object, JSON text or bytes. The document is validated first: an invalid document throws
 * {@link LifecycleDocumentError} with every problem and produces no rules. Event types without a lifecycle
 * rule, withdrawn events and endOfSupport events that take effect after `asOf` appear in `skipped`.
 */
export function readCle(input: unknown, options: ReadLifecycleDocumentOptions): CleRead {
  const { source, asOf } = readerOptions(options);
  const doc = parseJsonInput(input, "CLE");
  const issues: LifecycleDocumentIssue[] = [];
  const problem: Problem = (pointer, message) => issues.push({ pointer, message });
  const { events, support } = validateDocument(doc, problem);
  if (issues.length) throw new LifecycleDocumentError("CLE", issues);

  const document = doc as Record<string, unknown>;
  const identifiers = [
    ...new Set(
      (typeof document.identifier === "string" ? [document.identifier] : (document.identifier as string[])).map(
        (id) => componentIdentity(id)!,
      ),
    ),
  ];
  const updatedAt = (document.updatedAt as string).slice(0, 10);

  const withdrawn = new Set<number>();
  for (const event of events) {
    if (event.type === "withdrawn" && !withdrawn.has(event.id)) withdrawn.add(event.record.eventId as number);
  }

  const rules: RegistryV2Rule[] = [];
  const skipped: SkippedLifecycleStatement[] = [];
  for (const event of events) {
    const at = `/events/${event.index}`;
    if (withdrawn.has(event.id)) {
      skipped.push({ pointer: at, reason: "withdrawn by the publisher" });
      continue;
    }
    const deadline = event.effective.slice(0, 10);
    const future = deadline > asOf;
    let kind: RegistryV2Rule["event"] | undefined;
    let supportId: string | undefined;
    if (event.type === "endOfLife") kind = future ? "scheduled-end-of-life" : "end-of-life";
    else if (event.type === "endOfSupport") {
      supportId = event.record.supportId as string;
      kind = supportEvent(supportId);
      if (kind === "end-of-support" && future) {
        skipped.push({ pointer: at, reason: `endOfSupport takes effect on ${deadline}, after ${asOf}` });
        continue;
      }
    }
    const ranges = event.record.versions as { range: string }[] | undefined;
    if (!kind || !ranges) {
      skipped.push({ pointer: at, reason: `${event.type} has no lifecycle rule in Ebb` });
      continue;
    }
    const policyUrl = supportId ? support.get(supportId) : undefined;
    for (const identifier of identifiers) {
      ranges.forEach(({ range }, rangeIndex) => {
        const sources = [
          { title: "CLE document", url: source, pointer: `${at}/effective`, accessedAt: updatedAt },
          ...(policyUrl && policyUrl.startsWith("https://")
            ? [{ title: `Support policy ${supportId}`, url: policyUrl, accessedAt: updatedAt }]
            : []),
        ];
        const { rule, problems } = draftRule({
          format: "cle",
          purl: identifier,
          vers: range,
          event: kind,
          deadline,
          key: String(event.id),
          label: `${event.type} on ${deadline}`,
          summary: `The publisher's CLE document reports ${event.type}${supportId ? ` for ${supportId}` : ""} on ${deadline}.`,
          sources,
          observedAt: updatedAt,
          extensionName: "x-cle",
          ...(event.type === "endOfLife" ? { extension: { terminal: true } } : {}),
        });
        if (problems.length) {
          for (const message of problems) problem(`${at}/versions/${rangeIndex}/range`, message);
        } else rules.push(rule);
      });
    }
  }
  if (issues.length) throw new LifecycleDocumentError("CLE", issues);
  const read = finishRead("cle", identifiers, updatedAt, asOf, rules, skipped);
  return {
    ...read,
    format: "cle",
    ...(typeof document.next === "string" ? { next: document.next } : {}),
    ...(typeof document.index === "string" ? { index: document.index } : {}),
  };
}
