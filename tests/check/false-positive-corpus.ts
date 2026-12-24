import { readFileSync } from "node:fs";
import type { check } from "../../src/index.js";

interface Query {
  purl: string;
  version: string;
  rule?: string;
}

const distroRules = new Map([
  ["pkg:apk/alpine/coreutils", "distro.alpine.coreutils.eol-2027-05-01"],
  ["pkg:deb/debian/tar", "distro.debian.tar.eol-2028-06-30"],
  ["pkg:rpm/redhat/tar", "distro.redhat.tar.eos-2032-05-31"],
  ["pkg:deb/ubuntu/tar", "distro.ubuntu.tar.eol-2029-05-31"],
]);

// Keep repository occurrences, including repeated versions in different lockfiles.
export function measure(checkPackage: typeof check) {
  const sample: Query[] = JSON.parse(readFileSync("tools/repo-scan/canary-sample.json", "utf8"));
  const pins: { components: Query[] }[] = JSON.parse(
    readFileSync("tests/action-canary/pinned-action-refs.json", "utf8"),
  );
  const corpus = sample.map(({ purl, version, rule }) => ({
    purl,
    version,
    category: rule ? "source" : "range",
    expected: rule ?? (version.startsWith("0.0.0") ? undefined : distroRules.get(purl)),
  }));
  for (const { components } of pins) {
    for (const { purl, version } of components)
      corpus.push({ purl, version, category: "identity", expected: undefined });
  }
  corpus.push(
    { category: "identity", purl: "pkg:npm/%40example/uuid", version: "8.3.2", expected: undefined },
    { category: "range", purl: "pkg:npm/uuid", version: "11.0.0", expected: undefined },
  );
  for (const [artifact, upper] of [
    ["hibernate-core", "8.0.0.Beta1"],
    ["hibernate-validator", "9.0.0.Beta3"],
  ] as const) {
    const purl = "pkg:maven/org.hibernate/" + artifact;
    corpus.push(
      { category: "evaluation", purl, version: upper, expected: `java.maven.org.hibernate.${artifact}.relocated` },
      { category: "evaluation", purl, version: upper + "+vendor", expected: undefined },
    );
  }
  const failures = [];
  let negatives = 0;
  for (const query of corpus) {
    const { purl, version, expected } = query;
    const { status, matches } = checkPackage(purl, version, { asOf: "2026-12-19" });
    const ids = matches.map((match) => match.ruleId);
    if (!expected) negatives++;
    if (
      expected ? status === "ok" || !ids.includes(expected) : (status !== "ok" && status !== "no-data") || ids.length
    ) {
      failures.push({ ...query, status, ids });
    }
  }
  return { negatives, positives: corpus.length - negatives, failures };
}
