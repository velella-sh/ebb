import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { FormError, type Form } from "./parse.js";
export function target(form: Form, rules: Rule[]) {
  const matches = rules.filter(
    (r) => r.purl === form.purl && r.ecosystem === form.ecosystem && (!form.id || r.id === form.id),
  );
  if (matches.length !== 1) throw new FormError("Provide a unique Rule ID matching the PURL and ecosystem.");
  const old = matches[0]!;
  if (old.sources.length !== 1 || old.usage || old["x-release-line-deadlines"])
    throw new FormError("This complex rule needs manual review. Link the affected source and field.");
  return old;
}
export function changes(old: Rule, next: Rule) {
  const fields = ["vers", "event", "deadline"] as const;
  const before = { vers: old.vers, event: old.event, deadline: old.deadline, source: old.sources[0]!.url };
  const after = { vers: next.vers, event: next.event, deadline: next.deadline, source: next.sources[0]!.url };
  const diff = ([...fields, "source"] as const).filter((k) => before[k] !== after[k]);
  if (diff.length !== 1) throw new FormError("Correct one of VERS, event, deadline or source per issue.");
  const key = diff[0]!;
  return (
    "- `" +
    old.id +
    "` " +
    key +
    " changed from `" +
    (before[key] ?? "unspecified") +
    "` to `" +
    (after[key] ?? "unspecified") +
    "`."
  );
}
