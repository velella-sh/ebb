import { registryV2Issues, type RegistryV2 } from "../registry.js";
import { errorPointer, pointerSegment, standaloneValidators, type Issue } from "../validate/issues.js";

interface ProducerIssue extends Issue {
  text: string;
}

function ruleFieldRequirement(field: string): string {
  const [name] = field.split(/[.[]/u);
  switch (name) {
    case "sources":
      return "ELF-EVIDENCE-01";
    case "provenance":
      return "ELF-EVIDENCE-02";
    case "confidence":
    case "confidenceNote":
      return "ELF-EVIDENCE-04";
    case "releaseDate":
    case "lts":
      return "ELF-RULE-06";
    case "replacements":
      return "ELF-RULE-03";
    case "migration":
      return "ELF-RULE-04";
    default:
      return name?.startsWith("x-") ? "ELF-RULE-05" : "ELF-RULE-01";
  }
}

export async function producerIssues(document: unknown, asOf: string): Promise<ProducerIssue[]> {
  const { validate } = await standaloneValidators();
  if (!validate(document)) {
    const { rules } = (document as { rules?: { id?: string }[] } | null) ?? {};
    return (validate.errors ?? []).map((error) => {
      const { instancePath, params } = error;
      const index = instancePath.match(/^\/rules\/(\d+)/u)?.[1];
      const rule = index === undefined ? undefined : rules?.[Number(index)]?.id;
      const pointer = errorPointer(error);
      const field = pointer.split("/")[3] ?? "";
      const id =
        index === undefined
          ? "ELF-DIST-01"
          : field === "deadline" || field === "severity"
            ? "ELF-EVENT-02"
            : ruleFieldRequirement(field);
      const message = error.message ?? error.keyword;
      return {
        id,
        message,
        pointer,
        text: `${id} ${rule ?? "document"} ${instancePath || "/"}: ${message}${params.missingProperty ? ` (${params.missingProperty})` : ""}`,
      };
    });
  }
  const { $schema: _schema, ...registry } = document as RegistryV2 & { $schema?: string };
  const indices = new Map(registry.rules.map(({ id }, index) => [id, index]));
  const issues = registryV2Issues(registry).map((text): ProducerIssue => {
    const [, rule, fieldText] = /^rule "([^"]+)": (.*)$/u.exec(text) ?? [];
    const index = rule === undefined ? undefined : indices.get(rule);
    const message = fieldText ?? text;
    const field = /^(?:unknown field "([^"]+)"|([a-zA-Z][\w.[\]-]*)\b)/u.exec(message);
    const key = field?.[1] ?? field?.[2];
    const requirement = ruleFieldRequirement(key ?? "");
    const id = message.includes("deadline")
      ? "ELF-EVENT-01"
      : requirement === "ELF-RULE-01"
        ? "ELF-RULE-02"
        : requirement;
    const path = `/${
      key
        ?.split(/[.[\]]/u)
        .filter(Boolean)
        .map(pointerSegment)
        .join("/") ?? ""
    }`;
    return { id, message, pointer: index === undefined ? path : `/rules/${index}${path}`, text: `${id} ${text}` };
  });
  for (const [index, { id, event, deadline, sources }] of registry.rules.entries()) {
    for (const [sourceIndex, source] of sources.entries()) {
      if (!URL.canParse(source.url)) {
        const message = `sources[${sourceIndex}].url must be a valid https URL`;
        issues.push({
          id: "ELF-EVIDENCE-01",
          pointer: `/rules/${index}/sources/${sourceIndex}/url`,
          message,
          text: `ELF-EVIDENCE-01 ${id}: ${message}`,
        });
      }
    }
    if (deadline && deadline > asOf && ["end-of-life", "end-of-support", "removed"].includes(event)) {
      const message = `future deadline cannot describe a completed ${event} event`;
      issues.push({
        id: "ELF-EVENT-01",
        pointer: `/rules/${index}/deadline`,
        message,
        text: `ELF-EVENT-01 ${id}: ${message}`,
      });
    }
  }
  return issues;
}

export async function checkProducer(document: unknown, asOf: string): Promise<string[]> {
  const format = (document as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (
    format === "ebb.compat.v1" ||
    format === "ebb.image-variants.v1" ||
    format === "ebb.evidence-resolution.v1" ||
    format === "ebb.support-context.v1" ||
    format === "ebb.lifecycle-consequences.v1" ||
    format === "ebb.python-compatibility.v1" ||
    format === "ebb.javascript-compatibility.v1" ||
    format === "ebb.database-driver-compatibility.v1" ||
    format === "ebb.kubernetes-compatibility.v1" ||
    format === "ebb.gpu-compatibility.v1" ||
    format === "ebb.support-optimizer.v1" ||
    format === "ebb.upgrade-paths.v1" ||
    format === "ebb.decision-diff.v1"
  ) {
    const {
      validateCompatibility,
      validateImageVariants,
      validateEvidenceResolution,
      validateSupportContext,
      validateLifecycleConsequences,
      validatePythonCompatibility,
      validateJavascriptCompatibility,
      validateDatabaseDriverCompatibility,
      validateKubernetesCompatibility,
      validateGpuCompatibility,
      validateSupportOptimizer,
      validateUpgradePaths,
      validateDecisionDiff,
    } = await standaloneValidators();
    const validate =
      format === "ebb.compat.v1"
        ? validateCompatibility
        : format === "ebb.image-variants.v1"
          ? validateImageVariants
          : format === "ebb.evidence-resolution.v1"
            ? validateEvidenceResolution
            : format === "ebb.support-context.v1"
              ? validateSupportContext
              : format === "ebb.lifecycle-consequences.v1"
                ? validateLifecycleConsequences
                : format === "ebb.python-compatibility.v1"
                  ? validatePythonCompatibility
                  : format === "ebb.javascript-compatibility.v1"
                    ? validateJavascriptCompatibility
                    : format === "ebb.database-driver-compatibility.v1"
                      ? validateDatabaseDriverCompatibility
                      : format === "ebb.kubernetes-compatibility.v1"
                        ? validateKubernetesCompatibility
                        : format === "ebb.gpu-compatibility.v1"
                          ? validateGpuCompatibility
                          : format === "ebb.support-optimizer.v1"
                            ? validateSupportOptimizer
                            : format === "ebb.upgrade-paths.v1"
                              ? validateUpgradePaths
                              : validateDecisionDiff;
    if (validate(document)) return [];
    const id =
      format === "ebb.compat.v1"
        ? "ELF-COMPONENT-02"
        : format === "ebb.image-variants.v1"
          ? "ELF-COMPONENT-04"
          : format === "ebb.evidence-resolution.v1"
            ? "ELF-COMPONENT-01"
            : "ELF-COMPONENT-01";
    return (validate.errors ?? []).map(
      (error) => `${id} ${errorPointer(error) || "/"}: ${error.message ?? error.keyword}`,
    );
  }
  return (await producerIssues(document, asOf)).map(({ text }) => text);
}
