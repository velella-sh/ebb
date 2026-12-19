import { genericPolicyError } from "../purl/generic-policy.js";
import type { RuleLintIssue } from "../../src/rule-lint.js";
import { canonicalByLegacy } from "../importers/canonical.js";
import type { RuleCheck } from "./index.js";

// A rule must be stored under the canonical identity once Ebb accepts one for its component.
// Legacy keys keep matching through the alias table, so this protects only the stored key.
const checkIdentity = (({ file, rule }) => {
  const purl = typeof rule.purl === "string" ? rule.purl : "";
  const message = genericPolicyError(purl, rule.ecosystem);
  if (message)
    return {
      issues: [
        {
          file,
          line: 1,
          ruleId: rule.id,
          message,
          hint: "Use the reviewed spelling in docs/identifiers.md or document a new inventory entry.",
        },
      ],
    };
  const canonical = canonicalByLegacy().get(purl);
  if (!canonical) return {};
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
