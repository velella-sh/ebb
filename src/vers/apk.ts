import type { VersionScheme } from "../vers.js";
import { VersError } from "./errors.js";

// A port of the tokenizer and comparison in apk-tools (src/version.c), the Alpine package manager.

const DIGIT_OR_ZERO = 0;
const DIGIT = 1;
const LETTER = 2;
const SUFFIX = 3;
const SUFFIX_NO = 4;
const REVISION_NO = 5;
const END = 6;
const INVALID = -1;

const PRE = ["alpha", "beta", "pre", "rc"];
const POST = ["cvs", "svn", "git", "hg", "p"];

interface Cursor {
  text: string;
  at: number;
  type: number;
}

const isDigit = (char: string | undefined) => char !== undefined && char >= "0" && char <= "9";
const isLower = (char: string | undefined) => char !== undefined && char >= "a" && char <= "z";

/** Reads the token of the cursor's current type and moves the cursor to the type of the next token. */
function token(cursor: Cursor): number {
  const { text } = cursor;
  if (cursor.at >= text.length) {
    cursor.type = END;
    return 0;
  }
  let value = 0;
  let next = INVALID;
  let start = cursor.at;
  let type = cursor.type;
  if (type === DIGIT_OR_ZERO && text[start] === "0") {
    while (text[cursor.at] === "0") cursor.at++;
    value = -(cursor.at - start);
    next = DIGIT;
  } else if (type === DIGIT_OR_ZERO || type === DIGIT || type === SUFFIX_NO) {
    while (isDigit(text[cursor.at])) value = value * 10 + Number(text[cursor.at++]);
  } else if (type === LETTER) {
    value = text.charCodeAt(cursor.at++);
  } else if (type === SUFFIX) {
    const rest = text.slice(start);
    const pre = PRE.findIndex((name) => rest.startsWith(name));
    if (pre !== -1) {
      value = pre - PRE.length;
      cursor.at += PRE[pre]!.length;
    } else {
      const post = POST.findIndex((name) => rest.startsWith(name));
      if (post === -1) {
        cursor.type = INVALID;
        return -1;
      }
      value = post;
      cursor.at += POST[post]!.length;
    }
  } else if (type === REVISION_NO) {
    while (isDigit(text[cursor.at])) value = value * 10 + Number(text[cursor.at++]);
  }
  start = cursor.at;
  if (next === INVALID) {
    const char = text[start];
    if (start >= text.length) next = END;
    else if (type === SUFFIX && isDigit(char)) next = SUFFIX_NO;
    else if (type === REVISION_NO) next = INVALID;
    else if ((type === DIGIT_OR_ZERO || type === DIGIT) && char === ".") {
      cursor.at++;
      next = DIGIT_OR_ZERO;
    } else if ((type === DIGIT_OR_ZERO || type === DIGIT) && isLower(char)) next = LETTER;
    else if (char === "_") {
      cursor.at++;
      next = SUFFIX;
    } else if (char === "-" && text[start + 1] === "r") {
      cursor.at += 2;
      next = REVISION_NO;
    }
  } else if (cursor.at >= text.length) {
    next = END;
  }
  cursor.type = next;
  return value;
}

function compare(left: string, right: string): number {
  const a: Cursor = { text: left.trim(), at: 0, type: DIGIT };
  const b: Cursor = { text: right.trim(), at: 0, type: DIGIT };
  for (const [cursor, original] of [
    [a, left],
    [b, right],
  ] as const) {
    if (!isDigit(cursor.text[0])) throw new VersError(`Invalid Alpine version "${original}".`);
  }
  let av = 0;
  let bv = 0;
  while (a.type === b.type && a.type !== END && a.type !== INVALID && av === bv) {
    av = token(a);
    bv = token(b);
  }
  if (a.type === INVALID || b.type === INVALID) {
    throw new VersError(`Invalid Alpine version "${a.type === INVALID ? left : right}".`);
  }
  if (av < bv) return -1;
  if (av > bv) return 1;
  if (a.type === b.type) return 0;
  // A pre-release suffix sorts before the end of the version.
  if (a.type === SUFFIX) {
    const peek: Cursor = { ...a };
    if (token(peek) < 0) return -1;
  } else if (b.type === SUFFIX) {
    const peek: Cursor = { ...b };
    if (token(peek) < 0) return 1;
  }
  return a.type > b.type ? -1 : 1;
}

/** Alpine Linux package version ordering (`apk`). */
export const apkScheme: VersionScheme = {
  names: ["apk"],
  compare,
};
