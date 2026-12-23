export interface Issue {
  id: string;
  pointer: string;
  message: string;
}

export interface SchemaError {
  instancePath: string;
  keyword: string;
  message?: string;
  params: Record<string, unknown>;
}

export interface SchemaValidator {
  (input: unknown): boolean;
  errors?: SchemaError[] | null;
}

const standalone = "../conformance/validator.generated.mjs";

export async function standaloneValidators() {
  return (await import(standalone)) as {
    validate: SchemaValidator;
    validateDeclaration: SchemaValidator;
    validateCompatibility: SchemaValidator;
    validateImageVariants: SchemaValidator;
    validateEvidenceResolution: SchemaValidator;
    validateSupportContext: SchemaValidator;
    validateLifecycleConsequences: SchemaValidator;
    validatePythonCompatibility: SchemaValidator;
    validateJavascriptCompatibility: SchemaValidator;
    validateDatabaseDriverCompatibility: SchemaValidator;
    validateKubernetesCompatibility: SchemaValidator;
    validateGpuCompatibility: SchemaValidator;
    validateSupportOptimizer: SchemaValidator;
    validateUpgradePaths: SchemaValidator;
    validateDecisionDiff: SchemaValidator;
  };
}

export function pointerSegment(value: string) {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}

export function errorPointer({ instancePath, params }: SchemaError): string {
  const key = params.missingProperty ?? params.additionalProperty ?? params.unevaluatedProperty;
  return typeof key === "string" ? `${instancePath}/${pointerSegment(key)}` : instancePath;
}
