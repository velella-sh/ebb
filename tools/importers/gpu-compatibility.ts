import type { CompatibilityRow, CompatibilityTable } from "../../src/compat.js";
import { versionScheme } from "../../src/vers.js";
import { isoDate } from "./canonical.js";
import { sortCompatibilityRows } from "./database-driver-compatibility.js";
import { readGpuCompatibilitySelection } from "./selection/gpu-compatibility.js";
import type { CompatibilityImporter, ImporterContext } from "./types.js";

export const NVIDIA_MINOR_URL = "https://docs.nvidia.com/deploy/cuda-compatibility/minor-version-compatibility.html";
export const NVIDIA_NOTES_URL = "https://docs.nvidia.com/cuda/cuda-toolkit-release-notes/index.html";
export const PYTORCH_URL = "https://pytorch.org/get-started/previous-versions/";
export const TENSORFLOW_URL = "https://www.tensorflow.org/install/source#gpu";
/** tensorflow.org refuses automated requests; this is the same page's source in the TensorFlow docs repository. */
export const TENSORFLOW_SOURCE_URL =
  "https://raw.githubusercontent.com/tensorflow/docs/master/site/en/install/source.md";

const SCHEMA = "https://velella.sh/ebb/schemas/lifecycle/runtime-support.schema.json";
const CUDA = "pkg:generic/nvidia/cuda";
const CUDNN = "pkg:generic/nvidia/cudnn";
const DRIVER = "pkg:generic/nvidia/driver";
const OSES = ["linux", "windows"] as const;

export interface Parsed {
  rows: CompatibilityRow[];
  unresolved: { scope: string; reason: string }[];
}

function text(html: string): string {
  return html
    .replace(/<[^>]+>/gu, " ")
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replace(/\s+/gu, " ")
    .trim();
}

function tableRows(html: string): string[][] {
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/giu)].map((row) =>
    [...row[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/giu)].map((cell) => text(cell[1]!)),
  );
}

function driverRow(
  id: string,
  family: string,
  driver: string,
  scope: string,
  url: string,
  title: string,
  accessedAt: string,
): CompatibilityRow {
  return {
    id: `gpu-compatibility.nvidia.${id}`,
    subject: CUDA,
    subjectVers: family,
    requires: [{ purl: DRIVER, vers: `vers:intdot/>=${driver}` }],
    kind: "documented",
    scope,
    source: { url, title, accessedAt },
  };
}

/** Release-family minimum drivers for minor version compatibility. */
export function parseNvidiaMinorCompatibility(html: string, accessedAt: string): CompatibilityRow[] {
  // The page states the exact 11.x drivers only in a note below the family table.
  const eleven = /(\d+\.\d+\.\d+) \(Linux\) \/ (\d+\.\d+) \(Windows\)/u.exec(text(html));
  return tableRows(html).flatMap(([toolkit, minimum]) => {
    const major = /^CUDA (\d+)\.x$/u.exec(toolkit ?? "")?.[1];
    const family = /^>= ?(\d+(?:\.\d+)*)$/u.exec(minimum ?? "")?.[1];
    if (!major || !family) return [];
    return OSES.map((os, index) =>
      driverRow(
        `minor.${major}.${os}`,
        `vers:intdot/>=${major}|<${Number(major) + 1}`,
        (major === "11" && eleven?.[index + 1]) || family,
        `${os}-minor`,
        NVIDIA_MINOR_URL,
        "NVIDIA CUDA minor version compatibility",
        accessedAt,
      ),
    );
  });
}

/** The lowest driver each toolkit line ships with, from the release notes' corresponding-driver table. */
export function parseNvidiaToolkitDrivers(html: string, accessedAt: string): CompatibilityRow[] {
  const compare = versionScheme("intdot").compare;
  const lowest = new Map<string, string>();
  for (const [toolkit, linux, windows] of tableRows(html)) {
    const line = /^CUDA (\d+)\.(\d+)/u.exec(toolkit ?? "");
    if (!line || /\bRC\b/u.test(toolkit!)) continue;
    [linux, windows].forEach((cell, index) => {
      const driver = /^>= ?(\d+(?:\.\d+)*)$/u.exec(cell ?? "")?.[1];
      if (!driver) return;
      const key = `${line[1]}.${line[2]}|${OSES[index]}`;
      const known = lowest.get(key);
      if (!known || compare(driver, known) < 0) lowest.set(key, driver);
    });
  }
  return [...lowest].map(([key, driver]) => {
    const [version, os] = key.split("|") as [string, string];
    const [major, minor] = version.split(".").map(Number) as [number, number];
    return driverRow(
      `toolkit.${version}.${os}`,
      `vers:intdot/>=${version}|<${major}.${minor + 1}`,
      driver,
      `${os}-toolkit`,
      NVIDIA_NOTES_URL,
      "NVIDIA CUDA Toolkit release notes: corresponding driver versions",
      accessedAt,
    );
  });
}

/** One row per official CUDA wheel command. CPU, ROCm and unqualified default wheels are not CUDA evidence. */
export function parsePytorchBuilds(html: string, accessedAt: string): Parsed {
  const builds = new Map<string, { version: string; variant: string }>();
  for (const line of html.replaceAll("&amp;", "&").split("\n")) {
    const version = /\bpip3? install\b.*?\btorch==(\d+\.\d+\.\d+)(?:\+(\w+))?/u.exec(line);
    if (!version) continue;
    const variant = version[2] ?? /\/whl\/(cu\d+)\b/u.exec(line)?.[1];
    if (!variant || !/^cu\d+$/u.test(variant)) continue;
    builds.set(`${version[1]}.${variant}`, { version: version[1]!, variant });
  }
  const rows = [...builds].map(([key, { version, variant }]) => {
    const digits = variant.slice(2);
    return {
      id: `gpu-compatibility.torch.${key}`,
      subject: "pkg:pypi/torch",
      subjectVers: `vers:pypi/${version}`,
      requires: [{ purl: CUDA, vers: `vers:intdot/${digits.slice(0, -1)}.${digits.slice(-1)}` }],
      kind: "documented" as const,
      scope: variant,
      source: { url: PYTORCH_URL, title: "PyTorch previous versions", accessedAt },
    };
  });
  return {
    rows,
    unresolved: [
      {
        scope: "PyTorch default PyPI wheels",
        reason: "A command without a CUDA index or local version does not state its CUDA runtime.",
      },
    ],
  };
}

/** Tested Linux and Windows GPU build configurations. */
export function parseTensorflowConfigurations(markdown: string, accessedAt: string): Parsed {
  const rows: CompatibilityRow[] = [];
  const unresolved: Parsed["unresolved"] = [];
  const tested = markdown.slice(markdown.indexOf("## Tested build configurations"));
  for (const section of tested.split(/^### /mu).slice(1)) {
    const os = /^(Linux|Windows)\b/u.exec(section)?.[1]?.toLowerCase();
    const gpu = section.split(/^#### /mu).find((part) => part.startsWith("GPU"));
    if (!os || !gpu) continue;
    const [header, ...body] = tableRows(gpu);
    const cudnnAt = header?.indexOf("cuDNN") ?? -1;
    const cudaAt = header?.indexOf("CUDA") ?? -1;
    if (cudnnAt < 0 || cudaAt < 0) continue;
    for (const cells of body) {
      const name = /^(tensorflow(?:_gpu)?)-(\d+\.\d+\.\d+)$/u.exec(cells[0] ?? "");
      const cuda = cells[cudaAt] ?? "";
      const cudnn = cells[cudnnAt] ?? "";
      if (!name || !/^\d+(?:\.\d+)?$/u.test(cuda) || !/^\d+(?:\.\d+)?$/u.test(cudnn)) {
        unresolved.push({
          scope: `TensorFlow ${os} ${cells[0] ?? "row"}`,
          reason: `The row does not state one exact release, CUDA and cuDNN version (CUDA "${cuda}", cuDNN "${cudnn}").`,
        });
        continue;
      }
      const packageName = name[1]!.replace("_", "-");
      rows.push({
        id: `gpu-compatibility.${packageName}.${name[2]}.${os}`,
        subject: `pkg:pypi/${packageName}`,
        subjectVers: `vers:pypi/${name[2]}`,
        requires: [
          { purl: CUDA, vers: `vers:intdot/${cuda}` },
          { purl: CUDNN, vers: `vers:intdot/${cudnn}` },
        ],
        kind: "documented",
        scope: os,
        source: { url: TENSORFLOW_URL, title: "TensorFlow tested build configurations", accessedAt },
        note: "A tested configuration; other combinations are not stated to be unsupported.",
      });
    }
  }
  return { rows, unresolved };
}

/** Drops every claim id whose rows disagree instead of picking one. */
export function withoutContradictions(rows: readonly CompatibilityRow[]): Parsed {
  const byId = new Map<string, CompatibilityRow[]>();
  for (const row of rows) byId.set(row.id!, [...(byId.get(row.id!) ?? []), row]);
  const result: Parsed = { rows: [], unresolved: [] };
  for (const [id, claims] of byId) {
    if (new Set(claims.map((row) => JSON.stringify(row.requires))).size === 1) result.rows.push(claims[0]!);
    else result.unresolved.push({ scope: id, reason: "The source states contradictory requirements." });
  }
  return result;
}

export function gpuCompatibilityImporter(): CompatibilityImporter {
  return {
    format: "compatibility",
    id: "gpu-compatibility",
    ecosystem: "gpu-compatibility",
    description: "NVIDIA driver minima and official PyTorch and TensorFlow CUDA build configurations.",
    async import(context: ImporterContext) {
      await readGpuCompatibilitySelection();
      const accessedAt = isoDate(context.now);
      const [minor, notesPage, pytorch, tensorflow] = await Promise.all(
        [NVIDIA_MINOR_URL, NVIDIA_NOTES_URL, PYTORCH_URL, TENSORFLOW_SOURCE_URL].map((url) => context.fetchText(url)),
      );
      const parts = [
        parseNvidiaMinorCompatibility(minor!, accessedAt),
        parseNvidiaToolkitDrivers(notesPage!, accessedAt),
        parsePytorchBuilds(pytorch!, accessedAt).rows,
        parseTensorflowConfigurations(tensorflow!, accessedAt).rows,
      ];
      // A partial page must fail the import so the previous snapshot survives.
      if (parts.some((rows) => rows.length === 0)) throw new Error("A GPU compatibility source had no expected table.");
      const merged = withoutContradictions(parts.flat());
      const table: CompatibilityTable = {
        $schema: SCHEMA,
        schemaVersion: "ebb.compat.v1",
        rows: sortCompatibilityRows(merged.rows),
      };
      return { table, notes: merged.unresolved.map(({ scope, reason }) => `${scope}: ${reason}`) };
    },
  };
}
