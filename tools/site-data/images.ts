import { createEbb } from "../../src/create.js";
import { baseImageOf } from "../../src/image-variants.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const selection = [
  ["node", "Node.js", "nodejs", ["22", "24", "26"]],
  ["python", "Python", "python", ["3.11", "3.12", "3.13"]],
] as const;

export function imagePages(rules: readonly RegistryV2Rule[], dataVersion: string, asOf: string) {
  const { check } = createEbb({ ecosystems: [rules] });
  function deadline(purl: string, version: string, prefix: string) {
    const match = check(purl, version, { asOf }).matches.find((m) => m.ruleId.startsWith(prefix));
    const url = match?.sources[0]?.url;
    if (!match?.date || !url) throw new Error(`Missing sourced lifecycle for ${purl}@${version}`);
    return { date: match.date, url };
  }

  return selection.flatMap(([image, name, runtime, tags]) => {
    const purl = `pkg:docker/library/${image}`;
    const lines = tags.map((tag) => {
      const base = baseImageOf(purl, tag);
      if (base.status !== "known" || base.family !== "debian" || !base.codename)
        throw new Error(`Missing official variant for ${image}:${tag}`);
      const { repository, commit, path } = base.source;
      const language = deadline(`pkg:generic/${runtime}`, tag, `${runtime}.runtime.eol-`);
      const os = deadline(base.purl, base.version, `container.host-${base.family}.eol-`);
      const { status } = check(purl, tag, { asOf });
      return {
        id: `${image}-${tag.replaceAll(".", "-")}`,
        title: `${image}:${tag}`,
        tag,
        purl,
        status,
        runtime: `${name} ${tag}`,
        runtimeEnd: language.date,
        base: `Debian ${base.version} (${base.codename})`,
        baseEnd: os.date,
        evidence: `[Official tag](${repository}/blob/${commit}/${path}) · [Runtime schedule](${language.url}) · [Base OS schedule](${os.url})`,
      };
    });
    return lines.map((line, i) => {
      const next = lines
        .slice(i + 1)
        .find(
          (candidate) =>
            ["ok", "scheduled"].includes(candidate.status) && candidate.runtimeEnd > asOf && candidate.baseEnd > asOf,
        );
      return {
        ...line,
        dataVersion,
        asOf,
        summary: `Image verdict ${line.status}. ${line.runtime} reaches end of life on ${line.runtimeEnd}. Support for ${line.base} ends on ${line.baseEnd}.`,
        successor: next ? `[${next.title}](../${next.id}/)` : "No later supported tag in this selection.",
      };
    });
  });
}
