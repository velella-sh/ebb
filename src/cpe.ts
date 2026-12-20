import { cpeAliases } from "./cpe-alias-data.js";

const field = /(?:\\[\s\S]|[^:\\])+/g;
const attribute = /^(?:\*|-|(?:\*|\?+)?(?:[a-z0-9._-]|\\[!"#$%&'()*+,/:;<=>?@\[\]\\^`{|}~])+(?:\*|\?+)?)$/i;
const language = /^(?:\*|-|[a-z]{2,3}(?:-(?:[a-z]{2}|\d{3}))?)$/i;

/** Split a CPE 2.3 formatted string without interpreting escaped separators. @internal */
export function cpeFields(input: string): string[] | undefined {
  if (input.slice(0, 8).toLowerCase() !== "cpe:2.3:") return undefined;
  const attributes = input.slice(8);
  if (/[^!-~]/.test(attributes)) return undefined;
  const fields = attributes.match(field);
  if (fields?.length !== 11 || fields.join(":") !== attributes || !/^[aho*-]$/i.test(fields[0]!)) return undefined;
  if (!fields.every((value, index) => (index === 6 ? language : attribute).test(value))) return undefined;
  return fields;
}

/** The CPE namespace includes unsupported bindings, which also report missing coverage. @internal */
export function isCpeInput(input: string): boolean {
  return input.slice(0, 4).toLowerCase() === "cpe:";
}

const aliases = new Map<string, { purl: string; scope: string } | null>();
for (const [cpe, purl] of cpeAliases) {
  const fields = cpeFields(cpe)!;
  const key = fields.slice(0, 3).join(":").toLowerCase();
  aliases.set(key, aliases.has(key) ? null : { purl, scope: fields.slice(4).join(":").toLowerCase() });
}

/** Resolve a reviewed product alias and extract a concrete, unescaped version when present. @internal */
export function resolveCpe(input: string): { purl?: string; version?: string } {
  const fields = cpeFields(input);
  if (!fields) return {};
  const key = fields.slice(0, 3).join(":").toLowerCase();
  const alias = aliases.get(key);
  const scope = fields.slice(4);
  const general = scope.every((value) => value === "*" || value === "-");
  const purl = alias && (general || scope.join(":").toLowerCase() === alias.scope) ? alias.purl : undefined;
  const bound = fields[3]!;
  const version = bound !== "-" && !/[*?]/.test(bound.replace(/\\./g, "")) ? bound.replace(/\\(.)/g, "$1") : undefined;
  return { ...(purl === undefined ? {} : { purl }), ...(version === undefined ? {} : { version }) };
}
