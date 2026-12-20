import { createInterface } from "node:readline";
import { resolveCpe } from "../../src/cpe.js";
import { createEbb } from "@velella/ebb/create";
import type { RegistryV2Rule } from "@velella/ebb/registry";

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const { cpe, rules } = JSON.parse(line) as { cpe: string; rules?: RegistryV2Rule[] };
  const resolved = resolveCpe(cpe);
  const result = rules && createEbb({ ecosystems: [rules] }).check(cpe);
  const matchedRuleIds = result ? result.matches.map(({ ruleId }) => ruleId) : undefined;
  process.stdout.write(`${JSON.stringify({ ...resolved, matchedRuleIds })}\n`);
}
