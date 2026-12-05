import { compareStrictSemver } from "../../src/vers/semver.js";
import { blockKinds, providerNames } from "./terraform-schema.js";
import type { BlockKind, ProviderSnapshot, TerraformProvider } from "./terraform-schema.js";

export interface ProviderFinding {
  provider: TerraformProvider;
  kind: BlockKind;
  name: string;
  attribute?: string;
  event: "deprecated" | "removed";
  /** First observed flag or first stable release of the next major that lacks the block. */
  version: string;
  previousVersion?: string;
  description?: string;
  source: string;
}

const registry = "https://registry.terraform.io/providers/hashicorp";

function finding(
  snapshot: ProviderSnapshot,
  kind: BlockKind,
  name: string,
  event: ProviderFinding["event"],
  details: Pick<ProviderFinding, "attribute" | "description" | "previousVersion">,
): ProviderFinding {
  const { provider, version } = snapshot;
  const type = kind === "resource_schemas" ? "resources" : "data-sources";
  const nameWithoutPrefix = name.startsWith(`${provider}_`) ? name.slice(provider.length + 1) : name;
  const source =
    event === "removed"
      ? `https://github.com/hashicorp/terraform-provider-${provider}/releases/tag/v${version}`
      : `${registry}/${provider}/${version}/docs/${type}/${nameWithoutPrefix}`;
  return { provider, kind, name, event, version, ...details, source };
}

export function schemaFindings(snapshots: readonly ProviderSnapshot[]): ProviderFinding[] {
  const findings: ProviderFinding[] = [];
  for (const provider of providerNames) {
    const ordered = snapshots.filter((snapshot) => snapshot.provider === provider);
    ordered.sort((a, b) => compareStrictSemver(a.version, b.version));
    if (new Set(ordered.map(({ version }) => version)).size !== ordered.length) {
      throw new Error(`Duplicate Terraform schema snapshot for ${provider}`);
    }
    const firstDeprecations = new Set<string>();
    for (const [index, snapshot] of ordered.entries()) {
      const previous = ordered[index - 1];
      const nextMajor =
        previous &&
        /^\d+\.0\.0$/.test(snapshot.version) &&
        Number(snapshot.version.split(".")[0]) === Number(previous.version.split(".")[0]) + 1;
      for (const kind of blockKinds) {
        for (const [name, block] of Object.entries(snapshot[kind])) {
          const deprecated = (description: string | undefined, attribute?: string) => {
            const key = `${kind}/${name}/${attribute ?? ""}`;
            if (firstDeprecations.has(key)) return;
            firstDeprecations.add(key);
            const previousBlock = previous?.[kind][name];
            // A prior schema only bounds the onset when it actually contains the same item.
            const older = attribute ? previousBlock?.attributes[attribute] : previousBlock;
            findings.push(
              finding(snapshot, kind, name, "deprecated", {
                ...(attribute ? { attribute } : {}),
                ...(description ? { description } : {}),
                ...(previous && older ? { previousVersion: previous.version } : {}),
              }),
            );
          };
          if (block.deprecated) deprecated(block.description);
          for (const [attribute, info] of Object.entries(block.attributes)) {
            if (info.deprecated) deprecated(info.description, attribute);
          }
        }
        if (!nextMajor) continue;
        for (const [name, block] of Object.entries(previous[kind])) {
          const current = snapshot[kind][name];
          const previousVersion = previous.version;
          if (!current) {
            findings.push(finding(snapshot, kind, name, "removed", { previousVersion }));
            continue;
          }
          for (const attribute of Object.keys(block.attributes)) {
            if (!Object.hasOwn(current.attributes, attribute)) {
              findings.push(finding(snapshot, kind, name, "removed", { previousVersion, attribute }));
            }
          }
        }
      }
    }
  }
  return findings;
}
