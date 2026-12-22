import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";

export const RHEL_APPSTREAMS_SELECTION_PATH = "tools/importers/selection/rhel-appstreams.json";
export const RHEL_APPSTREAMS_SELECTION_SCHEMA = "ebb.rhel-appstreams.selection.v1";

export const rhelAppstreamsSources = {
  appstreams: {
    title: "Red Hat Enterprise Linux Application Streams Life Cycle",
    url: "https://access.redhat.com/support/policy/updates/rhel-app-streams-life-cycle",
  },
  retiredRolling: {
    title: "Retired Red Hat Enterprise Linux Rolling Application Streams",
    url: "https://access.redhat.com/support/policy/updates/rhel-app-retired-rolling-streams",
  },
  lifecycle: {
    title: "Red Hat Enterprise Linux life cycle",
    url: "https://access.redhat.com/product-life-cycles/api/v1/products?name=Red%20Hat%20Enterprise%20Linux",
  },
} as const;

export type RhelAppstreamsKind = "short-lived" | "full-life" | "rolling" | "dependent" | "retired-rolling";

const KINDS = new Set<RhelAppstreamsKind>(["short-lived", "full-life", "rolling", "dependent", "retired-rolling"]);

export interface RhelAppstreamsAliasSource {
  readonly title: string;
  readonly url: string;
  readonly accessedAt: string;
}

export interface RhelAppstreamsSelectionEntry {
  readonly key: string;
  readonly osMajor: string;
  readonly module: string;
  readonly stream: string;
  readonly kind: RhelAppstreamsKind;
  readonly version: string;
  readonly nonmatchingVersion: string;
  readonly purl?: string;
  readonly aliasSource?: RhelAppstreamsAliasSource;
  readonly unresolvedReason?: string;
}

export interface RhelAppstreamsInput {
  readonly url: string;
  readonly accessedAt: string;
  readonly sha256: string;
  readonly pointer: string;
}

export interface RhelAppstreamsSelection {
  readonly schemaVersion: typeof RHEL_APPSTREAMS_SELECTION_SCHEMA;
  readonly selectionQuery: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly capturedAt: string;
  readonly entries: readonly RhelAppstreamsSelectionEntry[];
  readonly inputs: readonly RhelAppstreamsInput[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly digest: string;
}

const SHA256 = /^[a-f0-9]{64}$/u;
const KEY = /^rhel\d+\/[a-z0-9.-]+\/[a-z0-9.]+$/u;
const RPM_VERSION = /^[0-9][0-9A-Za-z.+~_-]*$/u;

function core(selection: Omit<RhelAppstreamsSelection, "digest">) {
  return {
    schemaVersion: selection.schemaVersion,
    selectionQuery: selection.selectionQuery,
    cursor: selection.cursor,
    capturedAt: selection.capturedAt,
    entries: selection.entries,
    inputs: selection.inputs,
    skippedScopes: selection.skippedScopes,
  };
}

export function rhelAppstreamsSelectionDigest(selection: Omit<RhelAppstreamsSelection, "digest">) {
  return createHash("sha256")
    .update(JSON.stringify(core(selection)))
    .digest("hex");
}

export function validateRhelAppstreamsSelection(
  value: unknown,
  path = RHEL_APPSTREAMS_SELECTION_PATH,
): RhelAppstreamsSelection {
  const fail = (message: string): never => {
    throw new Error(`Invalid RHEL Application Streams selection: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<RhelAppstreamsSelection>;
  if (input.schemaVersion !== RHEL_APPSTREAMS_SELECTION_SCHEMA)
    return fail(`schemaVersion must be "${RHEL_APPSTREAMS_SELECTION_SCHEMA}"`);
  if (typeof input.selectionQuery !== "string" || !input.selectionQuery.trim())
    return fail("selectionQuery is required");
  const cursor = input.cursor;
  if (
    !cursor ||
    typeof cursor !== "object" ||
    !Number.isSafeInteger(cursor.offset) ||
    cursor.offset < 0 ||
    !Number.isSafeInteger(cursor.limit) ||
    cursor.limit < 1 ||
    (cursor.next !== null && (!Number.isSafeInteger(cursor.next) || cursor.next <= cursor.offset))
  )
    return fail("cursor needs non-negative offset, positive limit and next offset or null");
  if (typeof input.capturedAt !== "string" || !isIsoDate(input.capturedAt))
    return fail("capturedAt must be YYYY-MM-DD");
  if (!Array.isArray(input.entries) || input.entries.length === 0) return fail("entries must be non-empty");
  const keys = new Set<string>();
  for (const [index, entry] of input.entries.entries()) {
    const label = `entries[${index}]`;
    if (!entry || typeof entry !== "object") return fail(`${label} is not an object`);
    if (typeof entry.key !== "string" || !KEY.test(entry.key)) return fail(`${label}.key is invalid`);
    if (keys.has(entry.key)) return fail(`${label} repeats ${entry.key}`);
    keys.add(entry.key);
    if (typeof entry.osMajor !== "string" || !/^\d+$/u.test(entry.osMajor))
      return fail(`${label}.osMajor must be a numeric RHEL major`);
    if (typeof entry.module !== "string" || !entry.module.trim()) return fail(`${label}.module is required`);
    if (typeof entry.stream !== "string" || !/^[0-9][0-9.]*$/u.test(entry.stream))
      return fail(`${label}.stream must be a numeric stream`);
    if (!KINDS.has(entry.kind as RhelAppstreamsKind)) return fail(`${label}.kind is invalid`);
    if (typeof entry.version !== "string" || !RPM_VERSION.test(entry.version))
      return fail(`${label}.version must be an RPM version`);
    if (typeof entry.nonmatchingVersion !== "string" || !RPM_VERSION.test(entry.nonmatchingVersion))
      return fail(`${label}.nonmatchingVersion must be an RPM version`);
    if (entry.version === entry.nonmatchingVersion) return fail(`${label}.nonmatchingVersion must differ from version`);
    if (entry.unresolvedReason !== undefined) {
      if (typeof entry.unresolvedReason !== "string" || !entry.unresolvedReason.trim())
        return fail(`${label}.unresolvedReason is required when present`);
      if (entry.purl !== undefined) return fail(`${label} cannot have both purl and unresolvedReason`);
    } else {
      const purl = entry.purl;
      if (typeof purl !== "string" || !/^pkg:rpm\/redhat\/[a-z0-9][a-z0-9._+-]*$/u.test(purl))
        return fail(`${label}.purl must be a canonical pkg:rpm/redhat package`);
      if (purl !== `pkg:rpm/redhat/${entry.module}`) {
        const alias = entry.aliasSource;
        if (!alias || typeof alias !== "object") return fail(`${label}.aliasSource is required for ${purl}`);
        if (typeof alias.title !== "string" || !alias.title.trim())
          return fail(`${label}.aliasSource.title is required`);
        if (typeof alias.url !== "string" || !/^https:\/\/\S+$/u.test(alias.url))
          return fail(`${label}.aliasSource.url must be https`);
        if (typeof alias.accessedAt !== "string" || !isIsoDate(alias.accessedAt))
          return fail(`${label}.aliasSource.accessedAt must be YYYY-MM-DD`);
      } else if (entry.aliasSource !== undefined) {
        const alias = entry.aliasSource;
        if (typeof alias.title !== "string" || !alias.title.trim())
          return fail(`${label}.aliasSource.title is required`);
        if (typeof alias.url !== "string" || !/^https:\/\/\S+$/u.test(alias.url))
          return fail(`${label}.aliasSource.url must be https`);
        if (typeof alias.accessedAt !== "string" || !isIsoDate(alias.accessedAt))
          return fail(`${label}.aliasSource.accessedAt must be YYYY-MM-DD`);
      }
    }
  }
  if (!Array.isArray(input.inputs) || input.inputs.length === 0) return fail("inputs must be non-empty");
  const urls = new Set<string>();
  for (const [index, entry] of input.inputs.entries()) {
    if (!entry || typeof entry !== "object") return fail(`inputs[${index}] is not an object`);
    if (typeof entry.url !== "string" || !/^https:\/\/[^\s]+$/u.test(entry.url))
      return fail(`inputs[${index}].url must be https`);
    if (urls.has(entry.url)) return fail(`inputs[${index}] repeats ${entry.url}`);
    urls.add(entry.url);
    if (typeof entry.accessedAt !== "string" || !isIsoDate(entry.accessedAt))
      return fail(`inputs[${index}].accessedAt must be YYYY-MM-DD`);
    if (typeof entry.sha256 !== "string" || !SHA256.test(entry.sha256))
      return fail(`inputs[${index}].sha256 must be a SHA-256 hex string`);
    if (typeof entry.pointer !== "string" || !/^\/\S*$/u.test(entry.pointer))
      return fail(`inputs[${index}].pointer must be a JSON pointer`);
  }
  for (const source of Object.values(rhelAppstreamsSources))
    if (!urls.has(source.url)) return fail(`inputs must include ${source.url}`);
  if (!Array.isArray(input.skippedScopes) || input.skippedScopes.length === 0)
    return fail("skippedScopes must be non-empty");
  for (const [index, skipped] of input.skippedScopes.entries()) {
    if (!skipped || typeof skipped !== "object" || typeof skipped.scope !== "string" || !skipped.scope.trim())
      return fail(`skippedScopes[${index}].scope is required`);
    if (typeof skipped.reason !== "string" || !skipped.reason.trim())
      return fail(`skippedScopes[${index}].reason is required`);
  }
  if (typeof input.digest !== "string" || !SHA256.test(input.digest))
    return fail("digest must be a SHA-256 hex string");
  const digest = rhelAppstreamsSelectionDigest(input as Omit<RhelAppstreamsSelection, "digest">);
  if (digest !== input.digest) return fail("digest does not match the frozen selection");
  return input as RhelAppstreamsSelection;
}

export function serializeRhelAppstreamsSelection(selection: RhelAppstreamsSelection): string {
  const coreValue = core(selection);
  const serialized: RhelAppstreamsSelection = {
    ...coreValue,
    digest: rhelAppstreamsSelectionDigest(coreValue),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

export async function readRhelAppstreamsSelection(
  path = RHEL_APPSTREAMS_SELECTION_PATH,
): Promise<RhelAppstreamsSelection> {
  return validateRhelAppstreamsSelection(JSON.parse(await readFile(path, "utf8")) as unknown, path);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? RHEL_APPSTREAMS_SELECTION_PATH;
  const selection = await readRhelAppstreamsSelection(path);
  await writeFile(path, serializeRhelAppstreamsSelection(selection));
  console.log(`Normalized RHEL Application Streams selection: ${path}`);
}
