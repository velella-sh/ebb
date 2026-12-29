/**
 * What a vendor says about which release lines it supports, for lines with no end date
 * (decision 0015).
 */
import { parseVers, versContains } from "./vers/index.js";

/** A vendor's support statement for one component. */
export interface SupportStatement {
  /** Versionless package URL. */
  purl: string;
  /** VERS range of the lines the vendor calls supported. Absent when it names none. */
  listed?: string;
  /** Page that was read and the day it was read. */
  source: { url: string; accessedAt: string };
}

/** @internal */
export const loadedSupportStatements = new Map<string, readonly SupportStatement[]>();

/**
 * @internal The result fields a statement adds to a version that no rule decided. A version outside the
 * named lines is `no-data`: silence is neither an end nor a sign of support.
 */
export function judgeStatement(statement: SupportStatement | undefined, status: string, version: string) {
  if (!statement || (status !== "ok" && status !== "no-data")) return {};
  const supportStatement = { ...statement.source };
  if (statement.listed !== undefined && versContains(parseVers(statement.listed), version)) return { supportStatement };
  return { status: "no-data" as const, reason: "support-not-stated" as const, supportStatement };
}
