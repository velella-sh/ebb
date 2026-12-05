import { ImporterError } from "./types.js";
import type { Importer } from "./types.js";

export const TERRAFORM_REGISTRY = "https://registry.terraform.io/";

/** Major-version upgrade guides to read, sorted by provider. Keep this small and evidence-driven. */
export const PROVIDER_GUIDES = [
  {
    provider: "aws",
    title: "Terraform AWS Provider Version 6 Upgrade Guide",
    path: "terraform-provider-aws/main/website/docs/guides/version-6-upgrade.html.markdown",
  },
  {
    provider: "azurerm",
    title: "Terraform AzureRM Provider Version 4.0 Upgrade Guide",
    path: "terraform-provider-azurerm/main/website/docs/guides/4.0-upgrade-guide.html.markdown",
  },
  {
    provider: "google",
    title: "Terraform Google Provider Version 6.0.0 Upgrade Guide",
    path: "terraform-provider-google/main/website/docs/guides/version_6_upgrade.html.markdown",
  },
] as const;

export const guideUrl = (path: string) => `https://raw.githubusercontent.com/hashicorp/${path}`;
export const MAXIMUM_GUIDE_BYTES = 512 * 1024;

const LIFECYCLE_WORD =
  /\b(discontinu\w*|end(?:s|ing)?(?:[- ]of)?[- ](?:support|life)|retire\w*|sunset\w*|shut(?:s|ting)? down)\b/i;
const FULL_DATE =
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/;

/** Lines of a guide that state a dated lifecycle event, trimmed for a note. Pure and bounded. */
export function datedStatements(text: string): string[] {
  const statements: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.length > 2000 || !LIFECYCLE_WORD.test(line) || !FULL_DATE.test(line)) continue;
    const plain = line
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*`]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    statements.push(plain.length > 200 ? `${plain.slice(0, 197)}...` : plain);
  }
  return statements;
}

export interface GuideReplacement {
  kind: "resource" | "data-source";
  name: string;
  attribute?: string;
  replacement: string;
  source: string;
}

/** Read explicit, single-target replacement directives within their named Markdown section. */
export function guideReplacements(text: string, provider: string, source: string): GuideReplacement[] {
  const sections: Array<{
    depth: number;
    slug: string;
    kind?: GuideReplacement["kind"];
    name?: string;
    attribute?: string;
  }> = [];
  const result = new Map<string, GuideReplacement | null>();
  let fence: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]?.[0];
    if (delimiter && (!fence || delimiter === fence)) {
      fence = fence ? undefined : delimiter;
      continue;
    }
    if (fence) continue;
    const heading = /^ {0,3}(#{2,6})\s+(.+)$/.exec(line);
    if (heading) {
      const depth = heading[1]!.length;
      while (sections.at(-1) && sections.at(-1)!.depth >= depth) sections.pop();
      const title = heading[2]!;
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9_ -]/g, "")
        .replace(/ +/g, "-");
      const attribute = /^`([a-z0-9_]+)` (?:Attribute|Argument)\b/i.exec(title)?.[1];
      const explicit = /^(resource|data source):\s*`?([a-z0-9_]+)/i.exec(title);
      const group = /^(?:removed|deprecated) (resources|data sources)\b/i.exec(title);
      const containing = [...sections].reverse().find((section) => section.kind);
      const bare = /^`([a-z0-9_]+)`$/.exec(title)?.[1];
      const kindText = explicit?.[1] ?? group?.[1];
      const kind = kindText
        ? kindText.toLowerCase().startsWith("data")
          ? "data-source"
          : "resource"
        : containing?.kind;
      const named = explicit?.[2] ?? bare;
      const name = named?.startsWith(`${provider}_`) ? named : attribute ? containing?.name : undefined;
      sections.push({
        depth,
        slug,
        ...(kind ? { kind } : {}),
        ...(name ? { name } : {}),
        ...(attribute ? { attribute } : {}),
      });
      continue;
    }
    const section = sections.at(-1);
    if (!section?.kind || !section.name) continue;
    const directive =
      /\bUse (?:the )?`([a-z0-9_]+)`(?: (?:resource|data source|argument|attribute|field))? instead\b|\b(?:superseded by|removed in favour of) (?:the )?`([a-z0-9_]+)`(?= (?:resource|data source|argument|attribute|field|and has been removed)\b|[.!])/i;
    const replacement = directive.exec(line);
    const target = replacement?.[1] ?? replacement?.[2];
    if (
      !target ||
      (!section.attribute && !target.startsWith(`${provider}_`)) ||
      target === (section.attribute ?? section.name)
    )
      continue;
    const item = {
      kind: section.kind,
      name: section.name,
      ...(section.attribute ? { attribute: section.attribute } : {}),
      replacement: target,
      source: `${source}#${section.slug}`,
    };
    const key = `${section.kind}/${section.name}/${section.attribute ?? ""}`;
    const existing = result.get(key);
    if (existing === undefined) result.set(key, item);
    else if (existing?.replacement !== target) result.set(key, null);
  }
  return [...result.values()].filter((item): item is GuideReplacement => item !== null);
}

/**
 * Reads the major-version upgrade guides of the aws, azurerm, and google providers. The guides describe
 * resource and argument changes, not how long a provider version is supported, and a newer major
 * existing is never evidence that an older one is deprecated. So this importer drafts no provider
 * version rule. It reports each dated service-lifecycle statement a guide makes, for a reviewer to
 * use when writing a rule that a detector can actually match.
 */
export const terraformProviderGuidesImporter: Importer = {
  id: "terraform-2",
  ecosystem: "terraform",
  description: "Dated lifecycle statements in the major upgrade guides of the aws, azurerm, and google providers",
  sources: [
    { title: "Terraform Registry", url: TERRAFORM_REGISTRY },
    ...PROVIDER_GUIDES.map((guide) => ({
      title: guide.title,
      url: `https://github.com/hashicorp/${guide.path.replace("/main/", "/blob/main/")}`,
    })),
  ],

  async import(context) {
    const notes: string[] = [];
    for (const guide of PROVIDER_GUIDES) {
      const url = guideUrl(guide.path);
      const text = await context.fetchText(url);
      if (text.length > MAXIMUM_GUIDE_BYTES) {
        throw new ImporterError(`GET ${url} returned more than ${MAXIMUM_GUIDE_BYTES} bytes.`);
      }
      const replacements = guideReplacements(
        text,
        guide.provider,
        `https://github.com/hashicorp/${guide.path.replace("/main/", "/blob/main/")}`,
      );
      const statements = datedStatements(text);
      if (statements.length === 0) {
        notes.push(`${guide.provider}: ${guide.title} has no dated lifecycle statement.`);
      } else
        notes.push(
          `${guide.provider}: ${guide.title} states ${statements.length} dated lifecycle event(s) for services or resources, none for a provider version.`,
        );
      for (const statement of statements) notes.push(`  ${guide.provider}: ${statement}`);
      for (const item of replacements) {
        notes.push(
          `  ${item.kind} ${item.name}${item.attribute ? `.${item.attribute}` : ""} → ${item.replacement} (${item.source})`,
        );
      }
    }
    return { rules: [], notes };
  },
};
