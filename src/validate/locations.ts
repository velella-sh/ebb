import { pointerSegment } from "./issues.js";

export interface Source {
  file: string;
  input: unknown;
  lines: Map<string, number>;
}

export class SourceError extends Error {
  constructor(
    public readonly file: string,
    public readonly line: number,
    message: string,
  ) {
    super(message);
  }
}

export function sourceLine(lines: Map<string, number>, pointer: string): number {
  while (pointer) {
    const line = lines.get(pointer);
    if (line !== undefined) return line;
    pointer = pointer.slice(0, pointer.lastIndexOf("/"));
  }
  return lines.get("") ?? 1;
}

const jsonTokens = /"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^\s{}\[\],:"]+/gu;

export function jsonSource(file: string, text: string): Source {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    const message = (error as Error).message;
    const match = /\bat position (\d+)/u.exec(message);
    // Some Node versions omit the position for unrecognizable literals.
    const invalid = () =>
      Array.from(text.matchAll(jsonTokens)).find(([token]) => !/^(?:["{}\[\],:]|true$|false$|null$|-?\d)/u.test(token))
        ?.index ?? 0;
    const offset = match ? Number(match[1]) : /end of JSON/u.test(message) ? text.length : invalid();
    throw new SourceError(file, text.slice(0, offset).split(/\r\n?|\n/u).length, message);
  }

  type Frame = { path: string; next?: string; index?: number };
  const frames: Frame[] = [];
  const lines = new Map<string, number>();
  let cursor = 0;
  let line = 1;
  for (const token of text.matchAll(jsonTokens)) {
    const [value] = token;
    const previous = cursor;
    cursor = token.index + value.length;
    line += text.slice(previous, token.index).match(/\r\n?|\n/gu)?.length ?? 0;
    if (value === "}" || value === "]") {
      frames.pop();
      continue;
    }
    if (value === "," || value === ":") continue;
    const frame = frames.at(-1);
    if (frame && frame.index === undefined && frame.next === undefined) {
      frame.next = pointerSegment(JSON.parse(value) as string);
      continue;
    }
    let pointer = "";
    if (frame) {
      pointer = `${frame.path}/${frame.index === undefined ? frame.next : frame.index++}`;
      delete frame.next;
    }
    lines.set(pointer, line);
    if (value === "{") frames.push({ path: pointer });
    if (value === "[") frames.push({ path: pointer, index: 0 });
  }
  return { file, input, lines };
}
