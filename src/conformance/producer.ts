import { registryV2Issues, type RegistryV2 } from "../registry.js";

interface DocumentValidator {
  (value: unknown): boolean;
  errors?: { instancePath: string; message?: string; params: { missingProperty?: string } }[];
}

const standalone = "./validator.generated.mjs";

export async function checkProducer(document: unknown, asOf: string): Promise<string[]> {
  const { validate } = (await import(standalone)) as { validate: DocumentValidator };
  if (!validate(document)) {
    const { rules } = (document as { rules?: { id?: string }[] } | null) ?? {};
    return (validate.errors ?? []).map(({ instancePath, message, params }) => {
      const index = instancePath.match(/^\/rules\/(\d+)/u)?.[1];
      const rule = index === undefined ? undefined : rules?.[Number(index)]?.id;
      const field = params.missingProperty ?? instancePath.split("/").at(-1);
      const requirement =
        index === undefined
          ? "ELF-DIST-01"
          : instancePath.includes("/sources/") || field === "sources"
            ? "ELF-EVIDENCE-01"
            : field === "deadline" || field === "severity"
              ? "ELF-EVENT-02"
              : "ELF-RULE-01";
      return `${requirement} ${rule ?? "document"} ${instancePath || "/"}: ${message}${params.missingProperty ? ` (${params.missingProperty})` : ""}`;
    });
  }
  const { $schema: _schema, ...registry } = document as RegistryV2 & { $schema?: string };
  const issues = registryV2Issues(registry).map((issue) => {
    const requirement =
      issue.includes("sources[") || issue.includes("provenance")
        ? "ELF-EVIDENCE-01"
        : issue.includes("deadline")
          ? "ELF-EVENT-01"
          : "ELF-RULE-02";
    return `${requirement} ${issue}`;
  });
  for (const { id, event, deadline, sources } of registry.rules) {
    for (const [index, source] of sources.entries()) {
      if (!URL.canParse(source.url))
        issues.push(`ELF-EVIDENCE-01 ${id}: sources[${index}].url must be a valid https URL`);
    }
    if (
      deadline &&
      deadline > asOf &&
      !["scheduled-end-of-life", "end-of-active-support", "end-of-extended-support"].includes(event)
    ) {
      issues.push(`ELF-EVENT-01 ${id}: future deadline requires a scheduled lifecycle boundary`);
    }
  }
  return issues;
}
