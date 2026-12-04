// Generated file - do not edit directly. Run npm run build:ecosystems.
import registry from "../../../registry/infrastructure.json" with { type: "json" };
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "infrastructure" as const;

// Keep the generated module isolated from the public JSON object. The loader
// attaches compilation metadata to individual rule objects.
const document = structuredClone(registry) as RegistryV2;
export const rules: readonly RegistryV2Rule[] = document.rules;
export const data: RegistryV2 = { ...document, rules: [...rules] };

export default rules;
