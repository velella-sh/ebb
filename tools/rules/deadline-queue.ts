// List the dates due within 90 days and whether the sources were read again inside that window.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { metric } from "../metrics/header.js";
import { loadRegistries } from "../sources/check-sources.js";

const WINDOW_DAYS = 90;
const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

export function deadlineQueue(rules: readonly RegistryV2Rule[], day: string) {
  const end = shift(day, WINDOW_DAYS);
  return rules
    .flatMap((rule) => {
      const [deadline] = [rule.deadline, ...Object.values(rule.releaseLineDeadlines ?? {})]
        .filter((date): date is string => !!date && date >= day && date <= end)
        .sort();
      if (!deadline) return [];
      // The oldest access counts: one fresh source does not confirm what another one says.
      const lastConfirmed = rule.sources.map(({ accessedAt }) => accessedAt ?? "").sort()[0] || null;
      const confirmed = !!lastConfirmed && lastConfirmed >= shift(deadline, -WINDOW_DAYS);
      return [{ id: rule.id, deadline, lastConfirmed, confirmed }];
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.id.localeCompare(b.id));
}

async function run() {
  const { values } = parseArgs({ options: { day: { type: "string" }, out: { type: "string" } } });
  const day = values.day ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(day)) throw new Error("Provide a valid UTC --day.");
  const registries = await loadRegistries("registry");
  const items = deadlineQueue(
    registries.flatMap(({ registry }) => registry.rules),
    day,
  );
  const text = `${JSON.stringify(metric({ date: day, windowDays: WINDOW_DAYS, items }), null, 2)}\n`;
  if (!values.out) return void process.stdout.write(text);
  await mkdir(dirname(values.out), { recursive: true });
  await writeFile(values.out, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
