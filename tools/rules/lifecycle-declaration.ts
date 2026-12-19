import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import {
  type Declaration,
  DeclarationError,
  declarationIssue,
  declarationReference,
  declarationStructure,
  expandDeclaration,
  https,
  manifestComponent,
} from "../../src/validate/declaration.js";
import type { SchemaValidator } from "../../src/validate/issues.js";
import { declarationSemantics } from "../../src/validate/semantic.js";

export { declarationSchemaId } from "../../src/validate/declaration.js";

export const milestones = {
  endOfActiveSupport: { event: "end-of-active-support", program: "active" },
  endOfSupport: { event: "end-of-support", program: "standard" },
  endOfExtendedSupport: { event: "end-of-extended-support", program: "extended" },
  endOfLife: { event: "end-of-life", program: null },
} as const;

type Milestone = keyof typeof milestones;
export interface DeclarationRequest {
  format: "standalone" | "npm" | "pypi";
  document: unknown;
  root?: unknown;
  files?: Record<string, unknown>;
  evidence?: {
    url: string;
    ecosystem: string;
    observedAt: string;
    reviewedAt: string;
    reviewer: string;
    published: string;
  };
  vendorRules?: Pick<RegistryV2Rule, "purl" | "vers" | "event" | "deadline">[];
}

/** Project one declared milestone. Review callers supply the actual review day and stamp provenance. */
export function declarationRule(
  component: string,
  versions: string,
  key: Milestone,
  value: string | { date: string; planned: true },
  evidence: Pick<NonNullable<DeclarationRequest["evidence"]>, "url" | "ecosystem" | "observedAt" | "reviewedAt">,
): Omit<RegistryV2Rule, "provenance"> | undefined {
  const planned = typeof value !== "string";
  const deadline = typeof value === "string" ? value : value.date;
  const declaredEvent = milestones[key].event;
  const future = deadline > evidence.reviewedAt;
  if (declaredEvent === "end-of-support" && future) return undefined;
  const event = declaredEvent === "end-of-life" && future ? "scheduled-end-of-life" : declaredEvent;
  const id = createHash("sha256")
    .update(JSON.stringify([component, versions, key]))
    .digest("hex")
    .slice(0, 20);
  return {
    id: `declaration.${id}`,
    ecosystem: evidence.ecosystem,
    purl: component,
    vers: versions,
    event,
    deadline,
    title: `${component} ${event}`,
    summary: `Maintainer declaration gives ${deadline} as ${event} for ${versions}.`,
    severity: "low",
    confidence: planned ? "likely" : "confirmed",
    ...(planned && { confidenceNote: "The maintainer marked this date as planned." }),
    sources: [{ title: "Maintainer lifecycle declaration", url: evidence.url, accessedAt: evidence.observedAt }],
  };
}

function reject(requirement: string): never {
  throw new DeclarationError(declarationIssue(requirement, "", ""));
}

function readStandalone(input: unknown, validate: SchemaValidator): Declaration {
  const shape = declarationStructure(input, validate);
  const issue =
    shape.find(({ id }) => id.endsWith("-03")) ??
    shape.find(({ id }) => id.endsWith("-06")) ??
    shape.find(({ id }) => id.endsWith("-02")) ??
    shape[0] ??
    declarationSemantics(input as Declaration)[0];
  if (issue) throw new DeclarationError(issue);
  return input as Declaration;
}

function readManifest(input: DeclarationRequest, validate: SchemaValidator): Declaration | undefined {
  const manifest = input.document as {
    name?: unknown;
    lifecycle?: unknown;
    project?: { name?: unknown };
    tool?: { lifecycle?: unknown };
  } | null;
  const npm = input.format === "npm";
  const value = npm ? manifest?.lifecycle : manifest?.tool?.lifecycle;
  if (value === undefined) return undefined;
  const component = manifestComponent(npm ? "npm" : "pypi", npm ? manifest?.name : manifest?.project?.name);
  if (npm && typeof value === "string") {
    const path = declarationReference(value);
    if (!input.files || !Object.hasOwn(input.files, path)) reject("05");
    const doc = readStandalone(input.files[path], validate);
    if (doc.component !== component) reject("04");
    return doc;
  }
  return readStandalone(expandDeclaration(component, value, npm ? "/lifecycle" : "/tool/lifecycle"), validate);
}

export function declarationAnswer(input: DeclarationRequest, validate: SchemaValidator): unknown {
  try {
    const root = input.root === undefined ? undefined : readStandalone(input.root, validate);
    const manifest =
      input.format === "standalone" ? readStandalone(input.document, validate) : readManifest(input, validate);
    if (root && manifest && !isDeepStrictEqual(root, manifest)) reject("05");
    const doc = root ?? manifest;
    if (!doc) return { status: "absent" };
    if (doc.cle) return { status: "valid", rules: [], cle: doc.cle };
    const evidence = input.evidence;
    if (!evidence) return { status: "valid" };
    const url = https(evidence.url);
    if (
      !url ||
      !url.pathname.split("/").some((part) => /^(?:[a-f\d]{40}|[a-f\d]{64})$/iu.test(part)) ||
      !isIsoDate(evidence.observedAt) ||
      !isIsoDate(evidence.reviewedAt) ||
      evidence.observedAt > evidence.reviewedAt ||
      !evidence.reviewer.trim()
    ) {
      reject("07");
    }
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u.test(evidence.published) ||
      !Number.isFinite(Date.parse(evidence.published)) ||
      new Date(evidence.published).toISOString().replace(".000Z", "Z") !== evidence.published
    ) {
      reject("08");
    }
    const rules: RegistryV2Rule[] = [];
    const events: Record<string, unknown>[] = [];
    const programs = new Set<string>();
    const cleEvent = (type: string, day: string, fields: Record<string, unknown>) => {
      events.push({
        id: events.length + 1,
        type,
        effective: `${day}T00:00:00Z`,
        published: evidence.published,
        ...fields,
      });
    };
    for (const { versions, released, ...line } of doc.lines ?? []) {
      if (released && released.date > evidence.observedAt) reject("03");
      if (released) cleEvent("released", released.date, { version: released.version });
      for (const key of Object.keys(milestones) as Milestone[]) {
        const value = line[key];
        if (value === undefined) continue;
        const deadline = typeof value === "string" ? value : value.date;
        const { program } = milestones[key];
        if (program) programs.add(program);
        cleEvent(program ? "endOfSupport" : "endOfLife", deadline, {
          versions: [{ range: versions }],
          ...(program && { supportId: program }),
        });
        const rule = declarationRule(doc.component, versions, key, value, evidence);
        if (!rule) continue;
        if (
          input.vendorRules?.some(
            (vendor) =>
              vendor.purl === doc.component &&
              vendor.vers === versions &&
              (vendor.event === rule.event || (key === "endOfLife" && vendor.event === "end-of-life")) &&
              vendor.deadline !== deadline,
          )
        )
          reject("07");
        rules.push({
          ...rule,
          provenance: {
            observedAt: evidence.observedAt,
            reviewedAt: evidence.reviewedAt,
            reviewer: evidence.reviewer,
            method: "upstream",
          },
        });
      }
    }
    return {
      status: "valid",
      rules,
      cle: {
        $schema: "https://tc54.org/schemas/cle/cle-1.0.0.schema.json",
        identifier: doc.component,
        updatedAt: evidence.published,
        events: events.reverse(),
        ...(programs.size && {
          definitions: {
            support: [...programs].map((id) => ({
              id,
              description: `${id} support`,
              ...(doc.policy && { url: doc.policy }),
            })),
          },
        }),
      },
    };
  } catch (error) {
    if (error instanceof DeclarationError) return { status: "invalid", error: error.message };
    throw error;
  }
}
