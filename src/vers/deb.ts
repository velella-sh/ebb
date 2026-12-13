import type { VersionScheme } from "../vers.js";
import { VersError } from "./errors.js";

// A port of dpkg's version comparison (deb-version(7)): [epoch:]upstream[-revision].

const VALID = /^(?:(\d+):)?([0-9][A-Za-z0-9.+~:-]*?)(?:-([A-Za-z0-9.+~]+))?$/;

interface DebVersion {
  epoch: bigint;
  upstream: string;
  revision: string;
}

function parse(value: string): DebVersion {
  const match = VALID.exec(value.trim());
  if (!match) throw new VersError(`Invalid Debian version "${value}".`);
  const [, epoch, upstream, revision] = match;
  // The upstream part may contain a colon only when an epoch is present; the lazy match above
  // already put the last hyphen into the revision.
  if (upstream!.includes(":") && epoch === undefined) throw new VersError(`Invalid Debian version "${value}".`);
  return { epoch: BigInt(epoch ?? 0), upstream: upstream!, revision: revision ?? "" };
}

/** dpkg's character order: `~` sorts before everything, even the end; letters before other symbols. */
function order(char: string | undefined): number {
  if (char === undefined || char === "") return 0;
  if (char === "~") return -1;
  if (/[A-Za-z]/.test(char)) return char.charCodeAt(0);
  return char.charCodeAt(0) + 256;
}

function compareFragment(left: string, right: string): number {
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    // Non-digit prefix, compared character by character.
    while ((i < left.length && !/\d/.test(left[i]!)) || (j < right.length && !/\d/.test(right[j]!))) {
      const a = order(i < left.length && !/\d/.test(left[i]!) ? left[i] : undefined);
      const b = order(j < right.length && !/\d/.test(right[j]!) ? right[j] : undefined);
      if (a !== b) return a < b ? -1 : 1;
      if (i < left.length && !/\d/.test(left[i]!)) i++;
      if (j < right.length && !/\d/.test(right[j]!)) j++;
    }
    // Digit run, compared numerically.
    let a = "";
    let b = "";
    while (i < left.length && /\d/.test(left[i]!)) a += left[i++];
    while (j < right.length && /\d/.test(right[j]!)) b += right[j++];
    const difference = BigInt(a || "0") - BigInt(b || "0");
    if (difference !== 0n) return difference < 0n ? -1 : 1;
  }
  return 0;
}

/** Debian and Ubuntu package version ordering. */
export const debScheme: VersionScheme = {
  names: ["deb"],
  compare(left, right) {
    const a = parse(left);
    const b = parse(right);
    if (a.epoch !== b.epoch) return a.epoch < b.epoch ? -1 : 1;
    return compareFragment(a.upstream, b.upstream) || compareFragment(a.revision, b.revision);
  },
};
