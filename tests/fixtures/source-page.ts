import { createHash } from "node:crypto";
import type { Capture } from "../../tools/rule-checks/machine/claim.js";
export const at = "2026-12-07";
export function capture(url: string, body: string): Capture {
  return { url, body, sha256: createHash("sha256").update(body).digest("hex"), at };
}
