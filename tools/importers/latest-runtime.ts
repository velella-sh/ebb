import { evidenceGateNames } from "../../src/evidence-gates.js";
import type { RuntimeSupport } from "../../src/data-update/runtime-support.js";
import { parsePurl } from "../../src/purl.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { releaseHistoryFor } from "../../src/release-history.js";
import { parseVers, versContains, versionScheme } from "../../src/vers.js";
import { isoDate } from "./canonical.js";
import { nodeEnginesVers, requiresPythonVers } from "./compat-ranges.js";
import { fetchJson, type ImporterContext } from "./types.js";

interface Manifest {
  version: string;
  require?: { php?: string };
}

/** Only Composer operators with equivalent stable semver bounds are accepted. */
function phpRange(raw: string) {
  const arms = raw.split(/\|\|?/).map((s) => s.trim().replace(/^~([1-9]\d*\.\d+)$/, "^$1"));
  if (!arms.every((s) => /^(?:\^[1-9]\d*(?:\.\d+){0,2}|(?:>=|<)\d+(?:\.\d+){0,2}|(?:<=|>|=)?\d+\.\d+\.\d+)$/.test(s)))
    throw new Error("unsupported Composer range");
  return nodeEnginesVers(arms.join(" || "));
}

async function latest(context: ImporterContext, purl: string) {
  const { type, namespace, name } = parsePurl(purl);
  const id = namespace ? namespace + "/" + name : name;
  const accessedAt = isoDate(context.now);
  if (type === "npm") {
    const url = "https://registry.npmjs.org/" + encodeURIComponent(id) + "/latest";
    const manifest = await fetchJson<{ version: string; engines?: { node?: string } }>(context, url);
    return {
      latest: manifest.version,
      raw: manifest.engines?.node,
      runtime: "pkg:github/nodejs/node",
      normalize: nodeEnginesVers,
      source: { url, accessedAt },
    };
  }
  if (type === "pypi") {
    const url = "https://pypi.org/pypi/" + encodeURIComponent(name) + "/json";
    const { info, urls } = await fetchJson<{
      info: { version: string; requires_python?: string | null };
      urls: { requires_python?: string | null; yanked?: boolean }[];
    }>(context, url);
    const files = urls.filter((file) => !file.yanked);
    const raw =
      files.length && files.every((file) => file.requires_python === info.requires_python)
        ? info.requires_python
        : undefined;
    return {
      latest: info.version,
      raw,
      runtime: "pkg:github/python/cpython",
      normalize: requiresPythonVers,
      source: { url, accessedAt },
    };
  }
  if (type !== "composer" || !namespace) throw new Error("Unsupported package " + purl);
  const url = "https://packagist.org/packages/" + id + ".json";
  const data = await fetchJson<{ package: { versions: Record<string, Manifest> } }>(context, url);
  const compare = versionScheme("semver").compare;
  const stable = Object.values(data.package.versions).filter((m) => /^v?\d+\.\d+\.\d+$/.test(m.version));
  const manifest = stable.sort((a, b) => compare(b.version.replace(/^v/, ""), a.version.replace(/^v/, "")))[0];
  if (!manifest) throw new Error("No stable release for " + purl);
  return {
    latest: manifest.version,
    raw: manifest.require?.php,
    runtime: "pkg:generic/php",
    normalize: phpRange,
    source: { url, accessedAt },
  };
}

/** A single live witness suffices. An EOL verdict requires complete coverage of every admitted published line. */
export async function latestRuntimeSupport(
  context: ImporterContext,
  purl: string,
  rules: readonly RegistryV2Rule[],
): Promise<RuntimeSupport> {
  const { latest: version, raw, runtime, normalize, source } = await latest(context, purl);
  const row: RuntimeSupport = { purl, latest: version, runtime, source };
  if (typeof raw !== "string" || !raw.trim()) return row;
  row.constraint = raw;
  const { history } = releaseHistoryFor(runtime, source.accessedAt);
  if (!history) return row;
  let range;
  try {
    range = parseVers(normalize(raw));
  } catch {
    return row;
  }
  const compare = versionScheme(range.scheme).compare;
  const eligible = rules.filter(
    (r) =>
      r.purl === runtime &&
      ["end-of-life", "scheduled-end-of-life"].includes(r.event) &&
      r.deadline &&
      r.provenance.reviewedAt <= source.accessedAt &&
      evidenceGateNames(r).every((name) =>
        r.provenance.checks?.some((c) => c.check === name && c.tool === r.provenance.reviewer && c.result === "pass"),
      ) &&
      !r.provenance.checks?.some((c) => c.result === "fail" && c.tool === r.provenance.reviewer),
  );
  const lines: NonNullable<RuntimeSupport["lines"]> = [];
  // Only assert exhaustive coverage beyond the early gaps in the history tables.
  const floor = runtime === "pkg:generic/php" ? "7.0.0" : runtime === "pkg:github/nodejs/node" ? "18.0.0" : "3.10.0";
  let incomplete = versContains(range, "0.0.0") || range.constraints.some((c) => compare(c.version, floor) < 0);
  for (const { first, latest } of history.lines) {
    if (!latest) {
      incomplete = true;
      continue;
    }
    const witness = [latest, first].find((v) => versContains(range, v));
    if (!witness) {
      // An interior-only range cannot be proved or ruled out from the two endpoints.
      if (range.constraints.some((c) => compare(c.version, first) > 0 && compare(c.version, latest) < 0))
        incomplete = true;
      continue;
    }
    const matches = eligible.filter((r) => versContains(r.vers, witness));
    const rule = matches[0];
    const citation = rule?.sources[0];
    if (matches.length !== 1 || !rule?.deadline || !citation?.accessedAt || citation.accessedAt > source.accessedAt) {
      incomplete = true;
      continue;
    }
    const line = {
      version: witness,
      ruleId: rule.id,
      vers: rule.vers,
      deadline: rule.deadline,
      source: { url: citation.url, accessedAt: citation.accessedAt },
    };
    if (rule.deadline > source.accessedAt) return { ...row, history: history.source, lines: [line] };
    lines.push(line);
  }
  return incomplete || !lines.length ? row : { ...row, history: history.source, lines };
}
