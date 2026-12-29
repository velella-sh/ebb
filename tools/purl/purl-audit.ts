import { shardPath } from "../build/registry-shards.js";
import { jvmPolicies } from "../importers/jvm-vendors.js";
import { metricItems } from "../metrics/header.js";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parsePurl, purlIdentity } from "../../src/purl.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const githubDefinition =
  "https://github.com/package-url/purl-spec/blob/26671718c3da7225c582a94da319c0c6c3a60cf7/types/github-definition.json";
const typeIndex =
  "https://github.com/package-url/purl-spec/blob/70765e8fb475604072b9d476c2aae2d5df469a5b/purl-types-index.json";
const serviceProposal = "https://github.com/package-url/purl-spec/discussions/878";
const candidatesPath = "metrics/purl/candidates.json";
const aliasesPath = "registry/aliases.json";
// Registered types other than the generic fallback as listed at the pinned type-index revision above.
const registeredTypes = new Set(
  "alpm apk bazel bitbucket bitnami brew cargo chrome-extension cocoapods composer conan conda cpan cran deb docker gem git github golang hackage hex huggingface julia luarocks maven mlflow npm nuget oci opam otp pypi pub qpkg rpm spack swid swift vcpkg virtual vscode-extension yocto".split(
    " ",
  ),
);
const variantsPath = "registry/tables/image-variants.json";

// These are project-level GitHub release candidates, each tied to its upstream repository.
const existingRepositories: ReadonlyMap<string, string> = new Map([
  ["bun", "oven-sh/bun"],
  ["deno", "denoland/deno"],
  ["elixir", "elixir-lang/elixir"],
  ["erlang", "erlang/otp"],
  ["kubernetes", "kubernetes/kubernetes"],
  ["nodejs", "nodejs/node"],
  ["powershell", "PowerShell/PowerShell"],
  ["ruby", "ruby/ruby"],
  ["rust", "rust-lang/rust"],
  ["sbt", "sbt/sbt"],
  ["terraform", "hashicorp/terraform"],
]);

const managedServices: ReadonlySet<string> = new Set([
  "amazon-eks",
  "aws-aurora",
  "aws-elasticache",
  "aws-lambda-runtime",
  "aws-documentdb",
  "aws-glue",
  "aws-mq",
  "aws-msk",
  "aws-neptune",
  "aws-opensearch",
  "heroku-postgres",
  "aws-rds",
  "azure-aks",
  "azure-app-service",
  "azure-database-mysql",
  "azure-database-postgresql",
  "azure-functions",
  "azure-kubernetes-service",
  "github-rest-api",
  "google-ad-manager-soap-api",
  "google-appengine-runtime",
  "google-cloud-functions-runtime",
  "google-cloud-sql-mysql",
  "google-cloud-sql-postgresql",
  "google-gke",
  "google-kubernetes-engine",
]);

type RuleInput = Pick<RegistryV2Rule, "purl" | "ecosystem" | "sources"> & { id?: string };

interface RepositoryReview {
  purl: string;
  canonical: string | null;
  project: string;
  tags: string;
  checkedAt: string;
  reason: string;
}

export function readRepositoryReviews(root: string, commit?: string): RepositoryReview[] {
  const contents = commit
    ? git(root, "ls-tree", commit, "--", candidatesPath) && git(root, "show", `${commit}:${candidatesPath}`)
    : existsSync(join(root, candidatesPath)) && readFileSync(join(root, candidatesPath), "utf8");
  return contents ? (metricItems(contents) as RepositoryReview[]) : [];
}

interface CanonicalAlias {
  canonical: string;
  source: string;
  references: string[];
  reason: string;
}

export function canonicalRepositories(reviews: readonly RepositoryReview[] = []): Map<string, CanonicalAlias> {
  const repositories = new Map(
    Array.from(existingRepositories, ([name, repository]) => [
      `pkg:generic/${name}`,
      {
        canonical: purlIdentity(`pkg:github/${repository}`),
        source: githubDefinition,
        references: [githubDefinition, `https://github.com/${repository}`],
        reason: "Upstream repository with a reviewed equivalent release version scheme.",
      },
    ]),
  );
  for (const [stored, legacy, source] of [
    [
      "pkg:generic/azure-aks",
      "pkg:generic/azure-kubernetes-service",
      "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
    ],
    [
      "pkg:generic/google-gke",
      "pkg:generic/google-kubernetes-engine",
      "https://cloud.google.com/kubernetes-engine/docs/release-schedule",
    ],
  ] as const) {
    repositories.set(stored, {
      canonical: legacy,
      source,
      references: [source],
      reason: "Historical Terraform identity for the same managed Kubernetes service.",
    });
  }
  for (const review of reviews) {
    if (!review.canonical) continue;
    repositories.set(review.purl, {
      canonical: review.canonical,
      source: review.project,
      references: [githubDefinition, review.project, review.tags],
      reason: review.reason,
    });
  }
  return repositories;
}
interface Classification {
  class: "registered-type" | "proposed-type" | "no-confirmed-type";
  candidate: string | null;
  reason: string;
  references: string[];
}

const lexical = (a: string, b: string): number => (a < b ? -1 : Number(a > b));

function classify(
  purl: string,
  ecosystems: readonly string[],
  repositories: ReadonlyMap<string, CanonicalAlias>,
  reviews: ReadonlyMap<string, RepositoryReview>,
): Classification {
  const component = purl.slice("pkg:generic/".length);
  const repository = repositories.get(purl);
  if (repository && registeredTypes.has(parsePurl(repository.canonical).type)) {
    return {
      class: "registered-type",
      candidate: repository.canonical,
      reason: repository.reason,
      references: repository.references,
    };
  }

  if (managedServices.has(component.split("/", 1)[0] ?? "")) {
    return {
      class: "proposed-type",
      candidate: null,
      reason:
        "Managed service or hosted runtime selector. The service proposal may apply, pending a registered type and confirmed provider naming.",
      references: [serviceProposal, typeIndex],
    };
  }

  const rejected = reviews.get(purl);
  if (rejected) {
    return {
      class: "no-confirmed-type",
      candidate: null,
      reason: rejected.reason,
      references: [typeIndex, rejected.project, rejected.tags],
    };
  }

  let reason =
    "The inventory identifies an upstream product scope; a matching package or repository identity has not been established.";
  if (ecosystems.includes("ai-models")) {
    reason = "Exact model selector scoped to the API serving it and to the AWS Region for Bedrock.";
  } else if (ecosystems.includes("ci-images")) {
    reason =
      "This is a hosted runner image selector. The matching Docker or OCI image artifact and namespace have not been established.";
  } else if (ecosystems.includes("container")) {
    reason =
      "The scope is a base distribution or build-file feature. Published Docker/OCI images and distribution packages have separate identities.";
  } else if (
    component.startsWith("kubernetes/") ||
    component.startsWith("github-actions/") ||
    component.startsWith("cmake-") ||
    component.startsWith("browser-extension/") ||
    component.startsWith("web-api/") ||
    component === "android/targetSdk"
  ) {
    reason =
      "This row names a feature, API or configurable platform requirement within a project. The project repository does not identify the individual feature.";
  } else if (component.startsWith("helm-chart/")) {
    reason =
      "This row identifies a chart distributed by a Helm publisher. A source repository PURL identifies a different artifact.";
  } else if (component.startsWith("helm-repository/")) {
    reason =
      "This row identifies a repository of charts. No individual chart identity or source mapping is represented by this rule.";
  } else if (component === "golang") {
    reason =
      "The rule covers the Go distribution. A Go module PURL would name a module and would require separate distribution mapping.";
  }
  return { class: "no-confirmed-type", candidate: null, reason, references: [typeIndex] };
}

interface ImageVariant {
  imagePurl: string;
  baseOs: { purl: string };
}

export function auditGenericPurls(
  rules: readonly RuleInput[],
  variants: readonly ImageVariant[] = [],
  reviews: readonly RepositoryReview[] = [],
  publishedAliases: ReadonlySet<string> = new Set(),
) {
  const repositories = canonicalRepositories(reviews);
  const reviewByPurl = new Map(reviews.map((review) => [review.purl, review]));
  const imagesByBase = new Map<string, Set<string>>();
  for (const { imagePurl, baseOs } of variants) {
    const images = imagesByBase.get(baseOs.purl) ?? new Set<string>();
    images.add(imagePurl);
    imagesByBase.set(baseOs.purl, images);
  }
  const identities = new Map<string, { ecosystems: Map<string, number>; sources: Set<string> }>();
  let storedRegisteredRules = 0;
  let aliasedRules = 0;
  for (const rule of rules) {
    const parsed = parsePurl(rule.purl);
    if (parsed.type !== "generic") {
      if (registeredTypes.has(parsed.type)) storedRegisteredRules += 1;
      continue;
    }
    if (publishedAliases.has(purlIdentity(parsed))) aliasedRules += 1;
    const purl = purlIdentity(parsed);
    const row = identities.get(purl) ?? { ecosystems: new Map<string, number>(), sources: new Set<string>() };
    row.ecosystems.set(rule.ecosystem, (row.ecosystems.get(rule.ecosystem) ?? 0) + 1);
    for (const { url } of rule.sources) row.sources.add(url);
    identities.set(purl, row);
  }
  const rows = [...identities]
    .sort(([left], [right]) => lexical(left, right))
    .map(([purl, row]) => {
      const ecosystems = [...row.ecosystems]
        .sort(([a], [b]) => lexical(a, b))
        .map(([ecosystem, rules]) => ({ ecosystem, rules }));
      return {
        purl,
        ecosystems,
        rules: ecosystems.reduce((total, item) => total + item.rules, 0),
        ...classify(
          purl,
          ecosystems.map(({ ecosystem }) => ecosystem),
          repositories,
          reviewByPurl,
        ),
        sources: [...row.sources].sort(lexical),
        imagePurls: [...(imagesByBase.get(purl) ?? [])].sort(lexical),
      };
    });
  const classes = {
    "registered-type": { identities: 0, rules: 0 },
    "proposed-type": { identities: 0, rules: 0 },
    "no-confirmed-type": { identities: 0, rules: 0 },
  };
  for (const row of rows) {
    const counts = classes[row.class];
    counts.identities += 1;
    counts.rules += row.rules;
  }
  const reachableRules = storedRegisteredRules + aliasedRules;
  return {
    totalRules: rules.length,
    classes,
    reachability: {
      storedRegisteredRules,
      aliasedRules,
      reachableRules,
      percent: rules.length ? Math.round((1000 * reachableRules) / rules.length) / 10 : 0,
    },
    distinctGenericPurls: rows.length,
    rulesWithGenericPurl: rows.reduce((total, row) => total + row.rules, 0),
    rows,
  };
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).trimEnd();
}

function schemaRules(contents: string, path: string): RuleInput[] {
  const document = JSON.parse(contents) as { schemaVersion?: string; rules?: RuleInput[] };
  if (document.schemaVersion !== "ebb.registry.v2") return [];
  if (!Array.isArray(document.rules)) throw new Error(`Missing rule array at ${path}.`);
  return document.rules;
}

export function loadAudit(root: string, ref?: string, checkedAt?: string) {
  const commit = ref
    ? git(root, "rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`)
    : git(root, "rev-parse", "HEAD");
  const paths = ref
    ? git(root, "ls-tree", "-r", "--name-only", "-z", commit, "--", "registry").split("\0")
    : readdirSync(join(root, "registry")).map((name) => `registry/${name}`);
  const rules = paths
    .filter((path) => shardPath.test(path) || /^registry\/[^/]+\.json$/u.test(path))
    .sort()
    .flatMap((path) => {
      const contents = ref ? git(root, "show", `${commit}:${path}`) : readFileSync(join(root, path), "utf8");
      return schemaRules(contents, path);
    });
  if (rules.length === 0) throw new Error("No registry rules were read for the generic PURL audit.");
  const variantsPresent = ref ? paths.includes(variantsPath) : existsSync(join(root, variantsPath));
  const variants = variantsPresent
    ? (
        JSON.parse(
          ref ? git(root, "show", `${commit}:${variantsPath}`) : readFileSync(join(root, variantsPath), "utf8"),
        ) as {
          rows: ImageVariant[];
        }
      ).rows
    : [];
  const aliasContents = ref
    ? paths.includes(aliasesPath) && git(root, "show", `${commit}:${aliasesPath}`)
    : existsSync(join(root, aliasesPath)) && readFileSync(join(root, aliasesPath), "utf8");
  const aliases = aliasContents
    ? (JSON.parse(aliasContents) as { aliases: { purl: string; canonical?: string }[] }).aliases
    : [];
  const publishedAliases = new Map(
    aliases.flatMap(({ purl, canonical }) =>
      canonical && registeredTypes.has(parsePurl(canonical).type) ? [[purl, canonical] as const] : [],
    ),
  );
  const publishedIdentities = new Set(publishedAliases.keys());
  const reviews = readRepositoryReviews(root, ref ? commit : undefined);
  const report = auditGenericPurls(rules, variants, reviews, publishedIdentities);
  return {
    snapshot: { source: ref ? "git-commit" : "working-tree", commit, checkedAt },
    imageVariants: {
      path: variantsPath,
      status: variantsPresent ? "reviewed" : "unavailable",
      linkedBaseIdentities: report.rows.filter((row) => row.imagePurls.length > 0).length,
      followup: "https://github.com/velella-sh/ebb/issues/749",
    },
    ...report,
    migration: migrationRules(rules, publishedAliases),
    remaining: () => remainingIdentities(report.rows, publishedIdentities),
  };
}

function migrationRules(rules: readonly RuleInput[], publishedAliases: ReadonlyMap<string, string>) {
  // Rules are listed under their former generic key whether they still store it or already store the canonical key.
  const legacyByCanonical = new Map([...publishedAliases].map(([legacy, canonical]) => [canonical, legacy]));
  const idsByPurl = new Map<string, string[]>();
  for (const { id, purl } of rules) {
    const legacy = publishedAliases.has(purl) ? purl : legacyByCanonical.get(purl);
    if (!id || !legacy) continue;
    const ids = idsByPurl.get(legacy) ?? [];
    ids.push(id);
    idsByPurl.set(legacy, ids);
  }
  return [...idsByPurl]
    .sort(([a], [b]) => lexical(a, b))
    .map(([purl, ids]) => ({ purl, canonical: publishedAliases.get(purl)!, ids: ids.sort(lexical) }));
}

export function migrationMarkdown(entries: ReturnType<typeof migrationRules>): string {
  return entries
    .map(({ purl, canonical, ids }) =>
      [`### \`${purl}\``, "", `Canonical PURL \`${canonical}\`.`, "", ...ids.map((id) => `- \`${id}\``)].join("\n"),
    )
    .join("\n\n");
}

const jvmDistributions = new Set<string>(Object.values(jvmPolicies).map(([, purl]) => purl));

const serverProducts = new Set([
  "apache-http-server",
  "cassandra",
  "elasticsearch",
  "envoy",
  "hashicorp-vault-enterprise",
  "istio",
  "keycloak",
  "opensearch",
  "oracle-database",
  "rabbitmq",
  "sql-server",
  "valkey",
]);

type AuditRow = ReturnType<typeof auditGenericPurls>["rows"][number];

export function remainingIdentities(rows: readonly AuditRow[], publishedAliases: ReadonlySet<string>) {
  return rows.flatMap((row) => {
    if (publishedAliases.has(row.purl)) return [];
    const key = row.purl.slice("pkg:generic/".length);
    const ecosystem = row.ecosystems[0]?.ecosystem;
    let reasonClass: string;
    if (row.class === "proposed-type" || ecosystem === "ci-images") {
      reasonClass = "managed-service";
    } else if (ecosystem === "ai-models") {
      reasonClass = "hosted-model-selector";
    } else if (key.startsWith("kubernetes/feature-gate/")) {
      reasonClass = "feature-or-setting";
    } else if (key.startsWith("helm-chart/")) {
      reasonClass = "helm-chart";
    } else if (key.startsWith("kubernetes/")) {
      reasonClass = "kubernetes-api-kind";
    } else if ((ecosystem === "database" || ecosystem === "infrastructure") && serverProducts.has(key)) {
      reasonClass = "server-product";
    } else if (ecosystem === "java" && jvmDistributions.has(row.purl)) {
      reasonClass = "jvm-runtime-distribution";
    } else if (
      key === "linux" ||
      key === "linux-cip" ||
      key === "ios" ||
      /^(ios|ipados|tvos|visionos|watchos)-sdk$/u.test(key) ||
      (ecosystem === "container" && key !== "dockerfile")
    ) {
      reasonClass = "operating-system-distribution";
    } else if (
      /^(android\/|browser-extension\/|cmake-(generator|module)\/|dockerfile$|github-actions\/|github-runner\/|hashicorp\/terraform-provider-|helm-repository\/|web-api\/)/u.test(
        key,
      )
    ) {
      reasonClass = "feature-or-setting";
    } else if (row.references.length > 1 || /^(minio-community-binary|odoo-enterprise|xcode|ghc)$/u.test(key)) {
      reasonClass = "rejected-repository-candidate";
    } else {
      throw new Error(`No remaining-identity reason was reviewed for ${row.purl}.`);
    }
    const references =
      reasonClass === "managed-service" ? [...new Set([serviceProposal, ...row.references])] : row.references;
    const reason =
      reasonClass === "server-product"
        ? "The maintainer's support policy applies to the server distribution. Source repositories, client libraries and container artifacts have separate identities."
        : row.reason;
    return [{ purl: row.purl, rules: row.rules, reasonClass, reason, references }];
  });
}

function markdown(audit: Omit<ReturnType<typeof loadAudit>, "migration" | "remaining">): string {
  const header = [
    "# Generic PURL audit",
    "",
    `${audit.distinctGenericPurls} generic identities across ${audit.rulesWithGenericPurl} rule rows.`,
    `Source ${audit.snapshot.source} at \`${audit.snapshot.commit}\`.`,
    "",
    `Image variants are ${audit.imageVariants.status}. ${audit.imageVariants.linkedBaseIdentities} generic base OS identities already have image lineage; image PURLs are kept separate from their bases. [Image variant dataset](${audit.imageVariants.followup})`,
    "",
    "| Generic PURL | Ecosystem and rule count | Class | Candidate | Existing image PURLs | Reason |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  const rows = audit.rows.map(
    (row) =>
      `| \`${row.purl.replaceAll("|", "%7C")}\` | ${row.ecosystems.map(({ ecosystem, rules }) => `${ecosystem} (${rules})`).join(", ")} | ${row.class} | ${row.candidate ? `\`${row.candidate}\`` : "—"} | ${row.imagePurls.map((image) => `\`${image}\``).join(", ") || "—"} | ${row.reason} ${row.references.map((source, index) => `[source ${index + 1}](${source})`).join(" ")} |`,
  );
  return [...header, ...rows].join("\n");
}

function main(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      ref: { type: "string" },
      json: { type: "boolean" },
      summary: { type: "boolean" },
      "checked-at": { type: "string" },
      "migration-md": { type: "boolean" },
      remaining: { type: "boolean" },
    },
  });
  const { migration, remaining, ...audit } = loadAudit(process.cwd(), values.ref, values["checked-at"]);
  if (values["migration-md"]) console.log(migrationMarkdown(migration));
  else if (values.remaining) console.log(JSON.stringify(remaining(), null, 2));
  else if (values.summary) {
    const { rows: _rows, ...summary } = audit;
    console.log(JSON.stringify(summary, null, 2));
  } else console.log(values.json ? JSON.stringify(audit, null, 2) : markdown(audit));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
