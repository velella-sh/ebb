import type { CompatibilityRow, CompatibilityTable } from "../../src/compat.js";
import { decodeEntities, stripHtml } from "./html.js";
import { isoDate } from "./canonical.js";
import { readKubernetesCompatibilitySelection } from "./selection/kubernetes-compatibility.js";
import type { CompatibilityImporter, ImporterContext } from "./types.js";

export const KUBERNETES_VERSION_SKEW_URL = "https://kubernetes.io/releases/version-skew-policy/";
const SOURCE_TITLE = "Kubernetes version skew policy";
const COMPAT_SCHEMA = "https://velella.sh/ebb/api/v1/schemas/compat.v1.schema.json";

export const KUBERNETES_COMPONENTS = {
  apiServer: "pkg:generic/kube-apiserver",
  kubelet: "pkg:generic/kubelet",
  kubeProxy: "pkg:generic/kube-proxy",
  kubectl: "pkg:generic/kubectl",
  controllerManager: "pkg:generic/kube-controller-manager",
  scheduler: "pkg:generic/kube-scheduler",
  cloudControllerManager: "pkg:generic/cloud-controller-manager",
} as const;

export interface KubernetesSkewRelation {
  readonly base: string;
  readonly dependent: string;
  readonly newer: number;
  readonly older: number;
}

export interface KubernetesSkewRelease {
  readonly minor: string;
  readonly relations: readonly KubernetesSkewRelation[];
}

export interface KubernetesSkewPolicy {
  readonly supportedMinors: readonly string[];
  readonly legacyThreshold: string;
  readonly releases: readonly KubernetesSkewRelease[];
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

function count(raw: string): number {
  if (/^\d+$/u.test(raw)) return Number(raw);
  const value = NUMBER_WORDS[raw.toLowerCase()];
  if (value === undefined) throw new Error(`Unsupported minor count in Kubernetes version skew policy: ${raw}`);
  return value;
}

function pageText(html: string): string {
  return decodeEntities(stripHtml(html)).replace(/\s+/gu, " ").trim();
}

function minorParts(minor: string): { major: number; minor: number } {
  const match = /^(\d+)\.(\d+)$/u.exec(minor);
  if (!match) throw new Error(`Unsupported Kubernetes minor "${minor}".`);
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function minorValue(minor: string): number {
  const { major, minor: value } = minorParts(minor);
  return major * 1000 + value;
}

function minorAt(minor: string, offset: number): string {
  const { major, minor: value } = minorParts(minor);
  const next = value + offset;
  if (next < 0) throw new Error(`Kubernetes minor offset out of range for ${minor}.`);
  return `${major}.${next}`;
}

function capture(pattern: RegExp, text: string, label: string): RegExpExecArray {
  const match = pattern.exec(text);
  if (!match) throw new Error(`Kubernetes version skew policy did not contain the expected ${label}.`);
  return match;
}

/** Parses the public policy page into base/dependent directional offsets. */
export function parseKubernetesSkewPolicy(html: string): KubernetesSkewPolicy {
  const text = pageText(html);
  const releases = capture(/most recent three minor releases\s*\(([^)]+)\)/iu, text, "supported release lines")[1]!;
  const supportedMinors = releases
    .split(",")
    .map((value) => value.trim())
    .filter((value) => /^1\.\d+$/u.test(value));
  if (!supportedMinors.length)
    throw new Error("Kubernetes version skew policy did not list any supported Kubernetes minor releases.");

  const haSpan = count(
    capture(
      /newest and oldest kube-apiserver instances must be within (\w+) minor version/iu,
      text,
      "kube-apiserver HA skew limit",
    )[1]!,
  );
  const kubeletOlder = count(
    capture(
      /kubelet may be up to (\w+) minor versions older than kube-apiserver/iu,
      text,
      "kubelet older skew limit",
    )[1]!,
  );
  const kubeletLegacy = capture(
    /kubelet < (1\.\d+) may only be up to (\w+) minor versions older than kube-apiserver/iu,
    text,
    "legacy kubelet skew limit",
  );
  const proxyOlder = count(
    capture(
      /kube-proxy may be up to (\w+) minor versions older than kube-apiserver/iu,
      text,
      "kube-proxy older skew limit",
    )[1]!,
  );
  const proxyLegacy = capture(
    /kube-proxy < (1\.\d+) may only be up to (\w+) minor versions older than kube-apiserver/iu,
    text,
    "legacy kube-proxy skew limit",
  );
  const proxyKubelet = count(
    capture(
      /kube-proxy may be up to (\w+) minor versions older or newer than the kubelet/iu,
      text,
      "kube-proxy to kubelet skew limit",
    )[1]!,
  );
  const proxyKubeletLegacy = capture(
    /kube-proxy < (1\.\d+) may only be up to (\w+) minor versions older or newer than the kubelet/iu,
    text,
    "legacy kube-proxy to kubelet skew limit",
  );
  const controllersOlder = count(
    capture(
      /expected to match the kube-apiserver minor version, but may be up to (\w+) minor version older/iu,
      text,
      "control plane older skew limit",
    )[1]!,
  );
  const kubectlSpan = count(
    capture(
      /kubectl is supported within (\w+) minor version \(older or newer\) of kube-apiserver/iu,
      text,
      "kubectl skew limit",
    )[1]!,
  );
  const threshold = kubeletLegacy[1]!;
  const kubeletLegacyOlder = count(kubeletLegacy[2]!);
  const proxyLegacyOlder = count(proxyLegacy[2]!);
  const proxyKubeletLegacySpan = count(proxyKubeletLegacy[2]!);
  if (
    proxyLegacy[1] !== threshold ||
    proxyKubeletLegacy[1] !== threshold ||
    kubeletLegacyOlder !== proxyLegacyOlder ||
    kubeletLegacyOlder !== proxyKubeletLegacySpan ||
    kubeletLegacyOlder > kubeletOlder ||
    proxyKubeletLegacySpan > proxyKubelet
  ) {
    throw new Error("Kubernetes version skew policy has inconsistent legacy thresholds.");
  }

  const releasePolicies: KubernetesSkewRelease[] = [];
  for (const minor of supportedMinors) {
    const thresholdValue = minorValue(threshold);
    const olderFor = (modern: number, legacy: number) =>
      minorValue(minorAt(minor, -modern)) >= thresholdValue ? modern : legacy;
    // The <1.25 clause applies to kube-proxy itself when it is the dependent component.
    const proxyNewerFor =
      minorValue(minorAt(minor, proxyKubelet)) >= thresholdValue ? proxyKubelet : proxyKubeletLegacySpan;
    releasePolicies.push({
      minor,
      relations: [
        {
          base: KUBERNETES_COMPONENTS.apiServer,
          dependent: KUBERNETES_COMPONENTS.apiServer,
          older: haSpan,
          newer: haSpan,
        },
        {
          base: KUBERNETES_COMPONENTS.apiServer,
          dependent: KUBERNETES_COMPONENTS.kubelet,
          older: olderFor(kubeletOlder, kubeletLegacyOlder),
          newer: 0,
        },
        {
          base: KUBERNETES_COMPONENTS.apiServer,
          dependent: KUBERNETES_COMPONENTS.kubeProxy,
          older: olderFor(proxyOlder, proxyLegacyOlder),
          newer: 0,
        },
        {
          base: KUBERNETES_COMPONENTS.apiServer,
          dependent: KUBERNETES_COMPONENTS.kubectl,
          older: kubectlSpan,
          newer: kubectlSpan,
        },
        {
          base: KUBERNETES_COMPONENTS.apiServer,
          dependent: KUBERNETES_COMPONENTS.controllerManager,
          older: controllersOlder,
          newer: 0,
        },
        {
          base: KUBERNETES_COMPONENTS.apiServer,
          dependent: KUBERNETES_COMPONENTS.scheduler,
          older: controllersOlder,
          newer: 0,
        },
        {
          base: KUBERNETES_COMPONENTS.apiServer,
          dependent: KUBERNETES_COMPONENTS.cloudControllerManager,
          older: controllersOlder,
          newer: 0,
        },
        {
          base: KUBERNETES_COMPONENTS.kubelet,
          dependent: KUBERNETES_COMPONENTS.kubeProxy,
          older: olderFor(proxyKubelet, proxyKubeletLegacySpan),
          newer: proxyNewerFor,
        },
        {
          base: KUBERNETES_COMPONENTS.kubeProxy,
          dependent: KUBERNETES_COMPONENTS.kubelet,
          older: olderFor(proxyKubelet, proxyKubeletLegacySpan),
          newer: proxyNewerFor,
        },
      ],
    });
  }
  return { supportedMinors, legacyThreshold: threshold, releases: releasePolicies };
}

function subjectRange(minor: string): string {
  return `vers:semver/>=${minor}.0|<${minorAt(minor, 1)}.0`;
}

function permittedRange(minor: string, relation: KubernetesSkewRelation): string {
  return `vers:semver/>=${minorAt(minor, -relation.older)}.0|<${minorAt(minor, relation.newer + 1)}.0`;
}

export function sortCompatibilityRows(rows: readonly CompatibilityRow[]): CompatibilityRow[] {
  return [...rows].sort((left, right) => {
    const a = `${left.subject}\n${left.kind}\n${left.subjectVers}\n${left.id ?? ""}`;
    const b = `${right.subject}\n${right.kind}\n${right.subjectVers}\n${right.id ?? ""}`;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export function parseKubernetesSkewRows(html: string, accessedAt: string): CompatibilityRow[] {
  const policy = parseKubernetesSkewPolicy(html);
  const rows: CompatibilityRow[] = [];
  for (const { minor, relations } of policy.releases) {
    const bases = [...new Set(relations.map(({ base }) => base))];
    for (const base of bases) {
      const forBase = relations.filter((relation) => relation.base === base);
      const suffix = base.split("/").at(-1)!;
      rows.push({
        subject: base,
        subjectVers: subjectRange(minor),
        requires: forBase
          .map((relation) => ({ purl: relation.dependent, vers: permittedRange(minor, relation) }))
          .sort((left, right) => (left.purl < right.purl ? -1 : left.purl > right.purl ? 1 : 0)),
        kind: "documented",
        source: { url: KUBERNETES_VERSION_SKEW_URL, title: SOURCE_TITLE, accessedAt },
        note: `Directional minor offsets from ${suffix} ${minor}: ${forBase
          .map(({ dependent, older, newer }) => `${dependent.split("/").at(-1)} older ${older}, newer ${newer}`)
          .join("; ")}.`,
        id: `kubernetes-compatibility.${suffix}.${minor}`,
      });
    }
  }
  return sortCompatibilityRows(rows);
}

export function kubernetesCompatibilityImporter(): CompatibilityImporter {
  return {
    format: "compatibility",
    id: "kubernetes-compatibility",
    ecosystem: "kubernetes-compatibility",
    description:
      "Directional Kubernetes API server, kubelet, kube-proxy and kubectl version skew policies from the official policy page.",
    async import(context: ImporterContext) {
      await readKubernetesCompatibilitySelection();
      const accessedAt = isoDate(context.now);
      const html = await context.fetchText(KUBERNETES_VERSION_SKEW_URL, { accept: "text/html" });
      const rows = parseKubernetesSkewRows(html, accessedAt);
      if (!rows.length) throw new Error("Kubernetes version skew policy page did not contain usable policy rows.");
      const table: CompatibilityTable = {
        $schema: COMPAT_SCHEMA,
        schemaVersion: "ebb.compat.v1",
        rows,
      };
      return { table, notes: [] };
    },
  };
}
