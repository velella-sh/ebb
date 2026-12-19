import { metric } from "../metrics/header.js";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { schemaFindings } from "../importers/terraform-schema-diff.js";
import { terraformBlockPurl } from "../importers/terraform-3.js";
import type { DraftRegistry } from "../importers/types.js";
import { blockKinds, providerNames, readProviderSnapshots } from "../importers/terraform-schema.js";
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
  pending: DraftRegistry["rules"] = [],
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
          pendingReview: pending
            .filter((rule) => rule.purl.startsWith(`pkg:generic/hashicorp/terraform-provider-${provider}/`))
            .map(({ id, purl, event, vers }) => ({ id, purl, event, vers })),
          findings: blocks.map((row) => {
            const rule = mapped(row);
            const draft = pending.find(
              (item) => item.purl === terraformBlockPurl(row.provider, row.kind, row.name) && item.event === row.event,
            );
            const reason =
              row.event === "deprecated"
                ? "First deprecated provider version and reviewed source evidence needed."
                : "Reviewed resource identity and corroborating upgrade evidence needed.";
            return {
              ...row,
              ...(rule
                ? { ruleId: rule.ruleId }
                : draft
                  ? { pendingRuleId: draft.id, reason: "Evidence verification pending." }
                  : { reason }),
            };
          }),
        },
      ];
    }),
  );
}

if (process.argv[1] && basename(process.argv[1]) === "terraform-deprecations.js") {
  const [snapshotDirectory, reviewedPath, pendingPath] = process.argv.slice(2);
  if (!snapshotDirectory)
    throw new Error(
      "Usage: terraform-deprecations <snapshot directory> [reviewed rules.json or -] [pending drafts.json]",
    );
  const snapshots = await readProviderSnapshots(snapshotDirectory);
  const reviewed: ReviewedRule[] =
    reviewedPath && reviewedPath !== "-" ? JSON.parse(await readFile(reviewedPath, "utf8")) : [];
  const pending: DraftRegistry["rules"] = pendingPath
    ? (JSON.parse(await readFile(pendingPath, "utf8")) as DraftRegistry).rules
    : [];
  process.stdout.write(
    `${JSON.stringify(metric(terraformDeprecationCoverage(snapshots, reviewed, pending)), null, 2)}\n`,
  );
}
