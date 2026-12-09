import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { fetchTopList, type TopList } from "../../coverage/top-lists.js";

export const PYPI_TOP_COUNT = 15_000;
export const PYPI_TOP_PATH = "tools/importers/selection/pypi-top.json";

type PypiSelectionFile = Omit<TopList, "packages"> & { names: string[] };

export function serializePypiSelection({ packages, ...snapshot }: TopList): string {
  return JSON.stringify({ ...snapshot, names: packages.map(({ name }) => name) }, null, 2) + "\n";
}

export async function readPypiSelection(path = PYPI_TOP_PATH): Promise<TopList> {
  const { names, ...snapshot } = JSON.parse(await readFile(path, "utf8")) as PypiSelectionFile;
  if (
    snapshot.registry !== "pypi" ||
    !/^https:\/\/raw\.githubusercontent\.com\/hugovk\/top-pypi-packages\/[a-f0-9]{40}\/top-pypi-packages-30-days\.min\.json$/u.test(
      snapshot.sourceUrl,
    ) ||
    !/^[0-9a-f]{64}$/u.test(snapshot.sha256) ||
    !isIsoDate(snapshot.sourceDate) ||
    !Array.isArray(names) ||
    names.length === 0 ||
    (path === PYPI_TOP_PATH && names.length !== PYPI_TOP_COUNT) ||
    new Set(names).size !== names.length ||
    names.some((name) => typeof name !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name))
  ) {
    throw new Error(`Invalid PyPI selection: ${path}`);
  }
  return { ...snapshot, packages: names.map((name, index) => ({ name, rank: index + 1 })) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? PYPI_TOP_PATH;
  const snapshot = await fetchTopList("pypi", PYPI_TOP_COUNT);
  const old = await readPypiSelection(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (old?.sha256 !== snapshot.sha256) await writeFile(path, serializePypiSelection(snapshot));
}
