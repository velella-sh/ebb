import type { RegistryV2Rule } from "../../src/registry.js";
import { deriveComponentSlug } from "./slug.js";

const providers = new Map([
  ["openai-api", "OpenAI"],
  ["anthropic-api", "Anthropic"],
  ["gemini-api", "Google Gemini"],
  ["aws-bedrock", "Amazon Bedrock"],
]);

function countdown(date: string | undefined, asOf: string) {
  if (!date) return "No date announced";
  const days = (Date.parse(date) - Date.parse(asOf)) / 86400000;
  if (!days) return "Today";
  const duration = Math.abs(days) === 1 ? "1 day" : `${Math.abs(days)} days`;
  return days < 0 ? `${duration} ago` : `${duration} left`;
}

export function modelPages(
  rules: readonly RegistryV2Rule[],
  dataVersion: string,
  asOf: string,
  packageVersion?: string,
) {
  const seen = new Set<string>();
  return rules
    .filter((rule) => rule.ecosystem === "ai-models")
    .map((rule) => {
      const [, key, ...parts] = rule.purl.split("/");
      const provider = key && providers.get(key);
      const model = parts.pop();
      if (!key || !provider || !model) throw new Error(`Unknown model scope: ${rule.purl}`);
      // The event can change from deprecation to shutdown. Keep the regional identity.
      const id = deriveComponentSlug(key, [...parts, model].join("/"));
      if (seen.has(id)) throw new Error(`Duplicate model route: ${id}`);
      seen.add(id);
      const region = parts.join("/");
      const title = `${provider}${region ? " (" + region + ")" : ""} · ${model}`;
      const notice = rule["x-model-notice"] as { announcedAt?: string } | undefined;
      const announced = notice?.announcedAt;
      const shutdown = rule.event === "deprecated" ? undefined : rule.deadline;
      const action = rule.estimated ? "Earliest possible shutdown" : "Shutdown";
      const retirement = shutdown ? `${action} on ${shutdown}` : "Deprecated without a shutdown date";
      const successors = rule.replacements?.map((target) => target.name).join(", ") || rule.replacement;
      return {
        id,
        title,
        provider,
        key,
        model,
        region: region || undefined,
        dataVersion,
        packageVersion,
        asOf,
        ruleId: rule.id,
        status: rule.event,
        announced,
        shutdown,
        action,
        updated: rule.provenance.reviewedAt,
        retirement: shutdown ? `${shutdown}${rule.estimated ? " (earliest)" : ""}` : "Unannounced",
        order: `${shutdown ?? "9999-12-31"}-${id}`,
        countdown: countdown(shutdown, asOf),
        successors: successors || "None listed",
        summary: `${title}. ${retirement}.${announced ? " Announced " + announced + "." : ""}${successors ? " Successor: " + successors + "." : ""}`,
        claims: { status: rule.sources.map(({ title, url }, index) => ({ id: `source-${index + 1}`, title, url })) },
      };
    })
    .sort((a, b) => a.order.localeCompare(b.order));
}
