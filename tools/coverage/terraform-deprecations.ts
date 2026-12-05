import { readFile, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { schemaFindings } from "../importers/terraform-schema-diff.js";
import { blockKinds, providerNames } from "../importers/terraform-schema.js";
import type { BlockKind, ProviderSnapshot, TerraformProvider } from "../importers/terraform-schema.js";

interface ReviewedRule {
  provider: TerraformProvider;
  kind: BlockKind;
  name: string;
  event: "deprecated" | "removed";
  ruleId: string;
}

export function terraformDeprecationCoverage(
  snapshots: readonly ProviderSnapshot[],
  reviewed: readonly ReviewedRule[],
) {
  const findings = schemaFindings(snapshots);
  return Object.fromEntries(
    providerNames.map((provider) => {
      const rows = findings.filter((row) => row.provider === provider);
      const blocks = rows.filter((row) => !row.attribute);
      const mapped = (row: (typeof blocks)[number]) =>
        reviewed.find(
          (rule) =>
            rule.provider === provider && rule.kind === row.kind && rule.name === row.name && rule.event === row.event,
        );
      return [
        provider,
        {
          versions: snapshots
            .filter((snapshot) => snapshot.provider === provider)
            .map(({ version }) => version)
            .sort(),
          totals: Object.fromEntries(
            blockKinds.map((kind) => [
              kind,
              {
                deprecated: blocks.filter((row) => row.kind === kind && row.event === "deprecated").length,
                removed: blocks.filter((row) => row.kind === kind && row.event === "removed").length,
                covered: blocks.filter((row) => row.kind === kind && mapped(row)).length,
              },
            ]),
          ),
          deprecatedAttributes: rows.filter((row) => row.attribute && row.event === "deprecated").length,
          removedAttributes: rows.filter((row) => row.attribute && row.event === "removed").length,
          findings: blocks.map((row) => {
            const rule = mapped(row);
            const reason =
              row.event === "deprecated"
                ? "First deprecated provider version and reviewed source evidence needed."
                : "Reviewed resource identity and corroborating upgrade evidence needed.";
            return { ...row, ...(rule ? { ruleId: rule.ruleId } : { reason }) };
          }),
        },
      ];
    }),
  );
}

if (process.argv[1] && basename(process.argv[1]) === "terraform-deprecations.js") {
  const [snapshotDirectory, reviewedPath] = process.argv.slice(2);
  if (!snapshotDirectory) throw new Error("Usage: terraform-deprecations <snapshot directory> [reviewed rules.json]");
  const files = (await readdir(snapshotDirectory)).filter((file) => file.endsWith(".json")).sort();
  if (!files.length) throw new Error("No Terraform schema snapshots found");
  const snapshots = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(join(snapshotDirectory, file), "utf8")) as ProviderSnapshot),
  );
  const reviewed: ReviewedRule[] = reviewedPath ? JSON.parse(await readFile(reviewedPath, "utf8")) : [];
  process.stdout.write(`${JSON.stringify(terraformDeprecationCoverage(snapshots, reviewed), null, 2)}\n`);
}
