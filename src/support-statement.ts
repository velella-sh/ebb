/**
 * What a vendor says about which release lines it supports, for lines with no end date
 * (decision 0015).
 */
import { parseVers, versContains } from "./vers/index.js";

interface SupportStatement {
  /** VERS range of the lines the vendor calls supported. Absent when it names none. */
  listed?: string;
  /** Page that was read and the day it was read. */
  source: { url: string; accessedAt: string };
}

const read = (url: string) => ({ url, accessedAt: "2026-12-29" });

// Adobe's lifecycle policy says it does not apply to Magento Open Source, so no line is named.
const magentoOpenSource: SupportStatement = {
  source: read(
    "https://www.adobe.com/content/dam/cc/en/legal/terms/enterprise/pdfs/Adobe-Commerce-Software-Lifecycle-Policy.pdf",
  ),
};

/**
 * @internal Kept in the library, not in the registry documents: released readers reject a registry
 * with a field they do not know.
 */
export const supportStatements: ReadonlyMap<string, SupportStatement> = new Map([
  [
    "pkg:generic/ghc",
    {
      listed: "vers:semver/>=9.6.0|<9.15.0-0",
      source: read("https://gitlab.haskell.org/ghc/ghc/-/wikis/GHC-Status"),
    },
  ],
  [
    "pkg:chocolatey/unity",
    {
      listed: "vers:intdot/>=6000.3|<6000.4",
      source: read("https://unity.com/releases/unity-6/support"),
    },
  ],
  [
    "pkg:generic/unreal-engine",
    { source: read("https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-releases") },
  ],
  ["pkg:generic/r", { source: read("https://developer.r-project.org/") }],
  ["pkg:generic/zig", { source: read("https://ziglang.org/download/") }],
  [
    "pkg:github/julialang/julia",
    {
      listed: "vers:semver/>=1.10.0|<1.11.0-0|>=1.13.0|<1.14.0-0",
      source: read("https://julialang.org/downloads/support/"),
    },
  ],
  [
    "pkg:github/wordpress/wordpress-develop",
    {
      // The last major release. Move it, and the range of the 4.7 rule, with the next one.
      listed: "vers:semver/>=7.2.0|<7.3.0-0",
      source: read("https://wordpress.org/documentation/article/supported-versions/"),
    },
  ],
  ["pkg:composer/magento/product-community-edition", magentoOpenSource],
  ["pkg:github/magento/magento2", magentoOpenSource],
]);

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
