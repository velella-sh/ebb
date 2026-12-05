import { purlIdentity } from "../../src/purl.js";
import { isIsoDate } from "../../src/registry.js";
import type { RuleLintIssue } from "../../src/rule-lint.js";
import { releaseLineFromVers, ruleCoversLineRange } from "../../src/rule-versions.js";
import { loadExpectedRuntimes, type ExpectedRuntime } from "../coverage/runtimes.js";

import type { RuleChange, RuleCheck } from "./index.js";

const END_EVENTS = new Set(["end-of-life", "end-of-support", "scheduled-end-of-life", "end-of-extended-support"]);

/** Compatible with the offline rule-check runner's RuleCheck signature. */
export function checkReleaseLines({ file, rule, before }: RuleChange, expected: readonly ExpectedRuntime[]) {
  const issues: RuleLintIssue[] = [];
  const warnings: RuleLintIssue[] = [];
  if (before === rule) return { issues, warnings };
  const { purl, vers, event } = rule;
  if (typeof purl !== "string" || typeof vers !== "string" || typeof event !== "string" || !END_EVENTS.has(event)) {
    return { issues, warnings };
  }
  try {
    const line = releaseLineFromVers(vers);
    if (line && line.id !== "*") return { issues, warnings };
    const identity = purlIdentity(purl);
    const product = expected.find(
      (entry) =>
        purlIdentity(entry.purl) === identity ||
        (entry.officialImage !== undefined && purlIdentity(entry.officialImage.purl) === identity),
    );
    if (!product) return { issues, warnings };
    const covered = product.lines.filter((line) => ruleCoversLineRange(vers, line.lineVers));
    if (covered.length < 2) return { issues, warnings };
    const map = rule["x-release-line-deadlines"];
    const missing = covered.filter((line) => {
      const end = event === "end-of-extended-support" ? line.extendedEnd : line.end;
      // Vendor labels such as Ubuntu 20.04 use leading zeroes; registry keys do not.
      const key = line.id.replace(/\b0+(?=\d)/g, "");
      return (
        end?.precision === "day" &&
        (map === null || typeof map !== "object" || !isIsoDate((map as Record<string, unknown>)[key]))
      );
    });
    if (missing.length === 0) return { issues, warnings };
    (before === undefined ? issues : warnings).push({
      file,
      line: 1,
      ruleId: rule.id,
      message: `Grouped rule is missing line dates for ${missing.map(({ id }) => id).join(", ")}`,
      hint: "Use x-release-line-deadlines for the days documented in the reviewed vendor schedule.",
    });
  } catch {
    // The main registry linter reports malformed purls and VERS independently.
  }
  return { issues, warnings };
}

const expected = await loadExpectedRuntimes(undefined, true);
const check: RuleCheck = (change) => checkReleaseLines(change, expected);
export default check;
