import { metric } from "../metrics/header.js";
import { readFileSync, writeFileSync } from "node:fs";
import { parseDocument, isSeq } from "yaml";
import type { RegistryV2Rule } from "../../src/registry.js";
import { generatePredictions, predictionFile } from "../predict/generate.js";
import { loadAudit } from "../purl/purl-audit.js";
import { extract } from "../vendor-drift/extract.js";
import { dateLocators, type Locators } from "../vendor-drift/locator.js";
import { FormError } from "./parse.js";

// Only extend existing watched tables after the live claim and archive gates passed.
export function trackDeadline(locators: Locators, rule: RegistryV2Rule, version: string, body: string) {
  const selectors = dateLocators(locators)[rule.sources[0]!.url];
  if (!rule.deadline || !selectors || selectors.some((s) => s.targets.some((t) => t.ruleId === rule.id))) return false;
  const lines = version
    .split(".")
    .slice(0, 3)
    .map((_, index, parts) => parts.slice(0, index + 1).join("."));
  const matches = selectors.flatMap((selector) =>
    selector.kind !== "html-table"
      ? []
      : lines.flatMap((line) => {
          const target = { ruleId: rule.id, line };
          const [result] = extract(body, { ...selector, targets: [target] });
          return result && "date" in result && result.date.iso === rule.deadline ? [{ selector, target }] : [];
        }),
  );
  if (matches.length !== 1)
    throw new FormError(
      "The watched source needs one unambiguous release line and date. Check the matching version and deadline.",
    );
  const { selector, target } = matches[0]!;
  selector.targets.push(target);
  return true;
}

export async function refreshIndexes(rule: RegistryV2Rule, version: string, body: string) {
  const files = [predictionFile];
  writeFileSync(predictionFile, await generatePredictions("."));
  if (rule.purl.startsWith("pkg:generic/")) {
    const path = "metrics/purl/remaining.json";
    writeFileSync(path, JSON.stringify(metric(loadAudit(".").remaining()), null, 2) + "\n");
    files.push(path);
  }
  const path = "tools/vendor-drift/locators.json";
  const original = readFileSync(path, "utf8");
  const locators = JSON.parse(original) as Locators;
  if (trackDeadline(locators, rule, version, body)) {
    const url = rule.sources[0]!.url;
    const node = parseDocument(original).get(url, true);
    if (!isSeq(node) || !node.range) throw Error("Expected a list of monitored tables");
    const [start, end] = node.range;
    const tables = JSON.stringify(locators[url], null, 2).replaceAll("\n", "\n  ");
    writeFileSync(path, original.slice(0, start) + tables + original.slice(end));
    files.push(path);
  }
  return files;
}
