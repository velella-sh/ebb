import { normalizeVersionInput } from "../../src/check-core.js";
import { normalizePurl, parsePurl, PurlError, purlIdentity } from "../../src/purl.js";
import { versContains, VersError } from "../../src/vers.js";

export interface ExplorerData {
  dataVersion: string;
  rules: readonly {
    id: string;
    purl: string;
    vers: string;
    event: string;
    deadline: string | null;
    slug: string;
    source: string;
    versionRule: boolean;
  }[];
}

export function exploreLifecycle(input: string, data: ExplorerData) {
  const [purlText, versionText, extra] = input.trim().split(/\s+/u);
  const empty = (status: "error" | "no-data", message: string) => ({ status, message, records: [] });
  if (!purlText || extra) {
    return empty("error", "Enter one Package URL, optionally followed by a version.");
  }
  try {
    const purl = parsePurl(normalizePurl(purlText));
    const identity = purlIdentity(purl);
    if (purl.version && versionText) {
      return empty("error", "Enter the version in the Package URL or after it, once.");
    }
    const rawVersion = purl.version ?? versionText;
    const version = rawVersion === undefined ? undefined : normalizeVersionInput(rawVersion);
    if (version === "") return empty("error", "Enter a valid version.");

    const candidates = data.rules.filter((rule) => purlIdentity(rule.purl) === identity);
    if (candidates.length === 0) {
      return empty("no-data", `No rules for ${identity} in signed data ${data.dataVersion}.`);
    }
    const matches =
      version === undefined
        ? candidates
        : candidates.filter((rule) => rule.versionRule && versContains(rule.vers, version));
    if (matches.length === 0) {
      return empty("no-data", `No rule matches ${identity} at ${rawVersion} in signed data ${data.dataVersion}.`);
    }

    return {
      status: "ok" as const,
      message: `${matches.length} matching ${matches.length === 1 ? "rule" : "rules"} in signed data ${data.dataVersion}.`,
      records: matches.map((rule) => ({
        Rule: rule.id,
        Event: rule.event,
        "Affected versions": rule.vers,
        "Lifecycle date": rule.deadline ?? "No published date",
        link: `/ebb/rules/${rule.slug}/`,
        source: rule.source,
      })),
    };
  } catch (error) {
    if (error instanceof PurlError) return empty("error", "Enter a valid Package URL, such as pkg:npm/request.");
    if (error instanceof VersError) return empty("error", "Enter a valid version for this package.");
    throw error;
  }
}

type ExplorerInput = { kind: "paste"; text: string } | { kind: "url"; value: string };

export default {
  contractVersion: 1,
  name: "ebb-explorer",
  inputs: ["paste", "url"],
  maxInputBytes: 1024,
  async run(input: ExplorerInput, context: { data(name: string): Promise<Uint8Array> }) {
    const bytes = await context.data("_data/site-records/explorer.json");
    const data = JSON.parse(new TextDecoder().decode(bytes)) as ExplorerData;
    return exploreLifecycle(input.kind === "paste" ? input.text : input.value, data);
  },
};
