import { securityMd } from "./security-md.js";
import { supportPolicies } from "./support-policies.js";
import { pathToFileURL } from "node:url";
import { writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { archivedActionsImporter } from "./actions-archived.js";
import { readableWhenEmpty } from "./readable.js";
import { readSelection, repositoryArchivedImporter } from "./repository-archived.js";
import { cleImporter } from "./cle.js";
import { androidTargetSdkImporter } from "./android-1.js";
import { ciImagesImporter } from "./ci-images-1.js";
import { containerOfficialImagesImporter } from "./container.js";
import { containerTagsImporter, readContainerTagInputs } from "./container-tags.js";
import { cmakePolicyImporter } from "./cpp-1.js";
import { dartDiscontinuedImporter } from "./dart-1.js";
import { debianSupportDepthImporter } from "./debian-support-depth.js";
import { readDebianSupportDepthSelection } from "./selection/debian-support-depth.js";
import { postgresqlVersioningImporter } from "./database-1.js";
import { powershellLifecycleImporter } from "./shell-1.js";
import { databaseVendorLifecycleImporter } from "./database-2.js";
import { declaredImporter } from "./declared-drafts.js";
import { dotnetReleasesImporter } from "./dotnet-1.js";
import { nugetDeprecationImporter } from "./dotnet-2.js";
import { nugetVersionHistoryImporter } from "./nuget-version-history.js";
import { readNugetVersionHistorySelection } from "./selection/nuget-version-history.js";
import { endoflifeDateImporter } from "./endoflife.js";
import { githubActionsRuntimeImporter } from "./github-actions.js";
import { goModuleDeprecationImporter } from "./go-2.js";
import { goReleasePolicyImporter } from "./go-1.js";
import { jvmVendorImporter } from "./jvm-vendors.js";
import { javaJdkSupportImporter } from "./java-1.js";
import { readCalendars } from "./managed-calendars.js";
import { managedImporter } from "./managed-draft.js";
import { mavenRelocationImporter } from "./java-2.js";
import { kubernetesDeprecationGuideImporter } from "./kubernetes-1.js";
import { selectedHelmImporter } from "./helm-deprecated.js";
import { kubernetesGateImporter } from "./kubernetes-gates.js";
import { kubernetesReleasesImporter } from "./kubernetes-2.js";
import { kubernetesCompatibilityImporter } from "./kubernetes-compatibility.js";
import { rustToolchainImporter } from "./rust-1.js";
import { rustSecImporter } from "./rustsec.js";
import { rustYankedImporter } from "./rust-2.js";
import { nodejsScheduleImporter } from "./nodejs.js";
import { NPM_WEEKLY_CAP } from "./npm-cache.js";
import { NUGET_DOWNLOAD_FLOOR } from "./nuget-catalog.js";
import { PACKAGIST_DOWNLOAD_FLOOR } from "./packagist-list.js";
import { npmSelectionImporter, NPM_DOWNLOAD_FLOOR } from "./npm-versions.js";
import { npmVersionDepthImporter } from "./npm-version-depth.js";
import { readNpmVersionDepthSelection } from "./selection/npm-version-depth.js";
import { NPM_SELECTION, validateSelection, type NpmSelection } from "./selection/npm-top.js";
import { osvImporter } from "./osv.js";
import { phpSupportedVersionsImporter } from "./php-1.js";
import { phpPackagistAbandonedImporter } from "./php-2.js";
import { pypiInactiveImporter } from "./pypi-inactive.js";
import { pypiStatusImporter } from "./pypi.js";
import { pypiYankedImporter } from "./pypi-yanked.js";
import { readPypiYankedSelection } from "./selection/pypi-yanked.js";
import { pythonReleaseCycleImporter } from "./python.js";
import { pythonReleaseLines } from "./python-release-lines.js";
import { rubyMaintenanceImporter } from "./ruby-1.js";
import { runnerImagesImporter } from "./runner-images.js";
import { awsLambdaRuntimesImporter } from "./serverless-1.js";
import { gcloudFunctionsRuntimesImporter } from "./serverless-2.js";
import { swiftAppStoreImporter } from "./swift-1.js";
import { terraformCliImporter } from "./terraform-1.js";
import { terraformProviderGuidesImporter } from "./terraform-2.js";
import { terraformSchemaImporter } from "./terraform-3.js";
import { runtimeSupportImporter } from "./runtime-support.js";
import { pythonCompatibilityImporter } from "./python-compatibility.js";
import { readPythonCompatibilitySelection } from "./selection/python-compatibility.js";
import { javascriptCompatibilityImporter } from "./javascript-compatibility.js";
import { databaseDriverCompatibilityImporter } from "./database-driver-compatibility.js";
import { gpuCompatibilityImporter } from "./gpu-compatibility.js";
import { imageVariantsImporter } from "./image-variants.js";
import { distroImporters } from "./distros.js";
import { distroPackagesImporter, type DistroSelection } from "./distro-packages.js";
import { serverImporters } from "./server-software.js";
import { platformImporters } from "./platform-sunsets.js";
import { modelImporters } from "./ai-models.js";
import { frameworkImporters } from "./frameworks.js";
import { vendorPageImporters } from "./vendor-page.js";
import { rhelAppstreamsImporter } from "./rhel-appstreams.js";
import { readRhelAppstreamsSelection } from "./selection/rhel-appstreams.js";
import type { RegisteredImporter } from "./types.js";

const managedCalendars = await readCalendars();
const pythonCompatibilitySelection = await readPythonCompatibilitySelection();
const npmSelection = JSON.parse(await readFile(NPM_SELECTION, "utf8")) as NpmSelection;
validateSelection(npmSelection);
const npmVersionDepthSelection = await readNpmVersionDepthSelection();
const debianSupportDepthSelection = await readDebianSupportDepthSelection();
const pypiYankedSelection = await readPypiYankedSelection();
const nugetVersionHistorySelection = await readNugetVersionHistorySelection();
const rhelAppstreamsSelection = await readRhelAppstreamsSelection();
const containerTagImages = (await readContainerTagInputs()).selection.images.length;
const gemSelection = await readSelection("gem");
const swiftSelection = await readSelection("swift");
const distroSelection = JSON.parse(
  await readFile("tools/importers/selection/distro-top.json", "utf8"),
) as DistroSelection;
const npmCandidates = npmSelection.packages.map(({ name }) => name);
const implementations: readonly RegisteredImporter[] = [
  ...(["aws", "google", "azure"] as const).flatMap((vendor) =>
    (["kubernetes", "database"] as const).map((registry) => managedImporter(vendor, registry, managedCalendars)),
  ),
  managedImporter("heroku", "database", managedCalendars),
  ...distroImporters,
  distroPackagesImporter(distroSelection),
  ...vendorPageImporters,
  ...frameworkImporters,
  ...serverImporters,
  ...modelImporters,
  ...platformImporters,
  androidTargetSdkImporter,
  ciImagesImporter,
  cleImporter,
  containerOfficialImagesImporter,
  readableWhenEmpty(containerTagsImporter, containerTagImages),
  cmakePolicyImporter,
  dartDiscontinuedImporter,
  debianSupportDepthImporter(debianSupportDepthSelection),
  declaredImporter(),
  securityMd,
  supportPolicies,
  postgresqlVersioningImporter,
  databaseVendorLifecycleImporter,
  dotnetReleasesImporter,
  nugetDeprecationImporter,
  nugetVersionHistoryImporter({ selection: nugetVersionHistorySelection }),
  endoflifeDateImporter,
  githubActionsRuntimeImporter,
  goModuleDeprecationImporter,
  goReleasePolicyImporter,
  imageVariantsImporter,
  javaJdkSupportImporter,
  jvmVendorImporter,
  mavenRelocationImporter,
  kubernetesDeprecationGuideImporter,
  kubernetesReleasesImporter,
  kubernetesCompatibilityImporter(),
  kubernetesGateImporter(),
  selectedHelmImporter,
  nodejsScheduleImporter,
  npmSelectionImporter("latest", npmCandidates, npmSelection),
  npmSelectionImporter("versions", npmCandidates, npmSelection),
  npmVersionDepthImporter(npmVersionDepthSelection),
  osvImporter,
  phpSupportedVersionsImporter,
  phpPackagistAbandonedImporter,
  pypiInactiveImporter,
  pypiStatusImporter,
  pypiYankedImporter(pypiYankedSelection),
  rhelAppstreamsImporter(rhelAppstreamsSelection),
  pythonReleaseCycleImporter,
  pythonReleaseLines,
  archivedActionsImporter,
  repositoryArchivedImporter("gem", gemSelection.packages),
  readableWhenEmpty(repositoryArchivedImporter("swift", swiftSelection.packages), swiftSelection.packages.length),
  runnerImagesImporter,
  rubyMaintenanceImporter,
  pythonCompatibilityImporter(pythonCompatibilitySelection),
  runtimeSupportImporter(),
  javascriptCompatibilityImporter(),
  databaseDriverCompatibilityImporter(),
  gpuCompatibilityImporter(),
  rustToolchainImporter,
  rustYankedImporter,
  rustSecImporter,
  awsLambdaRuntimesImporter,
  gcloudFunctionsRuntimesImporter,
  powershellLifecycleImporter,
  swiftAppStoreImporter,
  terraformCliImporter,
  terraformProviderGuidesImporter,
  terraformSchemaImporter([]),
];

interface Policy {
  discovery?: { type: string; floor?: number };
  freshnessDays: number;
  schedule?: "weekly-opt-in" | "monthly" | "manual";
  requestCap?: number;
  candidateSource?: string;
  kind?: "registry-flag";
}

const policies: Record<string, Policy> = {
  "actions-archived": {
    freshnessDays: 30,
    candidateSource: "selection/actions-top.json",
    kind: "registry-flag",
  },
  "rubygems-archived": {
    freshnessDays: 30,
    candidateSource: "selection/rubygems-archived.json",
    kind: "registry-flag",
  },
  "swiftpm-archived": {
    freshnessDays: 30,
    candidateSource: "selection/swiftpm-archived.json",
    kind: "registry-flag",
  },
  "android-1": {
    freshnessDays: 180,
    schedule: "manual",
  },
  "ci-images-1": {
    freshnessDays: 60,
  },
  cle: {
    freshnessDays: 60,
  },
  "container-official-images": {
    freshnessDays: 60,
  },
  "container-tags": {
    freshnessDays: 30,
    candidateSource: "pinned Docker official-images tree",
  },
  "cpp-1": {
    freshnessDays: 180,
  },
  "dart-1": {
    discovery: { type: "pub" },
    freshnessDays: 180,
    kind: "registry-flag",
  },
  "database-1": {
    freshnessDays: 90,
  },
  "database-2": {
    freshnessDays: 90,
  },
  "python-release-lines": { freshnessDays: 30, schedule: "manual" },
  "support-policies": { freshnessDays: 30 },
  "security-md-lines": {
    freshnessDays: 30,
    schedule: "manual",
    requestCap: 12,
    candidateSource: "reviewed npm-top release pins",
    kind: "registry-flag",
  },
  "debian-support-depth": {
    freshnessDays: 30,
    requestCap: 20,
    candidateSource: "selection/debian-support-depth.json",
  },
  declared: {
    freshnessDays: 7,
    schedule: "weekly-opt-in",
    candidateSource: "selection and tracked declarations",
  },
  "distro-alpine": {
    freshnessDays: 60,
  },
  "distro-debian": {
    freshnessDays: 60,
  },
  "distro-packages": {
    freshnessDays: 60,
    schedule: "manual",
    candidateSource: "selection/distro-top.json",
  },
  "distro-ubuntu": {
    freshnessDays: 60,
  },
  "dotnet-1": {
    freshnessDays: 60,
  },
  "dotnet-2": {
    discovery: { type: "nuget", floor: NUGET_DOWNLOAD_FLOOR },
    freshnessDays: 30,
    requestCap: 250000,
    candidateSource: "NuGet catalog cursor and tracked registrations",
    kind: "registry-flag",
  },
  "nuget-version-history": {
    discovery: { type: "nuget", floor: NUGET_DOWNLOAD_FLOOR },
    freshnessDays: 30,
    requestCap: 250000,
    candidateSource: "selection/nuget-version-history.json",
    kind: "registry-flag",
  },
  "endoflife-date": {
    freshnessDays: 60,
  },
  ...Object.fromEntries(serverImporters.map(({ id }) => [id, { freshnessDays: 90, schedule: "manual" }] as const)),
  ...Object.fromEntries(frameworkImporters.map(({ id }) => [id, { freshnessDays: 180, schedule: "manual" }] as const)),
  ...Object.fromEntries(
    [...modelImporters, ...platformImporters].map(({ id }) => [id, { freshnessDays: 30, schedule: "manual" }] as const),
  ),
  "github-actions-runtime": {
    discovery: { type: "github" },
    freshnessDays: 60,
  },
  "go-1": {
    freshnessDays: 60,
  },
  "go-2": {
    discovery: { type: "golang" },
    freshnessDays: 30,
    candidateSource: "selection/go-top.json",
    kind: "registry-flag",
  },
  "helm-deprecated": {
    freshnessDays: 30,
    candidateSource: "selection/helm-top.json",
    kind: "registry-flag",
  },
  "image-variants": {
    freshnessDays: 7,
    candidateSource: "pinned Docker official-images tree",
  },
  "jvm-vendors": { freshnessDays: 60, schedule: "manual", requestCap: 12 },
  "java-1": {
    freshnessDays: 60,
  },
  "java-2": {
    discovery: { type: "maven" },
    freshnessDays: 90,
    requestCap: 1500,
    candidateSource: "selection/maven-top.json",
    kind: "registry-flag",
  },
  "kubernetes-1": {
    freshnessDays: 60,
  },
  "kubernetes-2": {
    freshnessDays: 60,
    schedule: "manual",
  },
  "kubernetes-gates": {
    freshnessDays: 60,
    candidateSource: "pinned Kubernetes website",
  },
  "managed-aws-database": {
    freshnessDays: 30,
  },
  "managed-aws-kubernetes": {
    freshnessDays: 30,
  },
  "managed-azure-database": {
    freshnessDays: 30,
  },
  "managed-azure-kubernetes": {
    freshnessDays: 30,
  },
  "managed-google-database": {
    freshnessDays: 30,
  },
  "managed-heroku-database": { freshnessDays: 30 },
  "managed-google-kubernetes": {
    freshnessDays: 30,
  },
  "nodejs-schedule": {
    freshnessDays: 60,
  },
  "npm-deprecated": {
    discovery: { type: "npm", floor: NPM_DOWNLOAD_FLOOR },
    freshnessDays: 90,
    requestCap: NPM_WEEKLY_CAP,
    candidateSource: "selection/npm-top.json",
    kind: "registry-flag",
  },
  "npm-deprecated-versions": {
    freshnessDays: 30,
    requestCap: NPM_WEEKLY_CAP,
    candidateSource: "selection/npm-top.json",
    kind: "registry-flag",
  },
  "npm-version-depth": {
    freshnessDays: 30,
    requestCap: 3,
    candidateSource: "selection/npm-version-depth.json",
  },
  osv: {
    freshnessDays: 90,
    candidateSource: "configured OSV package/version queries",
  },
  "php-1": {
    freshnessDays: 60,
  },
  "php-2": {
    discovery: { type: "composer", floor: PACKAGIST_DOWNLOAD_FLOOR },
    freshnessDays: 30,
    candidateSource: "Packagist package list and download floor",
    kind: "registry-flag",
  },
  "pypi-inactive": {
    freshnessDays: 30,
    candidateSource: "selection/pypi-top.json",
    kind: "registry-flag",
  },
  "pypi-status": {
    discovery: { type: "pypi" },
    freshnessDays: 90,
    candidateSource: "selection/pypi-top.json",
    kind: "registry-flag",
  },
  "pypi-yanked": {
    freshnessDays: 30,
    requestCap: 4,
    candidateSource: "selection/pypi-yanked.json",
  },
  "python-release-cycle": {
    freshnessDays: 60,
  },
  "ruby-1": {
    freshnessDays: 60,
  },
  "runner-images": {
    freshnessDays: 60,
  },
  "python-compatibility": {
    freshnessDays: 30,
    requestCap: 16,
    candidateSource: "fixed Django, Flask, FastAPI, NumPy and pandas release sources",
  },
  "javascript-compatibility": {
    freshnessDays: 30,
    schedule: "monthly",
    candidateSource: "selection/javascript-compatibility.json",
  },
  "database-driver-compatibility": {
    freshnessDays: 30,
    schedule: "monthly",
    requestCap: 16,
    candidateSource: "selection/database-driver-compatibility.json",
  },
  "kubernetes-compatibility": {
    freshnessDays: 30,
    schedule: "monthly",
    candidateSource: "selection/kubernetes-compatibility.json",
  },
  "gpu-compatibility": {
    freshnessDays: 30,
    schedule: "monthly",
    requestCap: 8,
    candidateSource: "selection/gpu-compatibility.json",
  },
  "rhel-appstreams": {
    freshnessDays: 90,
    schedule: "manual",
    candidateSource: "selection/rhel-appstreams.json",
  },
  "runtime-support": {
    freshnessDays: 30,
    schedule: "manual",
    candidateSource: "configured npm and PyPI subjects",
  },
  "rust-1": {
    freshnessDays: 60,
  },
  "rust-2": {
    discovery: { type: "cargo" },
    freshnessDays: 90,
    candidateSource: "pinned RustSec database and the frozen cargo-yanked selection over the crates.io index",
    kind: "registry-flag",
  },
  rustsec: {
    freshnessDays: 30,
    candidateSource: "configured RustSec advisory IDs",
  },
  "serverless-1": {
    freshnessDays: 180,
  },
  "serverless-2": {
    freshnessDays: 180,
  },
  "shell-1": {
    freshnessDays: 180,
  },
  "swift-1": {
    freshnessDays: 180,
  },
  "terraform-1": {
    freshnessDays: 180,
  },
  "terraform-2": {
    freshnessDays: 180,
    schedule: "manual",
  },
  "terraform-3": {
    freshnessDays: 60,
    schedule: "monthly",
    candidateSource: "pinned provider schema extracts",
  },
  "vendor-rds-postgres": {
    freshnessDays: 60,
  },
  "vendor-rhel": {
    freshnessDays: 60,
  },
  "vendor-sles": {
    freshnessDays: 60,
  },
};

export const importerManifest = implementations.map((importer) => {
  const policy = policies[importer.id];
  if (!policy) throw new Error(`Missing manifest policy for ${importer.id}.`);
  const format = "format" in importer ? importer.format : "rules";
  const registryFile =
    format === "rules"
      ? `registry/${importer.ecosystem}.json`
      : format === "compatibility"
        ? [
            "javascript-compatibility",
            "kubernetes-compatibility",
            "database-driver-compatibility",
            "gpu-compatibility",
          ].includes(importer.id)
          ? `registry/tables/${importer.id}.compat.json`
          : "registry/tables/runtime-support.compat.json"
        : "registry/tables/image-variants.json";
  return {
    id: importer.id,
    discovery: policy.discovery,
    kind: policy.kind ?? format,
    registryFile,
    schedule: policy.schedule ?? "weekly",
    requestCap: policy.requestCap ?? 100_000,
    candidateSource: policy.candidateSource ?? "configured authoritative sources",
    freshnessDays: policy.freshnessDays,
    importer,
  } as const;
});

export const importerList = importerManifest.map(({ importer }) => importer);

export function manifestFreshness() {
  return {
    maxAgeDays: Object.fromEntries(
      Object.keys(policies)
        .sort()
        .map((id) => [id, policies[id]!.freshnessDays]),
    ),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== "--write-freshness") throw new Error("Usage: manifest --write-freshness");
  await writeFile("tools/importers/freshness.json", `${JSON.stringify(manifestFreshness(), null, 2)}\n`);
}
