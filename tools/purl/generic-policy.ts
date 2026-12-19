import { readFileSync } from "node:fs";
import { createCanonicalAliases } from "../../src/purl-alias-data.js";
import { metricItems } from "../metrics/header.js";

const aliases = createCanonicalAliases();
const prefix = "pkg:generic/";
const scoped = new Set(["kubernetes", "serverless", "ci-images", "container"]);
const reserved = new Set(["kubernetes", "azure-pipelines"]);
const reviewed = new Set<string>();

try {
  const entries: { purl: string; reasonClass: string }[] = metricItems(
    readFileSync("metrics/purl/remaining.json", "utf8"),
  );
  for (const { purl, reasonClass } of entries) {
    if (!reasonClass) continue;
    reviewed.add(purl);
    if (reasonClass === "managed-service" || reasonClass === "operating-system-distribution") {
      reserved.add(purl.slice(prefix.length).split("/")[0]!);
    }
  }
} catch (error) {
  // Review sandboxes may omit metrics. The alias checks still apply there.
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

export function genericPolicyError(purl: string, ecosystem: unknown): string | undefined {
  if (!purl.startsWith(prefix)) return;
  const stored = aliases.get(purl);
  if (stored) return `Use the stored identity ${stored} instead of its query alias ${purl}`;
  if (!reviewed.size || reviewed.has(purl)) return;
  const parts = purl.slice(prefix.length).toLowerCase().split("/");
  if (scoped.has(String(ecosystem)) || parts.some((part) => reserved.has(part))) {
    return `Unreviewed generic identity ${purl}. Check namespace and case against metrics/purl/remaining.json`;
  }
}
