import { createInterface } from "node:readline";
import { asOf, check } from "@velella/ebb";
import { setDataLoader } from "@velella/ebb/data/load";
import { normalizePurl, purlIdentity } from "@velella/ebb/purl";
import { predictionForVersion } from "@velella/ebb/predict";
import { lifecycleEventPrecedence, REGISTRY_V2_SCHEMA_VERSION } from "@velella/ebb/registry";
import { VersError } from "@velella/ebb/vers";
import { answerDistribution } from "./distribution-js.mjs";

function answer({ rules, query, predictions, aliases, profiles }) {
  const identity = purlIdentity(normalizePurl(query.purl));
  const legacy = aliases?.find(({ canonical }) => canonical === identity)?.purl;
  const storedIdentity = rules.some(({ purl }) => purl === identity) ? identity : (legacy ?? identity);
  const wantsReplacements = profiles?.includes("replacements");
  const visible = rules.filter(
    (rule) => rule.purl === storedIdentity && (!query.historical || rule.provenance.observedAt <= query.asOf),
  );
  const readSync = (path) => {
    const ecosystem = path.replace(/^registry\//u, "").replace(/\.json$/u, "");
    return { schemaVersion: REGISTRY_V2_SCHEMA_VERSION, ecosystem, rules: rules.filter((rule) => rule.ecosystem === ecosystem) };
  };
  setDataLoader({ readSync, read: async (path) => readSync(path) });

  try {
    const result = query.historical
      ? asOf(query.asOf, { rules }).check(storedIdentity, query.version)
      : check(storedIdentity, query.version, query.asOf);
    const matchesById = new Map(result.matches.map((match) => [match.ruleId, match]));
    const matched = visible.filter((rule) => matchesById.has(rule.id));
    const event = (rule) => {
      const effective = matchesById.get(rule.id)?.event;
      return query.historical && rule.event === "scheduled-end-of-life" && effective === "end-of-life"
        ? effective
        : rule.event;
    };
    matched.sort((a, b) => {
      const priority = lifecycleEventPrecedence.indexOf(event(a)) - lifecycleEventPrecedence.indexOf(event(b));
      return priority || (a.deadline ?? "9999-99-99").localeCompare(b.deadline ?? "9999-99-99");
    });
    const first = matched[0];
    const response = {
      status: first ? "affected" : visible.length ? "no-match" : "unknown",
      event: first ? event(first) : null,
      deadline: first?.deadline ?? null,
      matchedRuleIds: matched.map(({ id }) => id),
    };
    if (first && storedIdentity !== identity) response.matchedVia = "alias";
    if (wantsReplacements) {
      response.replacements = (matchesById.get(first?.id)?.replacements ?? []).map(({ purl, kind, vers }) =>
        vers === undefined ? { purl, kind } : { purl, kind, vers },
      );
    }
    if (predictions !== undefined) {
      const prediction = predictionForVersion(predictions.filter((record) => record.purl === identity), visible, query.version);
      response.prediction = prediction ? { kind: "predicted", ...prediction.predictedEnd, confidence: prediction.confidence } : null;
    }
    return response;
  } catch (error) {
    const invalidDate = error?.code === "invalid-date";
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
  const request = JSON.parse(line);
  const response = request.profiles?.includes("signed-distribution") ? answerDistribution(request) : answer(request);
  process.stdout.write(`${JSON.stringify(response)}\n`);
}
