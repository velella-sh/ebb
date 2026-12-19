import { metricItems } from "../metrics/header.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RuleLintIssue } from "../../src/rule-lint.js";
import { canonicalByLegacy } from "../importers/canonical.js";
import type { RuleCheck } from "./index.js";

let listed: ReadonlySet<string> | undefined;

// Identities that keep a generic key with a reviewed reason in metrics/purl/remaining.json.
function remainingIdentities(): ReadonlySet<string> {
  if (listed) return listed;
  let entries: { purl: string; reasonClass?: string }[];
  try {
    entries = metricItems(readFileSync(join(process.cwd(), "metrics/purl/remaining.json"), "utf8"));
  } catch (error) {
    // A checkout without the inventory (for example a review sandbox) lists no exceptions.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Set();
    throw error;
  }
  listed = new Set(entries.filter(({ reasonClass }) => reasonClass).map(({ purl }) => purl));
  return listed;
}

// A rule must be stored under the canonical identity once Ebb accepts one for its component.
// Legacy keys keep matching through the alias table, so this protects only the stored key.
const checkIdentity = (({ file, rule }) => {
  const purl = typeof rule.purl === "string" ? rule.purl : "";
  const canonical = canonicalByLegacy().get(purl);
  if (!canonical || remainingIdentities().has(purl)) return {};
  const issue: RuleLintIssue = {
    file,
    line: 1,
    ruleId: rule.id,
    message: `Rule stores the legacy key ${purl} but ${canonical} is the accepted canonical identity`,
    hint: `Set purl to ${canonical}. Legacy queries keep matching through the alias table.`,
  };
  return { issues: [issue] };
}) satisfies RuleCheck;

export default checkIdentity;
