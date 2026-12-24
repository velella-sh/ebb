import type { LifecycleEvent, RegistryV2Rule } from "../../src/registry.js";
import type { DraftRule } from "./types.js";

export function vendorLineRule(
  ecosystem: string,
  purl: string,
  id: string,
  name: string,
  line: string,
  deadline: string,
  today: string,
  source: DraftRule["sources"][number],
  effectiveEvent: LifecycleEvent = "end-of-life",
): DraftRule {
  const values = line.split(".").map(Number);
  const next = values.map((value, i) => value + Number(i === values.length - 1));
  const bound = (parts: number[]) =>
    ecosystem === "database" ? parts.join(".") : [...parts, 0, 0].slice(0, 3).join(".");
  const scheduled = deadline >= today && (effectiveEvent === "end-of-life" || effectiveEvent === "end-of-support");
  return {
    id,
    ecosystem,
    purl,
    vers: `vers:${ecosystem === "database" ? "intdot" : "semver"}/>=${bound(values)}|<${bound(next)}`,
    event: scheduled ? "scheduled-end-of-life" : effectiveEvent,
    deadline,
    title: `${name} ${line} ${effectiveEvent.replaceAll("-", " ")}`,
    summary: `${source.title} gives ${deadline} as the ${effectiveEvent.replaceAll("-", " ")} date for ${name} ${line}.`,
    severity: scheduled || effectiveEvent === "end-of-active-support" ? "low" : "high",
    sources: [source],
  };
}

/** Distinct phases can share one range. The evidence gates verify each phase's date. */
export function vendorPhasePair(left: RegistryV2Rule, right: RegistryV2Rule) {
  if (left.purl !== right.purl || left.vers !== right.vers || !left.deadline || !right.deadline) return false;
  const [first, last] = left.deadline < right.deadline ? [left, right] : [right, left];
  // Rails can end bug fixes and security fixes on the same day, as it did for 8.0.
  if (left.purl === "pkg:gem/rails") {
    const [active, security] = left.event === "end-of-active-support" ? [left, right] : [right, left];
    return (
      active.event === "end-of-active-support" &&
      (security.event === "scheduled-end-of-life" || security.event === "end-of-life") &&
      active.deadline! <= security.deadline!
    );
  }
  if (first.deadline === last.deadline) return false;
  if (left.purl === "pkg:generic/debian" || left.purl === "pkg:gem/rails")
    return (
      first.event === "end-of-active-support" &&
      (last.event === "scheduled-end-of-life" || last.event === "end-of-life")
    );
  if (left.purl === "pkg:generic/aws-rds/postgres")
    return (
      (first.event === "scheduled-end-of-life" || first.event === "end-of-support") &&
      last.event === "end-of-extended-support"
    );
  return false;
}
