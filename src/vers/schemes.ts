import type { VersionScheme } from "../vers.js";
import { VersError } from "./errors.js";
import { apkScheme } from "./apk.js";
import { debScheme } from "./deb.js";
import { gemScheme } from "./gem.js";
import { mavenScheme } from "./maven.js";
import { nugetScheme } from "./nuget.js";
import { pep440Scheme } from "./pep440.js";
import { rpmScheme } from "./rpm.js";
import { semverScheme } from "./semver.js";

/** The spec's `intdot` scheme: dot-separated integers; anything after the first other character is ignored. */
export const intdotScheme: VersionScheme = {
  names: ["intdot"],
  compare(left, right) {
    const segments = (value: string) => {
      const prefix = /^[0-9.]*/.exec(value)?.[0] ?? "";
      if (!/^\d/.test(prefix)) throw new VersError(`Invalid intdot version "${value}".`);
      return prefix
        .split(".")
        .filter(Boolean)
        .map((segment) => BigInt(segment));
    };
    const a = segments(left);
    const b = segments(right);
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
      const difference = (a[index] ?? 0n) - (b[index] ?? 0n);
      if (difference !== 0n) return difference < 0n ? -1 : 1;
    }
    return 0;
  },
};

const lexicographicScheme: VersionScheme = {
  names: ["lexicographic"],
  compare(left, right) {
    const rightCodePoints = right[Symbol.iterator]();
    for (const character of left) {
      const next = rightCodePoints.next();
      if (next.done) return 1;
      const difference = character.codePointAt(0)! - next.value.codePointAt(0)!;
      if (difference !== 0) return difference;
    }
    return rightCodePoints.next().done ? 0 : -1;
  },
};

/** All VERS schemes supported by Ebb, keyed by canonical scheme name. */
export const SUPPORTED_SCHEMES: Readonly<Record<string, VersionScheme>> = Object.freeze({
  intdot: intdotScheme,
  lexicographic: lexicographicScheme,
  semver: semverScheme,
  npm: semverScheme,
  cargo: semverScheme,
  golang: semverScheme,
  composer: semverScheme,
  pypi: pep440Scheme,
  maven: mavenScheme,
  nuget: nugetScheme,
  gem: gemScheme,
  deb: debScheme,
  rpm: rpmScheme,
  apk: apkScheme,
});
