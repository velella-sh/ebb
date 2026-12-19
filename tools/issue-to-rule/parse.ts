import { purlIdentity } from "../../src/purl.js";
import { isIsoDate, lifecycleEvents } from "../../src/registry.js";
import { parseVers, validateVersVersions, versContains } from "../../src/vers.js";
import { evidenceUrl } from "../contrib/new-rule-source.js";
import { captureDay, validCaptureTimestamp } from "../sources/archive-reference.js";

export class FormError extends Error {}
export function field(body: string) {
  const fields = new Map<string, string>();
  for (const part of ("\n" + body.replaceAll("\r\n", "\n")).split("\n### ").slice(1)) {
    const [name, ...lines] = part.split("\n");
    if (!name || fields.has(name)) throw new FormError("Use each form heading exactly once.");
    const value = lines.join("\n").trim();
    fields.set(name, value === "_No response_" ? "" : value);
  }
  return (name: string, pattern: RegExp, optional = false) => {
    const value = fields.get(name) ?? "";
    if (!value && optional) return "";
    if (value.length > 512 || /[\u0000-\u001f]/.test(value) || !pattern.test(value))
      throw new FormError("Check the format of " + name + ".");
    return value;
  };
}

export function parse(body: string, correction = false) {
  const get = field(body);
  const id = get("Rule ID", /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/, correction);
  const purl = get("Package URL (purl)", /^pkg:\S+$/);
  try {
    if (purlIdentity(purl) !== purl) throw Error();
  } catch {
    throw new FormError("Use a canonical unversioned Package URL.");
  }
  const ecosystem = get("Registry ecosystem", /^[a-z][a-z0-9-]*$/);
  const vers = get("Affected range (VERS)", /^vers:\S+$/);
  const match = get("Matching version", /^[\w.+~-]+$/),
    miss = get("Outside version", /^[\w.+~-]+$/);
  try {
    validateVersVersions(parseVers(vers));
    if (!versContains(vers, match) || versContains(vers, miss)) throw Error();
  } catch {
    throw new FormError("Check VERS and supply one version inside and one outside the range.");
  }
  const event = lifecycleEvents.find((e) => e === get("Event", /^[a-z-]+$/));
  if (!event) throw new FormError("Select a lifecycle Event.");
  const deadline = get("Deadline", /^\d{4}-\d\d-\d\d$/, true);
  if (deadline && !isIsoDate(deadline)) throw new FormError("Use a real calendar date for Deadline.");
  const url = get("Authoritative Evidence URL", /^https:\/\/[^\s#<>\\]+$/);
  try {
    if (evidenceUrl(url).href !== url) throw Error();
  } catch {
    throw new FormError("Use a canonical public HTTPS Authoritative Evidence URL.");
  }
  const reason = correction ? "" : get("Single source reason", /^(sole-publisher|second-source-unavailable)$/);
  const successor = correction ? "" : get("Successor", /^(vendor-names-none|vers:\S+)$/);
  if (successor && successor !== "vendor-names-none") {
    try {
      validateVersVersions(parseVers(successor));
    } catch {
      throw new FormError("Provide a valid Successor VERS.");
    }
  }
  const stamp = get("Wayback timestamp", /^\d{14}$/);
  if (!validCaptureTimestamp(stamp)) throw new FormError("Supply the exact Wayback timestamp for this page.");
  return {
    correction,
    reason,
    successor,
    id,
    purl,
    ecosystem,
    vers,
    event,
    deadline,
    match,
    miss,
    url,
    archiveUrl: "https://web.archive.org/web/" + stamp + "id_/" + url,
    archivedAt: captureDay(stamp),
  };
}
export type Form = ReturnType<typeof parse>;
