import { createInterface } from "node:readline";
import { asOf, check } from "@velella/ebb";
import type { EolPrediction } from "@velella/ebb/forecast";
import { purlToEcosystems, setDataLoader } from "@velella/ebb/data/load";
import { normalizePurl, purlIdentity } from "@velella/ebb/purl";
import { predictionForVersion } from "@velella/ebb/forecast";
import { lifecycleEventPrecedence, REGISTRY_V2_SCHEMA_VERSION, type RegistryV2, type RegistryV2Rule } from "@velella/ebb/registry";
import { VersError } from "@velella/ebb/purl";

interface Request {
  rules: RegistryV2Rule[];
  unmaintained?: RegistryV2["unmaintained"];
  query: { purl: string; version: string; asOf: string; historical?: boolean };
  predictions?: EolPrediction[];
  aliases?: Array<{ canonical: string; purl: string }>;
  profiles?: string[];
  operation?: string;
  input?: unknown;
}

interface Response {
  status: string;
  event: string | null;
  deadline: string | null;
  matchedRuleIds: string[];
  reason?: string;
  matchedVia?: string;
  replacements?: Array<{ purl: string; kind: string; vers?: string }>;
  prediction?: unknown;
  unmaintainedEvidence?: NonNullable<RegistryV2["unmaintained"]>[number]["evidence"];
}

function answer({ rules, query, predictions, aliases, profiles, unmaintained }: Request): Response {
  const identity = purlIdentity(normalizePurl(query.purl));
  // The pair resolves in both directions: a canonical query reaches a legacy-stored rule and a legacy query reaches
  // a canonical-stored one.
  const legacy = aliases?.find(({ canonical }) => canonical === identity)?.purl;
  const canonicalIdentity = aliases?.find(({ purl }) => purl === identity)?.canonical;
  const storedIdentity = [...rules, ...(unmaintained ?? [])].some(({ purl }) => purl === identity) ? identity : (legacy ?? canonicalIdentity ?? identity);
  const wantsReplacements = profiles?.includes("replacements");
  const visible = rules.filter(
    (rule) => rule.purl === storedIdentity && (!query.historical || rule.provenance.observedAt <= query.asOf),
  );
  const readSync = (path: string) => {
    const ecosystem = path.replace(/^registry\//u, "").replace(/\.json$/u, "");
    const observations = unmaintained?.filter(({ purl }) => purlToEcosystems(purl)[0] === ecosystem);
    return { schemaVersion: REGISTRY_V2_SCHEMA_VERSION, ecosystem, rules: rules.filter((rule) => rule.ecosystem === ecosystem),
      ...(observations?.length && { unmaintained: observations }) };

  };
  setDataLoader({ readSync, read: async (path: string) => readSync(path) } as Parameters<typeof setDataLoader>[0]);

  try {
    const result = query.historical
      ? asOf(query.asOf, { rules }).check(storedIdentity, query.version)
      : check(storedIdentity, query.version, query.asOf);
    const matchesById = new Map(result.matches.map((match) => [match.ruleId, match]));
    const matched = visible.filter((rule) => matchesById.has(rule.id));
    const event = (rule: RegistryV2Rule) => {
      const effective = matchesById.get(rule.id)?.event;
      return query.historical && rule.event === "scheduled-end-of-life" && effective === "end-of-life"
        ? effective
        : rule.event;
    };
    matched.sort((a, b) => {
      const priority = lifecycleEventPrecedence.indexOf(event(a)) - lifecycleEventPrecedence.indexOf(event(b));
      return priority || (matchesById.get(a.id)?.date ?? "9999-99-99").localeCompare(matchesById.get(b.id)?.date ?? "9999-99-99");
    });
    const first = matched[0];
    const response: Response = {
      status: first ? "affected" : result.reason ? "unknown" : visible.length ? "no-match" : "unknown",
      event: first ? event(first) : null,
      deadline: first ? matchesById.get(first.id)?.date ?? null : null,
      matchedRuleIds: matched.map(({ id }) => id),
      ...(result.reason ? { reason: result.reason } : {}),
    };
    if (result.unmaintainedEvidence) response.unmaintainedEvidence = result.unmaintainedEvidence;
    if (first && storedIdentity !== identity) response.matchedVia = "alias";
    if (wantsReplacements) {
      response.replacements = (matchesById.get(first?.id ?? "")?.replacements ?? []).map(({ purl, kind, vers }) =>
        vers === undefined ? { purl, kind } : { purl, kind, vers },
      );
    }
    if (predictions !== undefined) {
      const prediction = predictionForVersion(predictions.filter((record) => record.purl === identity), visible, query.version);
      response.prediction = prediction ? { kind: "predicted", ...prediction.predictedEnd, confidence: prediction.confidence } : null;
    }
    return response;
  } catch (error) {
    const invalidDate = (error as { code?: string } | null)?.code === "invalid-date";
    if (!invalidDate && !(error instanceof VersError)) throw error;
    return {
      status: invalidDate ? "invalid-date" : "invalid-version",
      event: null,
      deadline: null,
      matchedRuleIds: [],
      ...(predictions === undefined ? {} : { prediction: null }),
      ...(wantsReplacements ? { replacements: [] } : {}),
    };
  }
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const request = JSON.parse(line) as Request;
  const response = request.profiles?.includes("signed-distribution")
    ? (await import("./distribution-js.ts")).answerDistribution(request as { operation: string; input: unknown })
    : answer(request);
  process.stdout.write(`${JSON.stringify(response)}\n`);
}
