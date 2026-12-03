import { registryV2Issues, type RegistryV2 } from "../registry.js";
import { errorPointer, pointerSegment, standaloneValidators, type Issue } from "../validate/issues.js";

interface ProducerIssue extends Issue {
  text: string;
}

export async function producerIssues(document: unknown, asOf: string): Promise<ProducerIssue[]> {
  const { validate } = await standaloneValidators();
  if (!validate(document)) {
    const { rules } = (document as { rules?: { id?: string }[] } | null) ?? {};
    return (validate.errors ?? []).map((error) => {
      const { instancePath, params } = error;
      const index = instancePath.match(/^\/rules\/(\d+)/u)?.[1];
      const rule = index === undefined ? undefined : rules?.[Number(index)]?.id;
      const field = params.missingProperty ?? instancePath.split("/").at(-1);
      const id =
        index === undefined
          ? "ELF-DIST-01"
          : instancePath.includes("/sources/") || field === "sources"
            ? "ELF-EVIDENCE-01"
            : field === "deadline" || field === "severity"
              ? "ELF-EVENT-02"
              : "ELF-RULE-01";
      const message = error.message ?? error.keyword;
      return {
        id,
        message,
        pointer: errorPointer(error),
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
    const id =
      message.includes("sources[") || message.includes("provenance")
        ? "ELF-EVIDENCE-01"
        : message.includes("deadline")
          ? "ELF-EVENT-01"
          : "ELF-RULE-02";
    const field = /^(?:unknown field "([^"]+)"|([a-zA-Z][\w.[\]-]*)\b)/u.exec(message);
    const key = field?.[1] ?? field?.[2];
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
  return (await producerIssues(document, asOf)).map(({ text }) => text);
}
