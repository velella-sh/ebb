/**
 * Package URLs, VERS ranges and PEP 440 specifiers.
 *
 * @module
 */

export * from "../purl.js";
export * from "../purl-alias-data.js";
export * from "../vers.js";
export { pep440Matches, pep440Scheme } from "../vers/pep440.js";
export { ruleCovers, ruleCoversRange } from "../rule-match.js";
