import { compareStrictSemver } from "../../src/vers/semver.js";
import type { BlockKind, ProviderSnapshot, TerraformProvider } from "./terraform-schema.js";
import type { DraftRule, Importer } from "./types.js";

export function terraformBlockPurl(provider: TerraformProvider, kind: BlockKind, name: string, attribute?: string) {
  const block = kind === "resource_schemas" ? "resource" : "data-source";
  return `pkg:generic/hashicorp/terraform-provider-${provider}/${block}${attribute ? "-attribute" : ""}/${name}${attribute ? `.${attribute}` : ""}`;
}

type Source = Omit<DraftRule["sources"][number], "accessedAt">;
interface Evidence {
  provider: TerraformProvider;
  kind: BlockKind;
  name: string;
  attribute?: string;
  event: "deprecated" | "removed";
  since: string;
  deadline: string;
  replacement: string;
  sources: Source[];
}

function source(
  title: string,
  provider: TerraformProvider,
  revision: string,
  path: string,
  archivedAt: string,
  section?: string,
): Source {
  const repository = `hashicorp/terraform-provider-${provider}`;
  return {
    title,
    url: `https://github.com/${repository}/blob/${revision}/${path}${section ? `#${section}` : ""}`,
    archiveUrl: `https://raw.githubusercontent.com/${repository}/${revision}/${path}`,
    archivedAt,
  };
}

const aws4 = "7a0664683357fe4a515dc90fa48ec7751ab69cd9";
const aws6 = "887f72b40b1d74adbb77b5fc7cf70acd2058064a";
const evidence: readonly Evidence[] = [
  ...(["resource_schemas", "data_source_schemas"] as const).map((kind): Evidence => {
    const resource = kind === "resource_schemas";
    return {
      provider: "aws",
      kind,
      name: "aws_s3_bucket_object",
      event: "deprecated",
      since: "4.0.0",
      deadline: "2022-02-10",
      replacement: "aws_s3_object",
      sources: [
        source(
          "AWS S3 object documentation",
          "aws",
          aws4,
          `website/docs/${resource ? "r" : "d"}/s3_bucket_object.html.markdown`,
          "2022-02-10",
        ),
        source(
          "AWS v4 upgrade guide",
          "aws",
          aws4,
          "website/docs/guides/version-4-upgrade.html.md",
          "2022-02-10",
          `${resource ? "resource" : "data-source"}-aws_s3_bucket_object`,
        ),
      ],
    };
  }),
  {
    provider: "aws",
    kind: "resource_schemas",
    name: "aws_api_gateway_deployment",
    attribute: "invoke_url",
    event: "removed",
    since: "6.0.0",
    deadline: "2025-06-18",
    replacement: "aws_api_gateway_stage",
    sources: [
      source("AWS v6 release changelog", "aws", aws6, "CHANGELOG.md", "2025-06-18"),
      source(
        "AWS v6 upgrade guide",
        "aws",
        aws6,
        "website/docs/guides/version-6-upgrade.html.markdown",
        "2025-06-18",
        "resource-aws_api_gateway_deployment",
      ),
    ],
  },
  {
    provider: "azurerm",
    kind: "resource_schemas",
    name: "azurerm_graph_account",
    event: "removed",
    since: "4.0.0",
    deadline: "2024-08-22",
    replacement: "azurerm_graph_services_account",
    sources: [
      source(
        "AzureRM v3 Graph Account documentation",
        "azurerm",
        "42a67742eb980e14eeab4ca0ed98d5c38c0fe414",
        "website/docs/r/graph_account.html.markdown",
        "2025-02-28",
      ),
      source(
        "AzureRM v4 upgrade guide",
        "azurerm",
        "83622ed3ea75ef9dbbe6faf34b33473b21f10cca",
        "website/docs/guides/4.0-upgrade-guide.html.markdown",
        "2024-08-22",
        "azurerm_graph_account",
      ),
    ],
  },
  {
    provider: "google",
    kind: "resource_schemas",
    name: "google_beyondcorp_application",
    event: "removed",
    since: "7.0.0",
    deadline: "2025-08-26",
    replacement: "google_beyondcorp_security_gateway_application",
    sources: [
      source(
        "Google v6 BeyondCorp Application documentation",
        "google",
        "956f510990a78614a06730c34e93779171c5e8f7",
        "website/docs/r/beyondcorp_application.html.markdown",
        "2025-09-19",
      ),
      source(
        "Google v7 upgrade guide",
        "google",
        "77b58540aa711f6b49a5d8b39fa3b25111b037cf",
        "website/docs/guides/version_7_upgrade.html.markdown",
        "2025-08-25",
        "resource-google_beyondcorp_application-is-now-removed",
      ),
    ],
  },
];

export function terraformSchemaImporter(snapshots: readonly ProviderSnapshot[]): Importer {
  return {
    id: "terraform-3",
    ecosystem: "terraform",
    description: "Draft exact provider component ranges from captured schemas and pinned migration evidence",
    sources: [{ title: "HashiCorp Terraform Registry", url: "https://registry.terraform.io/" }],
    async import({ now }) {
      if (!snapshots.length) throw new Error("terraform-3 needs captured provider schemas; use --terraform-snapshots.");
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      for (const row of evidence) {
        const { provider, kind, name, attribute, event, since, deadline, replacement, sources } = row;
        const observations = snapshots
          .filter((snapshot) => snapshot.provider === provider && compareStrictSemver(snapshot.version, since) >= 0)
          .sort((a, b) => compareStrictSemver(a.version, b.version));
        const latest = observations.at(-1)?.version;
        const supports = observations.every((snapshot) => {
          const block = snapshot[kind][name];
          if (event === "deprecated") return block?.deprecated === true;
          return attribute ? block !== undefined && !Object.hasOwn(block.attributes, attribute) : !block;
        });
        const purl = terraformBlockPurl(provider, kind, name, attribute);
        if (!latest || !supports) {
          notes.push(`${purl}: the captured schemas do not corroborate the pinned statement.`);
          continue;
        }
        const label = attribute ? `${name}.${attribute}` : name;
        rules.push({
          id: `terraform.provider.${provider}.${attribute ? "attribute" : kind === "resource_schemas" ? "resource" : "data-source"}.${label.replaceAll("_", "-")}.${event}`,
          ecosystem: "terraform",
          purl,
          vers: since === latest ? `vers:semver/${since}` : `vers:semver/>=${since}|<=${latest}`,
          event,
          title: `${label} was ${event} in Terraform ${provider} ${since}`,
          summary: `HashiCorp's Terraform ${provider} documentation records this ${event === "removed" ? "removal" : "deprecation"} starting at provider version ${since}. The range ends at the newest corroborating provider schema.`,
          severity: event === "removed" ? "high" : "medium",
          deadline,
          replacements: [
            { purl: terraformBlockPurl(provider, kind, replacement), name: replacement, kind: "successor" },
          ],
          sources: sources.map((entry) => ({ ...entry, accessedAt: now.toISOString().slice(0, 10) })),
          confidence: "likely",
          confidenceNote: "Release and schema evidence are available. Verification of the affected bounds is pending.",
        });
      }
      return { rules, notes };
    },
  };
}
