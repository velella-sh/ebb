import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createArchivedActionsImporter } from "../../tools/importers/actions-archived.js";
import { declaredImporter } from "../../tools/importers/declared-drafts.js";
import { debianSupportDepthImporter } from "../../tools/importers/debian-support-depth.js";
import { readDebianSupportDepthSelection } from "../../tools/importers/selection/debian-support-depth.js";
import { NUGET_LEGACY_CANDIDATES } from "../../tools/importers/dotnet-candidates.js";
import { nugetDeprecationImporterFor } from "../../tools/importers/dotnet-2.js";
import { collectHelmEvidence, helmDeprecatedImporter } from "../../tools/importers/helm-deprecated.js";
import { kubernetesGateImporter, type GateSnapshot } from "../../tools/importers/kubernetes-gates.js";
import { npmDeprecatedImporter } from "../../tools/importers/npm.js";
import { npmSelectionImporter } from "../../tools/importers/npm-versions.js";
import { npmVersionDepthImporter } from "../../tools/importers/npm-version-depth.js";
import { readNpmVersionDepthSelection } from "../../tools/importers/selection/npm-version-depth.js";
import { nugetVersionHistoryImporter } from "../../tools/importers/nuget-version-history.js";
import { readNugetVersionHistorySelection } from "../../tools/importers/selection/nuget-version-history.js";
import { pypiYankedImporter } from "../../tools/importers/pypi-yanked.js";
import { rhelAppstreamsImporter } from "../../tools/importers/rhel-appstreams.js";
import { readRhelAppstreamsSelection } from "../../tools/importers/selection/rhel-appstreams.js";
import { readPypiYankedSelection } from "../../tools/importers/selection/pypi-yanked.js";
import { pypiInactive } from "../../tools/importers/pypi-inactive.js";
import { repositoryArchivedImporter } from "../../tools/importers/repository-archived.js";
import { createRunnerImagesImporter } from "../../tools/importers/runner-images.js";
import { runtimeSupportImporter } from "../../tools/importers/runtime-support.js";
import { pythonCompatibilityImporter } from "../../tools/importers/python-compatibility.js";
import { readPythonCompatibilitySelection } from "../../tools/importers/selection/python-compatibility.js";
import { terraformSchemaImporter } from "../../tools/importers/terraform-3.js";
import type { ProviderSnapshot } from "../../tools/importers/terraform-schema.js";
import { readRecording, replayContext, type Recording } from "../../tools/importers/recording.js";
import { runImporter } from "../../tools/importers/run.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import type { RegisteredImporter } from "../../tools/importers/types.js";

const recordings = "tests/importers/recordings";
const read = (path: string) => readFile(path, "utf8");
const json = async <T>(path: string) => JSON.parse(await read(path)) as T;

let vendorEvidence: ReturnType<typeof readGateEvidence> | undefined;

async function replayVendorFeed(importer: import("../../tools/importers/types.js").Importer) {
  const { captures } = await (vendorEvidence ??= readGateEvidence(process.cwd()));
  // React Native announcements were captured after the other vendor policies.
  const recordedAt = importer.id === "framework-react-native" ? "2026-12-25" : "2026-12-20";
  const responses = importer.sources.map(({ url }) => {
    const capture = captures.find((item) => item.url === url);
    if (!capture) throw new Error(`The vendor source ${url} was not captured.`);
    const archives = captures.filter(
      (item) =>
        item.url.endsWith(`-${item.sha256}`) &&
        item.url.includes(`/${createHash("sha256").update(url).digest("hex")}-`),
    );
    // Sources added after the recording day are archived once, under their own day.
    const archived =
      archives.find((item) => item.url.includes(`/importer-evidence/vendor-feeds/${recordedAt}/`)) ??
      archives.find((item) => item.sha256 === capture.sha256);
    if (!archived) throw new Error(`The vendor source ${url} was not archived.`);
    return { url, body: archived.body, sha256: archived.sha256 };
  });
  const context = replayContext({
    schemaVersion: "ebb.importer-recording.v1",
    importer: importer.id,
    recordedAt,
    responses,
  });
  return { drafts: await runImporter(importer, context), used: responses };
}

/** Replay smaller recorded candidate pins through the same importer factories used by the CLI. */
export async function replayFixture(registered: RegisteredImporter) {
  const id = registered.id;
  if (!("format" in registered) && /^(?:framework|models|platform)-/u.test(id)) return replayVendorFeed(registered);
  let importer = registered;
  let path = `${recordings}/${id}.json`;
  switch (id) {
    case "actions-archived":
      importer = createArchivedActionsImporter(async () => [
        "actions-rs/toolchain",
        "actions/checkout",
        "actions/upload-release-asset",
      ]);
      break;
    case "rubygems-archived":
      importer = repositoryArchivedImporter("gem", ["htmlentities", "rake"]);
      break;
    case "swiftpm-archived":
      importer = repositoryArchivedImporter("swift", [
        "github.com/apple/swift-numerics",
        "github.com/peripheryapp/periphery",
      ]);
      break;
    case "cle":
      path = "tests/fixtures/cle/apache-maven.recording.json";
      break;
    case "declared":
      importer = declaredImporter({
        candidates: [{ ecosystem: "pypi", name: "Declared_Fixture", reason: "Synthetic fixture" }],
        registryRules: [],
      });
      path = `${recordings}/declared-pypi.json`;
      break;
    case "dotnet-2":
      importer = nugetDeprecationImporterFor([], [], NUGET_LEGACY_CANDIDATES);
      break;
    case "kubernetes-gates":
      importer = kubernetesGateImporter(
        await json<GateSnapshot>(`${recordings}/k8s-helm-removals/kubernetes-gates.json`),
      );
      break;
    case "helm-deprecated": {
      const publishers = { grafana: "https://grafana.github.io/helm-charts" };
      importer = helmDeprecatedImporter((context) =>
        collectHelmEvidence(
          {
            checkedAt: "2026-12-07",
            repositories: publishers,
            charts: [
              ["grafana", "loki-stack", 1],
              ["grafana", "promtail", 1],
              ["grafana", "k8s-monitoring", 1],
            ],
          },
          publishers,
          context,
        ),
      );
      break;
    }
    case "npm-deprecated":
      importer = npmDeprecatedImporter;
      break;
    case "npm-deprecated-versions":
      importer = npmSelectionImporter("versions", ["glob", "rimraf", "uuid"]);
      break;
    case "debian-support-depth":
      importer = debianSupportDepthImporter(await readDebianSupportDepthSelection());
      path = `${recordings}/debian-support-depth/recording.json`;
      break;
    case "npm-version-depth":
      importer = npmVersionDepthImporter(await readNpmVersionDepthSelection());
      path = `${recordings}/npm-version-depth/recording.json`;
      break;
    case "nuget-version-history":
      importer = nugetVersionHistoryImporter({ selection: await readNugetVersionHistorySelection() });
      path = `${recordings}/nuget-version-history/recording.json`;
      break;
    case "pypi-yanked":
      importer = pypiYankedImporter(await readPypiYankedSelection());
      path = `${recordings}/pypi-yanked/recording.json`;
      break;
    case "rhel-appstreams":
      importer = rhelAppstreamsImporter(await readRhelAppstreamsSelection());
      path = `${recordings}/rhel-appstreams/recording.json`;
      break;
    case "pypi-inactive":
      importer = pypiInactive(["bleach", "click-plugins", "requests"]);
      break;
    case "runner-images":
      importer = createRunnerImagesImporter([]);
      break;
    case "python-compatibility":
      importer = pythonCompatibilityImporter(await readPythonCompatibilitySelection());
      path = `${recordings}/python-compatibility/recording.json`;
      break;
    case "javascript-compatibility":
      path = `${recordings}/javascript-compatibility/fixture.json`;
      break;
    case "database-driver-compatibility":
      path = `${recordings}/database-driver-compatibility/fixture.json`;
      break;
    case "gpu-compatibility":
      path = `${recordings}/gpu-compatibility/fixture.json`;
      break;
    case "kubernetes-compatibility":
      path = `${recordings}/kubernetes-compatibility/fixture.json`;
      break;
    case "runtime-support":
      importer = runtimeSupportImporter(["pkg:npm/%40npmcli/move-file", "pkg:pypi/goobook"]);
      path = "tests/fixtures/compat/registry-recording.json";
      break;
    case "terraform-3":
      importer = terraformSchemaImporter(
        await Promise.all(
          ["aws-5.100.0", "aws-6.0.0"].map((name) =>
            json<ProviderSnapshot>(`tests/fixtures/terraform-schema/${name}.extract.json`),
          ),
        ),
      );
      break;
  }
  if (id.startsWith("managed-")) path = `${recordings}/managed-${id.split("-")[1]}.json`;
  if (id.startsWith("distro-") && id !== "distro-packages") path = `${recordings}/distro-packages.json`;
  if (
    ["container-tags", "image-variants", "helm-deprecated", "kubernetes-gates", "terraform-3"].includes(id) ||
    id.startsWith("vendor-") ||
    id === "rustsec"
  )
    path = `${recordings}/kit/${id}.json`;
  const recording =
    (id === "jvm-vendors" || id.startsWith("server-software-")) && !("format" in importer)
      ? await vendorRecording(
          id,
          importer.sources.map(({ url }) => url),
        )
      : await readRecording(path);
  const context = replayContext(recording);
  const missing: string[] = [];
  const strict = {
    ...context,
    async fetchText(url: string, options?: Parameters<typeof context.fetchText>[1]) {
      try {
        return await context.fetchText(url, options);
      } catch (error) {
        if ((error as Error).message.startsWith("No recorded response")) missing.push((error as Error).message);
        throw error;
      }
    },
  };
  const drafts = "format" in importer ? await importer.import(strict) : await runImporter(importer, strict);
  if (missing.length) throw new Error(missing.join("\n"));
  const unused = new Set(context.unused());
  return { drafts, used: recording.responses.filter((response) => !unused.has(response)) };
}

async function vendorRecording(id: string, urls: readonly string[]): Promise<Recording> {
  const { captures } = await readGateEvidence(".");
  const responses = urls.map((url) => {
    const capture = captures.find((item) => item.url === url);
    if (!capture) throw new Error("Missing vendor policy capture for " + url);
    const { body, sha256 } = capture;
    return { url, body, sha256 };
  });
  return { schemaVersion: "ebb.importer-recording.v1", importer: id, recordedAt: "2026-12-20", responses };
}
