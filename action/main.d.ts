import type { CheckAllResult } from "../src/check-all.js";

export function shouldFail(status: string, threshold?: string): boolean;
export function formatAnnotation(status: string, label: string, details: string): string;
export function runAction(
  env?: Record<string, string | undefined>,
  io?: { stdout: { write(str: string): unknown }; stderr: { write(str: string): unknown } },
): number;
export function formatSummary(
  outcome: CheckAllResult,
  findings: Array<{
    label: string;
    status: string;
    date?: string | null;
    replacement?: string | null;
    ruleId?: string;
    sources?: Array<{ url: string }>;
    message?: string;
  }>,
  asOf?: string,
): string;
