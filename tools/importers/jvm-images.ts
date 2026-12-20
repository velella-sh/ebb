import { normalizeVers, versContains } from "../../src/vers.js";
import { observedTags } from "./container-tags.js";
import { jvmPolicies, type JvmPolicy } from "./jvm-vendors.js";
import type { DraftRule } from "./types.js";

export const jvmImagePolicies = {
  amazoncorretto: { policy: "corretto", aliases: ["", "-jdk", "-al2023", "-alpine"] },
  "azul-zulu": { policy: "zulu", aliases: ["-jdk-almalinux", "-jdk-alpine"] },
  "eclipse-temurin": { policy: "temurin", aliases: ["", "-jdk", "-jdk-alpine"] },
} as const satisfies Record<string, { policy: JvmPolicy; aliases: readonly string[] }>;

export type JvmImage = keyof typeof jvmImagePolicies;

export function jvmImageSource(name: JvmImage, commit: string) {
  return `https://raw.githubusercontent.com/docker-library/official-images/${commit}/library/${name}`;
}

/** Apply product maintenance dates to explicit, major-bound official tags. */
export function jvmImageDrafts(
  name: JvmImage,
  commit: string,
  body: string,
  productRules: readonly DraftRule[],
): DraftRule[] {
  const { policy, aliases }: { policy: JvmPolicy; aliases: readonly string[] } = jvmImagePolicies[name];
  const tags = observedTags(body, name).filter(({ tag, version }) => {
    const major = version.split(".")[0]!;
    return aliases.some((suffix) => tag === major + suffix);
  });
  return productRules.flatMap((rule) => {
    const source = rule.sources[0];
    if (rule.purl !== jvmPolicies[policy][1] || !rule.deadline || !source) return [];
    const matches = tags.filter(({ version }) => versContains(rule.vers, version)).map(({ tag }) => tag);
    if (!matches.length) return [];
    return [
      {
        id: `container.jvm.${name}.${rule.id.split(".").at(-1)}`,
        ecosystem: "container",
        purl: `pkg:docker/library/${name}`,
        vers: normalizeVers(`vers:semver/${matches.join("|")}`),
        event: rule.event,
        title: `${name} official image: ${rule.title}`,
        summary: `${rule.summary} The Docker Official Images definition links these tags to that JDK release line.`,
        severity: rule.severity,
        deadline: rule.deadline,
        ...(rule.endOfLifeMonth ? { endOfLifeMonth: rule.endOfLifeMonth } : {}),
        noSuccessor: { reason: "vendor-names-none", source: source.url },
        sources: [source, { title: `Docker Official Images library/${name}`, url: jvmImageSource(name, commit) }],
        "x-container-tags": { commit, productRule: rule.id, observedTags: matches },
      },
    ];
  });
}
