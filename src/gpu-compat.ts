import type { CompatibilityRow, CompatibilitySource } from "./compat.js";
import { EbbError } from "./errors.js";
import { purlIdentity } from "./purl.js";
import { parseVers, versContains } from "./vers.js";

export type GpuOs = "linux" | "windows";

export interface GpuCompatibilityQuery {
  /** `pkg:pypi/torch`, `pkg:pypi/tensorflow` or `pkg:pypi/tensorflow-gpu`. */
  readonly subject: `pkg:pypi/${string}`;
  readonly version: string;
  readonly os: GpuOs;
  /** Official build variant such as `cu121`, or `cpu`. */
  readonly build?: string;
  /** NVIDIA driver version. Without it the answer lists requirements only. */
  readonly driver?: string;
  /** CUDA runtime or local toolkit, as `major.minor`. */
  readonly cuda?: string;
  readonly cudnn?: string;
}

export interface GpuCompatibilityEvidence {
  readonly rowId: string;
  readonly source: CompatibilitySource;
}

export interface GpuCompatibilityResult {
  readonly schemaVersion: "ebb.gpu-compatibility.v1";
  readonly query: {
    readonly subject: string;
    readonly version: string;
    readonly os: GpuOs;
    readonly build: string | null;
    readonly driver: string | null;
    readonly cuda: string | null;
    readonly cudnn: string | null;
  };
  readonly status: "supported" | "not-supported" | "not-required" | "unknown";
  readonly reason: string;
  readonly requirement: {
    readonly cuda: string;
    readonly cudnn: string | null;
    /** `bundled` ships the CUDA runtime in the wheel; `tested-configuration` is a tested local toolkit tuple. */
    readonly runtime: "bundled" | "tested-configuration";
  } | null;
  readonly driver: { readonly minimum: string; readonly mode: "toolkit" | "minor-version" } | null;
  readonly caveats: readonly string[];
  readonly evidence: readonly GpuCompatibilityEvidence[];
}

const CUDA = "pkg:generic/nvidia/cuda";
const CUDNN = "pkg:generic/nvidia/cudnn";
const DRIVER = "pkg:generic/nvidia/driver";
const DOTTED = /^\d+(?:\.\d+){0,3}$/u;
const HARDWARE = "GPU architecture and hardware support are not evaluated.";
const MINOR = [
  "Minor version compatibility has a limited feature set; newer features can require a newer driver.",
  "Applications that compile to PTX need the driver that ships with their toolkit or newer.",
];

function requirement(row: CompatibilityRow, purl: string): string | undefined {
  return row.requires.find((entry) => entry.purl === purl)?.vers;
}

/** The exact version of an equality requirement such as `vers:intdot/12.1`. */
function exact(row: CompatibilityRow, purl: string): string | undefined {
  return requirement(row, purl)?.replace(/^vers:intdot\//u, "");
}

function contains(vers: string, version: string): boolean {
  return versContains(parseVers(vers), version);
}

function checkVersion(value: string | undefined, label: string): void {
  if (value !== undefined && !DOTTED.test(value))
    throw new EbbError("invalid-version", `Invalid ${label} version "${value}".`);
}

export function isGpuQuery(query: object): query is GpuCompatibilityQuery {
  return "os" in query && "subject" in query;
}

export function gpuSupports(rows: readonly CompatibilityRow[], query: GpuCompatibilityQuery): GpuCompatibilityResult {
  const subject = purlIdentity(query.subject);
  const { version, os } = query;
  if (os !== "linux" && os !== "windows")
    throw new EbbError("invalid-version", `Invalid os "${String(os)}"; expected linux or windows.`);
  checkVersion(query.driver, "driver");
  checkVersion(query.cuda, "CUDA");
  checkVersion(query.cudnn, "cuDNN");
  const build = query.build ?? null;
  const echo = {
    subject,
    version,
    os,
    build,
    driver: query.driver ?? null,
    cuda: query.cuda ?? null,
    cudnn: query.cudnn ?? null,
  };
  const evidence: GpuCompatibilityEvidence[] = [];
  const cite = (row: CompatibilityRow) => evidence.push({ rowId: row.id!, source: row.source });
  const answer = (
    status: GpuCompatibilityResult["status"],
    reason: string,
    extra: Partial<Pick<GpuCompatibilityResult, "requirement" | "driver" | "caveats">> = {},
  ): GpuCompatibilityResult => ({
    schemaVersion: "ebb.gpu-compatibility.v1",
    query: echo,
    status,
    reason,
    requirement: null,
    driver: null,
    caveats: [],
    ...extra,
    evidence,
  });

  if (build === "cpu") return answer("not-required", "a CPU-only build has no CUDA or driver requirement");

  const live = rows.filter((row) => row.withdrawn !== true && row.id?.startsWith("gpu-compatibility."));
  const framework = live.filter((row) => purlIdentity(row.subject) === subject && contains(row.subjectVers, version));
  if (!framework.length) return answer("unknown", "no official CUDA build or tested configuration covers this release");
  const torch = subject === "pkg:pypi/torch";
  // A torch scope is the build variant; its wheels cover Linux and Windows. A TensorFlow scope is the OS.
  const matching = framework.filter((row) =>
    torch ? build === null || row.scope === build : row.scope === os && build === null,
  );
  const tuple = matching.filter(
    (row) =>
      (query.cuda === undefined || contains(requirement(row, CUDA)!, query.cuda)) &&
      (query.cudnn === undefined ||
        (requirement(row, CUDNN) !== undefined && contains(requirement(row, CUDNN)!, query.cudnn))),
  );
  if (!tuple.length)
    return answer("unknown", "this combination is not listed; an absent tested combination is inconclusive");
  if (tuple.length > 1) return answer("unknown", "several builds exist for this release; specify build or cuda");
  const row = tuple[0]!;
  cite(row);
  const cuda = exact(row, CUDA)!;
  const needs: NonNullable<GpuCompatibilityResult["requirement"]> = {
    cuda,
    cudnn: exact(row, CUDNN) ?? null,
    runtime: torch ? "bundled" : "tested-configuration",
  };

  const nvidia = live.filter((entry) => purlIdentity(entry.subject) === CUDA && contains(entry.subjectVers, cuda));
  const toolkit = nvidia.find((entry) => entry.scope === `${os}-toolkit`);
  const minor = nvidia.find((entry) => entry.scope === `${os}-minor`);
  const minimum = (entry: CompatibilityRow) => requirement(entry, DRIVER)!.replace(/^vers:intdot\/>=/u, "");
  const floor = minor ?? toolkit;
  if (!floor)
    return answer("unknown", `no NVIDIA driver minimum is documented for CUDA ${cuda}`, { requirement: needs });
  const fallback = { minimum: minimum(floor), mode: minor ? ("minor-version" as const) : ("toolkit" as const) };

  if (query.driver === undefined) {
    cite(floor);
    return answer("unknown", "no driver version was supplied", { requirement: needs, driver: fallback });
  }
  if (toolkit && contains(requirement(toolkit, DRIVER)!, query.driver)) {
    cite(toolkit);
    return answer("supported", "the driver meets the toolkit's documented minimum", {
      requirement: needs,
      driver: { minimum: minimum(toolkit), mode: "toolkit" },
      caveats: [HARDWARE],
    });
  }
  cite(floor);
  if (minor && contains(requirement(minor, DRIVER)!, query.driver))
    return answer("supported", "the driver meets the minor version compatibility minimum of the CUDA release family", {
      requirement: needs,
      driver: fallback,
      caveats: [...MINOR, HARDWARE],
    });
  return answer("not-supported", `the driver is older than the documented minimum ${fallback.minimum}`, {
    requirement: needs,
    driver: fallback,
  });
}
