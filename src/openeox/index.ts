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

/** The result of {@link readOpenEox}. */
export interface OpenEoxRead extends LifecycleDocumentRead {
  readonly format: "openeox";
}

const CORE_SCHEMA = "https://docs.oasis-open.org/openeox/eox-core/v1.0/schema/core.json";

/**
 * Read an Ebb OpenEoX envelope (`identifier` and `records[]` of `{ vers, core }`) into lifecycle rules.
 * `end_of_life` becomes an end-of-life rule and `end_of_security_support` an end-of-support rule, each scoped to
 * the record's VERS range. `tba` and `false` carry no date and produce no rule, and neither does `true`.
 * An invalid document throws {@link LifecycleDocumentError} with every problem and produces no rules.
 */
export function readOpenEox(input: unknown, options: ReadLifecycleDocumentOptions): OpenEoxRead {
  const { source, asOf } = readerOptions(options);
  const doc = parseJsonInput(input, "OpenEoX");
  const issues: LifecycleDocumentIssue[] = [];
  const problem = (pointer: string, message: string) => issues.push({ pointer, message });
  if (!isRecord(doc))
    throw new LifecycleDocumentError("OpenEoX", [{ pointer: "", message: "the document must be a JSON object" }]);
  for (const key of Object.keys(doc)) {
    if (!["experimental", "specification", "identifier", "records"].includes(key))
      problem(pointerOf(key), `unknown property "${key}"`);
  }
  if (doc.experimental !== undefined && typeof doc.experimental !== "boolean")
    problem("/experimental", "must be a boolean");
  if (
    doc.specification !== undefined &&
    (!isRecord(doc.specification) || typeof doc.specification.version !== "string")
  ) {
    problem("/specification", 'must be an object with a string "version"');
  }
  const identity = typeof doc.identifier === "string" ? componentIdentity(doc.identifier) : undefined;
  if (!identity) problem("/identifier", "must be a valid Package URL");
  if (!Array.isArray(doc.records) || doc.records.length === 0) problem("/records", "must be a non-empty array");

  interface Parsed {
    index: number;
    vers: string;
    life?: string;
    security?: string;
    updated: string;
  }
  const parsed: Parsed[] = [];
  const skipped: SkippedLifecycleStatement[] = [];
  const dateField = (core: Record<string, unknown>, key: string, at: string): string | undefined => {
    const value = core[key];
    if (value === undefined) return (problem(`${at}/${key}`, `required property "${key}" is missing`), undefined);
    if (value === "tba" || typeof value === "boolean") return undefined;
    if (!isUtcTimestamp(value)) problem(`${at}/${key}`, 'must be a UTC timestamp ending in Z, "tba" or a boolean');
    else return value.slice(0, 10);
    return undefined;
  };
  if (Array.isArray(doc.records)) {
    doc.records.forEach((record: unknown, index) => {
      const at = `/records/${index}`;
      if (!isRecord(record)) return problem(at, "each record must be an object");
      for (const key of Object.keys(record))
        if (!["vers", "core"].includes(key)) problem(`${at}/${key}`, `unknown property "${key}"`);
      if (typeof record.vers !== "string") problem(`${at}/vers`, "must be a VERS range string");
      if (!isRecord(record.core)) return problem(`${at}/core`, "must be an object");
      const core = record.core;
      for (const key of Object.keys(core)) {
        if (!["$schema", "end_of_life", "end_of_security_support", "last_updated"].includes(key))
          problem(`${at}/core/${key}`, `unknown property "${key}"`);
      }
      if (core.$schema !== CORE_SCHEMA) problem(`${at}/core/$schema`, `must be ${CORE_SCHEMA}`);
      const life = dateField(core, "end_of_life", `${at}/core`);
      const security = dateField(core, "end_of_security_support", `${at}/core`);
      if (life && security && security > life)
        problem(`${at}/core/end_of_security_support`, "must not be later than end_of_life");
      let updated = "";
      if (!isUtcTimestamp(core.last_updated)) problem(`${at}/core/last_updated`, "must be a UTC timestamp ending in Z");
      else updated = core.last_updated.slice(0, 10);
      if (typeof record.vers === "string" && updated) {
        parsed.push({
          index,
          vers: record.vers,
          ...(life ? { life } : {}),
          ...(security ? { security } : {}),
          updated,
        });
      }
    });
  }
  if (issues.length) throw new LifecycleDocumentError("OpenEoX", issues);

  const purl = identity!;
  const rules: RegistryV2Rule[] = [];
  for (const record of parsed) {
    const at = `/records/${record.index}/core`;
    const statements: [string, string | undefined, "vendorSupportEnd" | "securitySupportEnd"][] = [
      ["end_of_life", record.life, "vendorSupportEnd"],
      ["end_of_security_support", record.security, "securitySupportEnd"],
    ];
    for (const [field, day, flag] of statements) {
      if (!day) {
        skipped.push({ pointer: `${at}/${field}`, reason: `${field} carries no date` });
        continue;
      }
      let event: RegistryV2Rule["event"];
      if (field === "end_of_life") event = day > asOf ? "scheduled-end-of-life" : "end-of-life";
      else if (day > asOf) {
        skipped.push({
          pointer: `${at}/${field}`,
          reason: `end_of_security_support takes effect on ${day}, after ${asOf}`,
        });
        continue;
      } else event = "end-of-support";
      const { rule, problems } = draftRule({
        format: "openeox",
        purl,
        vers: record.vers,
        event,
        deadline: day,
        key: field,
        label: `${field} on ${day}`,
        summary: `The publisher's OpenEoX record reports ${field} on ${day}.`,
        sources: [{ title: "OpenEoX document", url: source, pointer: `${at}/${field}`, accessedAt: record.updated }],
        observedAt: record.updated,
        extensionName: "x-openeox",
        extension: { [flag]: true },
      });
      if (problems.length) for (const message of problems) problem(`/records/${record.index}/vers`, message);
      else rules.push(rule);
    }
  }
  if (issues.length) throw new LifecycleDocumentError("OpenEoX", issues);
  const updatedAt = parsed
    .map(({ updated }) => updated)
    .sort()
    .at(-1)!;
  return { ...finishRead("openeox", [purl], updatedAt, asOf, rules, skipped), format: "openeox" };
}
