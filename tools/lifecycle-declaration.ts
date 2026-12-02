import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ValidateFunction } from "ajv";
import { normalizePurl, purlIdentity } from "../src/purl.js";
import { isIsoDate, type RegistryV2Rule } from "../src/registry.js";
import { parseVers, validateVersVersions, versContains } from "../src/vers.js";

export const declarationSchemaId = "https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json";

const milestones = {
  endOfActiveSupport: { event: "end-of-active-support", program: "active" },
  endOfSupport: { event: "end-of-support", program: "standard" },
  endOfExtendedSupport: { event: "end-of-extended-support", program: "extended" },
  endOfLife: { event: "end-of-life", program: null },
} as const;

type Milestone = keyof typeof milestones;
type Day = string | { date: string; planned: true };
type Line = {
  versions: string;
  released?: { version: string; date: string };
} & Partial<Record<Milestone, Day>>;
type Declaration = { component: string; policy?: string; cle?: string; lines?: Line[] };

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

class DeclarationError extends Error {
  constructor(requirement: string) {
    super(`ELF-DECLARATION-${requirement}`);
  }
}

function https(value: string) {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return url?.protocol === "https:" && !url.username && !url.password ? url : undefined;
}

function readStandalone(input: unknown, validate: ValidateFunction): Declaration {
  if (!validate(input)) {
    const field = input && typeof input === "object" ? input : {};
    const errs = validate.errors ?? [];
    if (
      errs.some(({ instancePath }) => instancePath.includes("/planned")) ||
      errs.some(({ instancePath, keyword }) => instancePath.includes("/endOf") && keyword === "oneOf")
    )
      throw new DeclarationError("03");
    if (
      Object.hasOwn(field, "cle") &&
      (Object.hasOwn(field, "lines") || errs.some(({ instancePath }) => instancePath === "/cle"))
    ) {
      throw new DeclarationError("06");
    }
    throw new DeclarationError(errs.some(({ instancePath }) => instancePath.startsWith("/lines")) ? "02" : "01");
  }
  const doc = input as Declaration;
  try {
    if (normalizePurl(doc.component) !== doc.component || purlIdentity(doc.component) !== doc.component) {
      throw new Error("noncanonical component");
    }
  } catch {
    throw new DeclarationError("01");
  }
  if (doc.policy && !https(doc.policy)) throw new DeclarationError("01");
  if (doc.cle && !https(doc.cle)) throw new DeclarationError("06");

  for (const line of doc.lines ?? []) {
    try {
      const range = parseVers(line.versions);
      validateVersVersions(range);
      if (line.released && (!isIsoDate(line.released.date) || !versContains(range, line.released.version))) {
        throw new Error("invalid release");
      }
    } catch {
      throw new DeclarationError("02");
    }
    for (const key of Object.keys(milestones) as Milestone[]) {
      const value = line[key];
      if (value !== undefined && !isIsoDate(typeof value === "string" ? value : value.date)) {
        throw new DeclarationError("02");
      }
    }
  }
  return doc;
}

function readManifest(input: DeclarationRequest, validate: ValidateFunction): Declaration | undefined {
  const manifest = input.document as {
    name?: unknown;
    lifecycle?: unknown;
    project?: { name?: unknown };
    tool?: { lifecycle?: unknown };
  } | null;
  const npm = input.format === "npm";
  const value = npm ? manifest?.lifecycle : manifest?.tool?.lifecycle;
  if (value === undefined) return undefined;
  const name = npm ? manifest?.name : manifest?.project?.name;
  if (
    typeof name !== "string" ||
    !(npm ? /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/u.test(name) : /^[A-Za-z\d](?:[A-Za-z\d._-]*[A-Za-z\d])?$/u.test(name))
  ) {
    throw new DeclarationError("04");
  }
  const purl = normalizePurl(`pkg:${input.format}/${npm ? name.replace(/^@/u, "%40") : name}`);
  if (npm && typeof value === "string") {
    const path = value.replace(/^\.\//u, "");
    if (
      !path.endsWith(".json") ||
      /[\\:%?#\p{Cc}]/u.test(path) ||
      path.split("/").some((part) => !part || part === "." || part === "..")
    ) {
      throw new DeclarationError("04");
    }
    if (!input.files || !Object.hasOwn(input.files, path)) throw new DeclarationError("05");
    const doc = readStandalone(input.files[path], validate);
    if (doc.component !== purl) throw new DeclarationError("04");
    return doc;
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || "$schema" in value || "component" in value) {
    throw new DeclarationError("04");
  }
  return readStandalone({ $schema: declarationSchemaId, component: purl, ...value }, validate);
}

export function declarationAnswer(input: DeclarationRequest, validate: ValidateFunction): unknown {
  try {
    const root = input.root === undefined ? undefined : readStandalone(input.root, validate);
    const manifest =
      input.format === "standalone" ? readStandalone(input.document, validate) : readManifest(input, validate);
    if (root && manifest && !isDeepStrictEqual(root, manifest)) throw new DeclarationError("05");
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
      throw new DeclarationError("07");
    }
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u.test(evidence.published) ||
      !Number.isFinite(Date.parse(evidence.published)) ||
      new Date(evidence.published).toISOString().replace(".000Z", "Z") !== evidence.published
    ) {
      throw new DeclarationError("08");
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
      if (released && released.date > evidence.observedAt) throw new DeclarationError("03");
      if (released) cleEvent("released", released.date, { version: released.version });
      for (const key of Object.keys(milestones) as Milestone[]) {
        const value = line[key];
        if (value === undefined) continue;
        const planned = typeof value !== "string";
        const deadline = typeof value === "string" ? value : value.date;
        const { program, event: declaredEvent } = milestones[key];
        if (program) programs.add(program);
        cleEvent(program ? "endOfSupport" : "endOfLife", deadline, {
          versions: [{ range: versions }],
          ...(program && { supportId: program }),
        });
        const future = deadline > evidence.reviewedAt;
        if (declaredEvent === "end-of-support" && future) continue;
        const event = declaredEvent === "end-of-life" && future ? "scheduled-end-of-life" : declaredEvent;
        if (
          input.vendorRules?.some(
            (vendor) =>
              vendor.purl === doc.component &&
              vendor.vers === versions &&
              (vendor.event === event || (declaredEvent === "end-of-life" && vendor.event === declaredEvent)) &&
              vendor.deadline !== deadline,
          )
        )
          throw new DeclarationError("07");
        const id = createHash("sha256")
          .update(JSON.stringify([doc.component, versions, key]))
          .digest("hex")
          .slice(0, 20);
        rules.push({
          id: `declaration.${id}`,
          ecosystem: evidence.ecosystem,
          purl: doc.component,
          vers: versions,
          event,
          deadline,
          title: `${doc.component} ${event}`,
          summary: `Maintainer declaration gives ${deadline} as ${event} for ${versions}.`,
          severity: "low",
          confidence: planned ? "likely" : "confirmed",
          ...(planned && { confidenceNote: "The maintainer marked this date as planned." }),
          sources: [{ title: "Maintainer lifecycle declaration", url: evidence.url, accessedAt: evidence.observedAt }],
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
