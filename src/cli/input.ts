import type { CheckAllItem } from "../check-all.js";
import { formatPurl, parsePurl } from "../purl.js";

export function extractPurlAndVersion(
  purlInput: string,
  explicitVersion?: string,
): { purl: string; version?: string | undefined } {
  const trimmed = purlInput.trim();
  if (explicitVersion && explicitVersion.trim()) {
    if (trimmed.toLowerCase().startsWith("pkg:")) {
      try {
        const parsed = parsePurl(trimmed);
        delete parsed.version;
        return { purl: formatPurl(parsed), version: explicitVersion.trim() };
      } catch {
        // Fall back to stripping after '@'
        const atIdx = trimmed.lastIndexOf("@");
        const clean = atIdx !== -1 ? trimmed.slice(0, atIdx) : trimmed;
        return { purl: clean, version: explicitVersion.trim() };
      }
    }
    return { purl: trimmed, version: explicitVersion.trim() };
  }

  if (trimmed.toLowerCase().startsWith("pkg:")) {
    try {
      const parsed = parsePurl(trimmed);
      if (parsed.version) {
        const ver = parsed.version;
        delete parsed.version;
        return { purl: formatPurl(parsed), version: ver };
      }
    } catch {
      const atIdx = trimmed.lastIndexOf("@");
      if (atIdx !== -1) {
        return { purl: trimmed.slice(0, atIdx), version: trimmed.slice(atIdx + 1) || undefined };
      }
    }
  }

  return { purl: trimmed, version: undefined };
}

export function parseCheckAllInput(content: string): CheckAllItem[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map((item) => {
          if (typeof item === "string") {
            const { purl, version } = extractPurlAndVersion(item);
            return { purl, version: version ?? "" };
          }
          if (typeof item === "object" && item !== null) {
            const obj = item as Record<string, unknown>;
            const purlStr = typeof obj.purl === "string" ? obj.purl : "";
            const verStr = typeof obj.version === "string" ? obj.version : undefined;
            const { purl, version } = extractPurlAndVersion(purlStr, verStr);
            return { purl, version: version ?? "" };
          }
          return { purl: String(item), version: "" };
        });
      }
      if (typeof parsed === "object" && parsed !== null) {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.components)) {
          return obj.components
            .filter(
              (c): c is Record<string, unknown> => typeof c === "object" && c !== null && typeof c.purl === "string",
            )
            .map((c) => {
              const purlStr = c.purl as string;
              const verStr = typeof c.version === "string" ? c.version : undefined;
              const { purl, version } = extractPurlAndVersion(purlStr, verStr);
              return { purl, version: version ?? "" };
            });
        }
        if (Array.isArray(obj.artifacts)) {
          return obj.artifacts
            .filter(
              (a): a is Record<string, unknown> => typeof a === "object" && a !== null && typeof a.purl === "string",
            )
            .map((a) => {
              const purlStr = a.purl as string;
              const verStr = typeof a.version === "string" ? a.version : undefined;
              const { purl, version } = extractPurlAndVersion(purlStr, verStr);
              return { purl, version: version ?? "" };
            });
        }
        if (Array.isArray(obj.packages)) {
          const items: CheckAllItem[] = [];
          for (const pkg of obj.packages) {
            if (typeof pkg !== "object" || pkg === null) continue;
            const pkgObj = pkg as Record<string, unknown>;
            const verStr =
              typeof pkgObj.versionInfo === "string"
                ? pkgObj.versionInfo
                : typeof pkgObj.version === "string"
                  ? pkgObj.version
                  : undefined;
            let purlStr: string | undefined = typeof pkgObj.purl === "string" ? pkgObj.purl : undefined;
            const externalRefs = (
              Array.isArray(pkgObj.externalRefs)
                ? pkgObj.externalRefs
                : Array.isArray(pkgObj.externalRef)
                  ? pkgObj.externalRef
                  : []
            ) as Array<Record<string, unknown>>;
            for (const ref of externalRefs) {
              if (typeof ref !== "object" || ref === null) continue;
              const refType = String(ref.referenceType || ref.externalRefType || "");
              const locator =
                typeof ref.referenceLocator === "string"
                  ? ref.referenceLocator
                  : typeof ref.locator === "string"
                    ? ref.locator
                    : "";
              if (refType.toLowerCase() === "purl" || locator.startsWith("pkg:")) {
                purlStr = locator;
                break;
              }
            }
            if (purlStr) {
              const { purl, version } = extractPurlAndVersion(purlStr, verStr);
              items.push({ purl, version: version ?? "" });
            }
          }
          if (items.length > 0) return items;
        }
        if (Array.isArray(obj["@graph"])) {
          const items: CheckAllItem[] = [];
          for (const elem of obj["@graph"]) {
            if (typeof elem !== "object" || elem === null) continue;
            const elemObj = elem as Record<string, unknown>;
            const elemType = String(elemObj["@type"] || elemObj.type || "");
            if (!elemType.includes("Package")) continue;
            const verStr =
              typeof elemObj.packageVersion === "string"
                ? elemObj.packageVersion
                : typeof elemObj.version === "string"
                  ? elemObj.version
                  : undefined;
            let purlStr: string | undefined;
            const externalRefs = (
              Array.isArray(elemObj.externalRef)
                ? elemObj.externalRef
                : Array.isArray(elemObj.externalRefs)
                  ? elemObj.externalRefs
                  : []
            ) as Array<Record<string, unknown>>;
            for (const ref of externalRefs) {
              if (typeof ref !== "object" || ref === null) continue;
              const locator =
                typeof ref.locator === "string"
                  ? ref.locator
                  : typeof ref.referenceLocator === "string"
                    ? ref.referenceLocator
                    : "";
              if (locator.startsWith("pkg:")) {
                purlStr = locator;
                break;
              }
            }
            if (purlStr) {
              const { purl, version } = extractPurlAndVersion(purlStr, verStr);
              items.push({ purl, version: version ?? "" });
            }
          }
          if (items.length > 0) return items;
        }
      }
    } catch {
      // Fall through to newline parsing
    }
  }

  const lines = trimmed.split("\n");
  const items: CheckAllItem[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const { purl, version } = extractPurlAndVersion(line);
    items.push({ purl, version: version ?? "" });
  }
  return items;
}
