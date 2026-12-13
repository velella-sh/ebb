import { readFile } from "node:fs/promises";
import { archivedActionsImporter } from "./actions-archived.js";
import { cleImporter } from "./cle.js";
import { androidTargetSdkImporter } from "./android-1.js";
import { ciImagesImporter } from "./ci-images-1.js";
import { containerOfficialImagesImporter } from "./container.js";
import { containerTagsImporter } from "./container-tags.js";
import { cmakePolicyImporter } from "./cpp-1.js";
import { dartDiscontinuedImporter } from "./dart-1.js";
import { postgresqlVersioningImporter } from "./database-1.js";
import { powershellLifecycleImporter } from "./shell-1.js";
import { databaseVendorLifecycleImporter } from "./database-2.js";
import { declaredImporter } from "./declared-drafts.js";
import { dotnetReleasesImporter } from "./dotnet-1.js";
import { nugetDeprecationImporter } from "./dotnet-2.js";
import { endoflifeDateImporter } from "./endoflife.js";
import { githubActionsRuntimeImporter } from "./github-actions.js";
import { goModuleDeprecationImporter } from "./go-2.js";
import { goReleasePolicyImporter } from "./go-1.js";
import { javaJdkSupportImporter } from "./java-1.js";
import { readCalendars } from "./managed-calendars.js";
import { managedImporter } from "./managed-draft.js";
import { mavenRelocationImporter } from "./java-2.js";
import { kubernetesDeprecationGuideImporter } from "./kubernetes-1.js";
import { selectedHelmImporter } from "./helm-deprecated.js";
import { kubernetesGateImporter } from "./kubernetes-gates.js";
import { kubernetesReleasesImporter } from "./kubernetes-2.js";
import { rustToolchainImporter } from "./rust-1.js";
import { rustSecImporter } from "./rustsec.js";
import { rustYankedImporter } from "./rust-2.js";
import { nodejsScheduleImporter } from "./nodejs.js";
import { npmSelectionImporter } from "./npm-versions.js";
import { NPM_SELECTION, validateSelection, type NpmSelection } from "./selection/npm-top.js";
import { osvImporter } from "./osv.js";
import { phpSupportedVersionsImporter } from "./php-1.js";
import { phpPackagistAbandonedImporter } from "./php-2.js";
import { pypiInactiveImporter } from "./pypi-inactive.js";
import { pypiStatusImporter } from "./pypi.js";
import { pythonReleaseCycleImporter } from "./python.js";
import { rubyMaintenanceImporter } from "./ruby-1.js";
import { runnerImagesImporter } from "./runner-images.js";
import { awsLambdaRuntimesImporter } from "./serverless-1.js";
import { gcloudFunctionsRuntimesImporter } from "./serverless-2.js";
import { swiftAppStoreImporter } from "./swift-1.js";
import { terraformCliImporter } from "./terraform-1.js";
import { terraformProviderGuidesImporter } from "./terraform-2.js";
import { terraformSchemaImporter } from "./terraform-3.js";
import { runtimeSupportImporter } from "./runtime-support.js";
import { imageVariantsImporter } from "./image-variants.js";
import { distroImporters } from "./distros.js";
import { distroPackagesImporter, type DistroSelection } from "./distro-packages.js";
import { vendorPageImporters } from "./vendor-page.js";
import type { RegisteredImporter } from "./types.js";

/** Every importer the command line can run. Each importer adds itself here when it lands. */
const managedCalendars = await readCalendars();
const npmSelection = JSON.parse(await readFile(NPM_SELECTION, "utf8")) as NpmSelection;
validateSelection(npmSelection);
const distroSelection = JSON.parse(
  await readFile("tools/importers/selection/distro-top.json", "utf8"),
) as DistroSelection;
const npmCandidates = npmSelection.packages.map(({ name }) => name);
export const importers: readonly RegisteredImporter[] = [
  ...(["aws", "google", "azure"] as const).flatMap((vendor) =>
    (["kubernetes", "database"] as const).map((registry) => managedImporter(vendor, registry, managedCalendars)),
  ),
  ...distroImporters,
  distroPackagesImporter(distroSelection),
  ...vendorPageImporters,
  androidTargetSdkImporter,
  ciImagesImporter,
  cleImporter,
  containerOfficialImagesImporter,
  containerTagsImporter,
  cmakePolicyImporter,
  dartDiscontinuedImporter,
  declaredImporter(),
  postgresqlVersioningImporter,
  databaseVendorLifecycleImporter,
  dotnetReleasesImporter,
  nugetDeprecationImporter,
  endoflifeDateImporter,
  githubActionsRuntimeImporter,
  goModuleDeprecationImporter,
  goReleasePolicyImporter,
  imageVariantsImporter,
  javaJdkSupportImporter,
  mavenRelocationImporter,
  kubernetesDeprecationGuideImporter,
  kubernetesReleasesImporter,
  kubernetesGateImporter(),
  selectedHelmImporter,
  nodejsScheduleImporter,
  npmSelectionImporter("latest", npmCandidates, npmSelection),
  npmSelectionImporter("versions", npmCandidates, npmSelection),
  osvImporter,
  phpSupportedVersionsImporter,
  phpPackagistAbandonedImporter,
  pypiInactiveImporter,
  pypiStatusImporter,
  pythonReleaseCycleImporter,
  archivedActionsImporter,
  runnerImagesImporter,
  rubyMaintenanceImporter,
  runtimeSupportImporter(),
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
