import { EbbError } from "../errors.js";
import { pointerSegment } from "./issues.js";
import { SourceError, type Source } from "./locations.js";

const quoted = /"(?:[^"\\]|\\.)*"|'[^']*'/u;
const assignment = /^([\w-]+)\s*=\s*(.*)$/u;
const lifecycle = "tool.lifecycle";
const rangeTable = "tool.lifecycle.lines";

function readValue(raw: string): unknown {
  if (!raw) throw new EbbError("data-unavailable", "expected a value");
  const token = new RegExp(`^(?:${quoted.source}|true|false)$`, "u");
  if (token.test(raw)) {
    if (raw.startsWith("'")) return raw.slice(1, -1);
    return JSON.parse(raw);
  }
  if (raw.startsWith("{") && raw.endsWith("}")) {
    const inner = raw.slice(1, -1).trim();
    if (!inner) return {};
    const fields = inner.match(new RegExp(`(?:${quoted.source}|[^,"'])+`, "gu")) ?? [];
    // Preserve empty, trailing and leading separators so malformed inline tables do not pass.
    if (fields.join(",") !== inner) throw new EbbError("data-unavailable", "invalid inline table");
    const result: Record<string, unknown> = Object.create(null);
    for (const field of fields) {
      const match = assignment.exec(field.trim());
      if (!match || Object.hasOwn(result, match[1]!))
        throw new EbbError("data-unavailable", "invalid or duplicate inline table key");
      if (match[2]!.startsWith("{")) throw new EbbError("data-unavailable", "nested inline tables are unsupported");
      result[match[1]!] = readValue(match[2]!);
    }
    return result;
  }
  throw new EbbError("data-unavailable", "use a quoted string, a boolean, or an inline table");
}

export function tomlSource(file: string, text: string): Source {
  const values: Record<string, unknown> = Object.create(null);
  const project: Record<string, unknown> = Object.create(null);
  const lines = new Map<string, number>();
  const comment = new RegExp(`${quoted.source}|(#.*)$`, "gu");
  let table = "";
  let range: Record<string, unknown> | undefined;
  let multiline: string | undefined;
  let started = false;

  for (const [index, raw] of text.split(/\r\n?|\n/u).entries()) {
    const line = index + 1;
    const reject = (message: string): never => {
      throw new SourceError(file, line, message);
    };
    if (multiline) {
      if (raw.includes(multiline)) multiline = undefined;
      continue;
    }
    const clean = raw.replace(comment, (match, suffix: string | undefined) => (suffix ? "" : match)).trim();
    if (!clean) continue;
    const header = /^(\[\[?)([\w.\s-]+)\]\]?$/u.exec(clean);
    if (clean.startsWith("[")) {
      const expected = /^\[\[?tool\.lifecycle(?:[.\]]|$)/u.test(clean.replace(/[\s"']/gu, ""));
      if (!header || clean.endsWith("]]") !== (header[1] === "[[")) {
        if (expected) reject("unsupported lifecycle table syntax");
        table = "";
        continue;
      }
      table = header[2]!.trim();
      if (expected && /\s/u.test(table)) reject("unsupported lifecycle table syntax");
      if (table === lifecycle && header[1] === "[" && !started) {
        started = true;
        lines.set("/tool/lifecycle", line);
      } else if (table === rangeTable && header[1] === "[[" && started) {
        const entries = (values.lines ??= []) as Record<string, unknown>[];
        if (!Array.isArray(entries)) reject("lines must use [[tool.lifecycle.lines]] tables");
        range = Object.create(null) as Record<string, unknown>;
        if (!entries.length) lines.set("/tool/lifecycle/lines", line);
        lines.set(`/tool/lifecycle/lines/${entries.length}`, line);
        entries.push(range);
      } else if (table === lifecycle || table.startsWith(`${lifecycle}.`)) {
        reject("use one [tool.lifecycle] table followed by [[tool.lifecycle.lines]] tables");
      }
      continue;
    }

    const match = assignment.exec(clean);
    const projectName = table === "project" && /^(?:name\s*=|["']name["']\s*=)/u.test(clean);
    if (!projectName && table !== lifecycle && table !== rangeTable) {
      // Ignore other TOML values and any table-shaped lines inside their multiline strings.
      const string = /=\s*("""|''')(.*)$/u.exec(clean);
      if (string && !string[2]!.includes(string[1]!)) multiline = string[1];
      continue;
    }
    if (!match) throw new SourceError(file, line, "expected a bare key followed by =");
    const key = match[1]!;
    const value = match[2]!;
    const target = projectName ? project : table === lifecycle ? values : range!;
    if (Object.hasOwn(target, key)) reject(`duplicate key ${key}`);
    try {
      target[key] = readValue(value);
    } catch (error) {
      reject((error as Error).message);
    }
    const pointer = projectName
      ? "/project/name"
      : table === lifecycle
        ? `/tool/lifecycle/${pointerSegment(key)}`
        : `/tool/lifecycle/lines/${(values.lines as unknown[]).length - 1}/${pointerSegment(key)}`;
    lines.set(pointer, line);
  }
  return { file, input: { project, tool: started ? { lifecycle: values } : {} }, lines };
}
