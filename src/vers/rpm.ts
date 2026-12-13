import type { VersionScheme } from "../vers.js";
import { VersError } from "./errors.js";

// A port of rpmvercmp() with epoch handling: [epoch:]version[-release].

const VALID = /^(?:(\d+):)?([A-Za-z0-9._+~^]+?)(?:-([A-Za-z0-9._+~^]+))?$/;

function parse(value: string): { epoch: bigint; version: string; release: string } {
  const match = VALID.exec(value.trim());
  if (!match) throw new VersError(`Invalid RPM version "${value}".`);
  return { epoch: BigInt(match[1] ?? 0), version: match[2]!, release: match[3] ?? "" };
}

const separator = (char: string | undefined) => char !== undefined && !/[A-Za-z0-9~^]/.test(char);

function rpmvercmp(left: string, right: string): number {
  if (left === right) return 0;
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    while (separator(left[i])) i++;
    while (separator(right[j])) j++;
    // `~` sorts before everything, including the end of the string.
    if (left[i] === "~" || right[j] === "~") {
      if (left[i] !== "~") return 1;
      if (right[j] !== "~") return -1;
      i++;
      j++;
      continue;
    }
    // `^` sorts after the end of the string but before any other segment.
    if (left[i] === "^" || right[j] === "^") {
      if (i >= left.length) return -1;
      if (j >= right.length) return 1;
      if (left[i] !== "^") return 1;
      if (right[j] !== "^") return -1;
      i++;
      j++;
      continue;
    }
    if (i >= left.length || j >= right.length) break;
    const numeric = /\d/.test(left[i]!);
    const kind = numeric ? /\d/ : /[A-Za-z]/;
    let a = "";
    let b = "";
    while (i < left.length && kind.test(left[i]!)) a += left[i++];
    while (j < right.length && kind.test(right[j]!)) b += right[j++];
    // The segments are of different kinds: a numeric segment is newer than an alphabetic one.
    if (b === "") return numeric ? 1 : -1;
    if (numeric) {
      const difference = BigInt(a) - BigInt(b);
      if (difference !== 0n) return difference < 0n ? -1 : 1;
    } else if (a !== b) {
      return a < b ? -1 : 1;
    }
  }
  if (i >= left.length && j >= right.length) return 0;
  return i >= left.length ? -1 : 1;
}

/** RPM package version ordering (Red Hat Enterprise Linux, Fedora, SUSE). */
export const rpmScheme: VersionScheme = {
  names: ["rpm"],
  compare(left, right) {
    const a = parse(left);
    const b = parse(right);
    if (a.epoch !== b.epoch) return a.epoch < b.epoch ? -1 : 1;
    return rpmvercmp(a.version, b.version) || rpmvercmp(a.release, b.release);
  },
};
