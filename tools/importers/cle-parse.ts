import { createHash } from "node:crypto";
import { CLE_SCHEMA } from "../../src/export/cle.js";
import { parsePurl, purlIdentity } from "../../src/purl.js";
import { registryV2Issues } from "../../src/registry.js";
import { cleValidator, type ClePage } from "../static-api/cle.js";
import { isoDate } from "./canonical.js";
import { fetchJson, ImporterError, type DraftRule, type ImporterContext, type ImporterOutput } from "./types.js";

export interface CleFeed {
  url: string;
  owner: string;
  announcement: string;
  terms: string;
  purl: string;
  /** Publisher documents archive events as removal from primary download channels. */
  distribution?: string;
}

// Apache Trusted Releases still writes this identifier from the published prose.
const cleSchemaIds = [CLE_SCHEMA, "https://ecma-tc54.github.io/ECMA-428/cle.v1.0.0.schema.json"];

function normalizeApacheReleases(body: unknown, origin: string): unknown {
  if (origin !== "https://release-catalog.apache.org" || !body || typeof body !== "object") return body;
  const page = body as { $schema?: unknown; events?: Array<{ type?: unknown; references?: unknown }> };
  if (page.$schema !== cleSchemaIds[1] || !Array.isArray(page.events)) return body;
  // ATR attaches artifact references to released events in its older schema. Those events
  // never draft a rule. Validate the rest of the response against the unmodified TC54 schema.
  return {
    ...page,
    events: page.events.map((event) => {
      if (event?.type !== "released") return event;
      const { references: _references, ...rest } = event;
      return rest;
    }),
  };
}

export async function readCleFeed(feed: CleFeed, ecosystem: string, context: ImporterContext): Promise<ImporterOutput> {
  const validator = await cleValidator();
  const pages = new Set<string>();
  const origin = new URL(feed.url).origin;
  const events = new Map<number, { event: ClePage["events"][number]; url: string; pointer: string }>();
  const policies = new Set<string>();
  let url: string | undefined = feed.url;
  let minimumId = 0;
  while (url) {
    const parsedUrl = new URL(url);
    if (
      parsedUrl.protocol !== "https:" ||
      parsedUrl.origin !== origin ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.hash
    ) {
      throw new ImporterError(`CLE page must stay on the feed's HTTPS origin: ${url}`);
    }
    if (pages.has(url) || pages.size >= 100)
      throw new ImporterError(`CLE pagination repeated a page or exceeded 100 pages: ${url}`);
    const raw: unknown = await fetchJson<unknown>(context, url, { redirect: "error" });
    const body: unknown = normalizeApacheReleases(raw, origin);
    if (!validator(body) || !cleSchemaIds.includes(body.$schema)) {
      throw new ImporterError(`Invalid CLE 1.0.0 document at ${url}: ${JSON.stringify(validator.errors)}`);
    }
    const identifiers = typeof body.identifier === "string" ? [body.identifier] : body.identifier;
    if (!identifiers.includes(feed.purl) || identifiers.some((id) => !id.startsWith("pkg:"))) {
      throw new ImporterError(`CLE page does not identify ${feed.purl}: ${url}`);
    }
    pages.add(url);
    for (const support of body.definitions?.support ?? []) policies.add(support.id);
    let previousId = Infinity;
    for (const [index, event] of body.events.entries()) {
      if (event.id >= previousId || event.id <= minimumId || events.has(event.id)) {
        throw new ImporterError(`CLE event IDs are out of sequence at ${url}`);
      }
      events.set(event.id, { event, url, pointer: `/events/${index}/effective` });
      previousId = event.id;
    }
    minimumId = body.events[0]!.id;
    url = body.next ? new URL(body.next, url).href : undefined;
  }

  const notes: string[] = [];
  const rules: ImporterOutput["rules"] = [];
  const withdrawn = new Set<number>();
  // Newest-first processing also handles withdrawal of a withdrawal.
  const ordered = [...events.values()].sort((a, b) => b.event.id - a.event.id);
  for (const { event } of ordered) {
    if (
      event.type === "withdrawn" &&
      event.eventId !== undefined &&
      event.eventId < event.id &&
      !withdrawn.has(event.id)
    ) {
      withdrawn.add(event.eventId);
    }
  }
  const accessedAt = isoDate(context.now);
  const purl = purlIdentity(feed.purl);
  for (const { event, url, pointer } of ordered) {
    if (withdrawn.has(event.id)) {
      notes.push(`Event ${event.id}: withdrawn by the publisher.`);
      continue;
    }
    const deadline = event.effective.slice(0, 10);
    const future = deadline > accessedAt;
    const kind =
      event.type === "endOfLife"
        ? future
          ? "scheduled-end-of-life"
          : "end-of-life"
        : event.type === "endOfSupport" && event.supportId && policies.has(event.supportId) && !future
          ? "end-of-support"
          : event.type === "endOfDistribution" && feed.distribution && !future
            ? "removed"
            : undefined;
    if (!kind || !event.versions?.length) {
      notes.push(`Event ${event.id}: ${event.type} has no supported Ebb projection in this feed.`);
      continue;
    }
    // Per-range IDs stay unchanged when another range is added or reordered upstream.
    const ranges = [...event.versions].sort((a, b) => a.range.localeCompare(b.range));
    const name = parsePurl(purl).name;
    for (const { range } of ranges) {
      const id = `${ecosystem}.cle.${name}.${event.id}.${createHash("sha256").update(range).digest("hex").slice(0, 16)}`;
      const rule: DraftRule = {
        id,
        ecosystem,
        purl,
        vers: range,
        event: kind,
        title: `${name}: ${event.type} on ${deadline}`,
        summary:
          kind === "removed"
            ? `${feed.owner} removed this release from ${feed.distribution}. Archived copies can remain available.`
            : `${feed.owner} reports ${event.type}${event.supportId ? ` for ${event.supportId}` : ""} on ${deadline}.`,
        severity: future ? "low" : "medium",
        deadline,
        ...(kind === "removed" ? { "x-cle": { distributionChannel: feed.distribution } } : {}),
        ...(event.type === "endOfLife" ? { "x-cle": { terminal: true } } : {}),
        sources: [{ title: `${feed.owner} CLE`, url, pointer, accessedAt }],
      };
      const issues = registryV2Issues({
        schemaVersion: "ebb.registry.v2",
        ecosystem,
        rules: [
          {
            ...rule,
            provenance: {
              observedAt: accessedAt,
              reviewedAt: accessedAt,
              reviewer: "pending-review",
              method: "upstream",
            },
          },
        ],
      });
      if (issues.length) notes.push(`Event ${event.id}: ${range} skipped (${issues.join(", ")}).`);
      else rules.push(rule);
    }
  }
  return { rules, notes };
}
