// Writes the inputs for `rust-anything app record` to stdout. See rust/README.md.
const day = "2026-12-30";
const env = { EBB_DATA_DIR: "cache", EBB_OFFLINE: "1", EBB_DATA_MAX_AGE_DAYS: "100000", TZ: "UTC" };
const cases = [];
// `app record --fresh rust/fixtures` copies the folder under its repository path.
const inputs = /^(release-log|release-log-tampered|.+\.(json|idx|gz|jsonl))$|^release-log.*\/.+/;
const at = (value) => (inputs.test(value) && !/^(out|absent.*)\./.test(value) ? `rust/fixtures/${value}` : value);
const add = (name, args, extra = {}) => {
  const set = { ...env, ...extra.env };
  if (/^release-log/.test(set.EBB_DATA_DIR)) set.EBB_DATA_DIR = at(set.EBB_DATA_DIR);
  // "release-log" alone is a command, not a fixture.
  cases.push({ name, ...extra, args: args.map((a, i) => (i === 0 ? a : at(a))), env: set });
};
const asOf = ["--as-of", day];
const formats = {
  text: [],
  json: ["--json"],
  markdown: ["--format", "markdown"],
};
/** Every format of one successful call. */
function each(name, args, more = {}, extra = {}) {
  for (const [format, flags] of Object.entries({ ...formats, ...more })) add(`${name}-${format}`, [...args, ...flags], extra);
}

const request = "pkg:npm/request@2.88.2";
const lambda = "pkg:generic/aws-lambda-runtime/nodejs22.x";

// help, version, parse errors
add("bare", []);
add("help", ["help"]);
add("help-flag", ["--help"]);
add("help-short", ["-h"]);
add("version", ["version"]);
add("version-flag", ["--version"]);
add("version-short", ["-v"]);
add("unknown-command", ["chek"]);
add("unknown-command-json", ["chek", "--json"]);
add("unknown-flag", ["check", request, "--nope"]);
add("unknown-flag-json", ["check", request, "--nope", "--format=json"]);
add("missing-flag-value", ["check", request, "--as-of"]);
add("bad-format", ["check", request, "--format", "sarif", ...asOf]);
add("bad-confidence", ["check", request, "--min-confidence", "sure", ...asOf]);

// check
each("check", ["check", request, ...asOf], { openmetrics: ["--format", "openmetrics"], ical: ["--format", "ical"] });
each("check-shorthand-purl", [request, ...asOf]);
each("check-split-version", ["check", "pkg:npm/request", "2.88.2", ...asOf]);
each("check-name", ["check", "node", "16.0.0", ...asOf]);
each("check-ok", ["check", "pkg:npm/express@5.1.0", ...asOf]);
each("check-unknown", ["check", "pkg:npm/demo-unknown@1.0.0", ...asOf]);
each("check-range", ["check", "pkg:npm/request", "vers:npm/>=2.0.0|<3.0.0", ...asOf]);
each("check-cpe", ["check", "cpe:2.3:a:nodejs:node.js:16.0.0:*:*:*:*:*:*:*", ...asOf]);
each("check-cpe-no-version", ["check", "cpe:2.3:a:nodejs:node.js:*:*:*:*:*:*:*:*", ...asOf]);
add("check-color", ["check", request, "--color", ...asOf]);
add("check-no-color", ["check", request, "--color", "--no-color", ...asOf]);
add("check-quiet", ["check", request, "-q", ...asOf]);
add("check-fail-on-none", ["check", request, "--fail-on", "none", ...asOf]);
add("check-fail-on-removed", ["check", request, "--fail-on", "removed", ...asOf]);
add("check-min-confidence", ["check", request, "--min-confidence", "confirmed", ...asOf]);
add("check-lines", ["check", request, "--lines", "lines.idx", ...asOf]);
add("check-lines-json", ["check", request, "--lines", "lines.idx", "--json", ...asOf]);
add("check-lines-markdown", ["check", request, "--lines", "lines.idx", "--format", "markdown", ...asOf]);
add("check-lines-missing", ["check", request, "--lines", "absent.idx", ...asOf]);
add("check-lines-range", ["check", "pkg:npm/request", "vers:npm/>=2.0.0", "--lines", "lines.idx", ...asOf]);
add("check-range-confidence", ["check", "pkg:npm/request", "vers:npm/>=2.0.0", "--min-confidence", "likely", ...asOf]);
add("check-missing-package", ["check"]);
add("check-missing-package-json", ["check", "--json"]);
add("check-missing-version", ["check", "pkg:npm/request"]);
add("check-missing-version-json", ["check", "pkg:npm/request", "--json"]);
add("check-bad-purl", ["check", "pkg:", "1.0.0", ...asOf]);
add("check-bad-purl-json", ["check", "pkg:npm/", "1.0.0", "--json", ...asOf]);
add("check-bad-date", ["check", request, "--as-of", "2026-13-40"]);
// The stale-data warning follows the real clock, so it cannot be recorded; port its unit test instead.

// as-of
each("as-of", ["as-of", day, request]);
add("as-of-past", ["as-of", "2019-01-01", request]);
add("as-of-missing", ["as-of", day]);
add("as-of-no-version", ["as-of", day, "pkg:npm/request"]);
add("as-of-bad-date", ["as-of", "yesterday", request]);

// check-all
const list = `${request}\npkg:npm/express@5.1.0\n# comment\n\npkg:generic/node@16.0.0\n`;
const allFormats = { openmetrics: ["--format", "openmetrics"] };
each("check-all-stdin", ["check-all", "-", ...asOf], allFormats, { stdin: list });
each("check-all-piped", ["check-all", ...asOf], {}, { stdin: list });
each("check-all-sbom", ["check-all", "bom.json", ...asOf], allFormats);
each("check-all-two-files", ["check-all", "bom.json", "trivy.json", ...asOf]);
each("check-all-empty", ["check-all", "-", ...asOf], allFormats, { stdin: "" });
add("check-all-errors", ["check-all", "-", ...asOf], { stdin: "pkg:\nnot a package\npkg:npm/request\n" });
add("check-all-errors-json", ["check-all", "-", "--json", ...asOf], { stdin: "pkg:\nnot a package\npkg:npm/request\n" });
add("check-all-bad-json", ["check-all", "-", ...asOf], { stdin: "{" });
add("check-all-missing-file", ["check-all", "absent.txt", ...asOf]);
add("check-all-lines", ["check-all", "bom.json", "--lines", "lines.idx", ...asOf]);
add("check-all-fail-on", ["check-all", "-", "--fail-on", "end-of-life", ...asOf], { stdin: list });
add("check-all-action", ["check-all", "-", "--json", ...asOf], { stdin: list, env: { EBB_ACTION_CONTEXT: "1" } });

// bridge
each("bridge-trivy", ["bridge", "trivy", "trivy.json", ...asOf]);
each("bridge-grype", ["bridge", "grype", "grype.json", ...asOf]);
add("bridge-stdin", ["bridge", "grype", "-", ...asOf], { stdin: '{"matches":[],"source":{"type":"image","target":{}}}' });
add("bridge-fail-on", ["bridge", "trivy", "trivy.json", "--fail-on", "scheduled", ...asOf]);
add("bridge-no-scanner", ["bridge"]);
add("bridge-bad-scanner", ["bridge", "snyk", "trivy.json"]);
add("bridge-missing-file", ["bridge", "trivy", "absent.json"]);
add("bridge-bad-report", ["bridge", "trivy", "-"], { stdin: "{" });

// replacement, versions, rules, timeline, sources
each("replacement", ["replacement", request, ...asOf]);
each("replacement-none", ["replacement", "pkg:npm/express@5.1.0", ...asOf]);
add("replacement-missing", ["replacement"]);
add("replacement-no-version", ["replacement", "pkg:npm/request"]);
each("versions", ["versions", "node", ...asOf]);
each("versions-lts", ["versions", "node", "--lts-only", ...asOf]);
each("versions-purl", ["versions", "pkg:pypi/django", ...asOf]);
add("versions-missing", ["versions"]);
add("versions-unknown", ["versions", "pkg:npm/demo-unknown", ...asOf]);
each("rules", ["rules", "pkg:npm/request", ...asOf]);
add("rules-event", ["rules", "pkg:npm/request", "--event", "deprecated", ...asOf]);
add("rules-bad-event", ["rules", "pkg:npm/request", "--event", "nope", ...asOf]);
add("rules-none", ["rules", "pkg:npm/demo-unknown", ...asOf]);
add("rules-missing", ["rules"]);
each("timeline", ["timeline", request, ...asOf]);
each("timeline-lambda", ["timeline", lambda, "1.0.0", "--as-of", "2027-06-01"]);
add("timeline-missing", ["timeline"]);
add("timeline-no-version", ["timeline", "pkg:npm/request", ...asOf]);
each("sources", ["sources", "npm.package.request.deprecated", ...asOf]);
add("sources-unknown", ["sources", "nope", ...asOf]);
add("sources-unknown-json", ["sources", "nope", "--json", ...asOf]);
add("sources-missing", ["sources"]);

// deadlines
const node = ["--ecosystem", "nodejs"];
each("upcoming", ["upcoming", ...node, "--within", "180d", ...asOf], {
  openmetrics: ["--format", "openmetrics"],
  ical: ["--format", "ical"],
});
each("upcoming-all", ["upcoming", "--within", "2w", ...asOf]);
each("upcoming-countdown", ["upcoming", ...node, "--within", "1y", "--countdown", ...asOf]);
add("upcoming-purl", ["upcoming", "--purl", "pkg:generic/node", "--within", "2y", ...asOf]);
add("upcoming-fail-within", ["upcoming", ...node, "--within", "1y", "--fail-within", "1y", ...asOf]);
add("upcoming-bad-within", ["upcoming", "--within", "soon", ...asOf]);
each("forecast", ["forecast", ...node, "--months", "6", ...asOf]);
add("forecast-all", ["forecast", "--months", "2", ...asOf]);
add("forecast-unknown-ecosystem", ["forecast", "--ecosystem", "nope", ...asOf]);
add("forecast-bad-months", ["forecast", "--months", "0", ...asOf]);
add("forecast-bad-months-json", ["forecast", "--months", "0", "--json", ...asOf]);
each("recent", ["recent", ...node, "--within", "1y", ...asOf]);
add("recent-purl", ["recent", "pkg:npm/request", "--within", "10y", ...asOf]);
each("stale", ["stale", ...asOf, "--older-than", "60d"]);
add("stale-default", ["stale", ...asOf]);
add("stale-bad", ["stale", "--older-than", "old", ...asOf]);

// data: verify, update, diff, cache, release log
const bundle = "ebb-data-2026.12.04.json.gz";
const signature = "ebb-data-2026.12.04.json.sigstore.json";
// `update --from` reads plain JSON only.
const plain = ["--from", "bundle.json", "--signature", "bundle.json.sigstore.json"];
each("verify-bundle", ["verify", bundle, "--signature", signature]);
each("verify-artifact", ["verify", "release-log/data/release-log.jsonl", "--signature", "release-log.sigstore.json"]);
add("verify-artifact-wrong-signature", ["verify", "bom.json", "--signature", "release-log.sigstore.json"]);
add("verify-missing-arg", ["verify"]);
add("verify-missing-file", ["verify", "absent.json"]);
add("verify-missing-signature", ["verify", "bom.json"]);
add("verify-missing-signature-json", ["verify", "bom.json", "--json"]);
each("update-offline", ["update"]);
add("update-from-gzip", ["update", "--from", bundle, "--signature", signature]);
each("update-from", ["update", ...plain, "--allow-downgrade"]);
each("update-from-check", ["update", "--check", ...plain]);
add("update-from-unsigned", ["update", "--from", "bom.json"]);
add("update-from-unsigned-json", ["update", "--from", "bom.json", "--json"]);
each("update-rollback", ["update", "--rollback"]);
add("diff-default", ["diff"]);
each("diff-active", ["diff", "active", "active"]);
each("diff-files", ["diff", "ebb-data-2026.12.03.json.gz", bundle]);
add("diff-unknown", ["diff", "2000.01.01", "active"]);
add("diff-since", ["diff", "--since", "2000.01.01"]);
const decide = ["decision-diff", "pkg:npm/request", "2.88.2", "--from", "2026-06-01", "--to", day];
each("decision-diff", [...decide, "--from-data", "bundled", "--to-data", "bundled"]);
add("decision-diff-missing", ["decision-diff", "pkg:npm/request"]);
add("decision-diff-bad-snapshot", [...decide, "--from-data", "nope", "--to-data", "bundled"]);
const cache = {
  "cache/data/active.json": '{"version":"2026.01.01"}',
  "cache/data/previous.json": '{"version":"2025.12.01"}',
  "cache/data/releases-etag.txt": "etag",
};
for (const sub of ["path", "info", "clear"]) {
  each(`cache-${sub}-empty`, ["cache", sub]);
  each(`cache-${sub}-full`, ["cache", sub], {}, { files: cache });
}
add("cache-default", ["cache"]);
add("cache-unknown", ["cache", "unknown"]);
add("cache-clear-unsafe", ["cache", "clear"], { env: { EBB_DATA_DIR: "." } });
each("data-status", ["data-status", ...asOf]);
add("data-status-stale", ["data-status", ...asOf, "--max-age", "0"]);
add("data-status-bad-cache", ["data-status", "--json", ...asOf], { files: cache });
each("release-log-empty", ["release-log"]);
for (const name of ["release-log", "release-log-tampered"]) each(name, ["release-log"], {}, { env: { EBB_DATA_DIR: name } });

// standalone parsers
add("sbom-enrich", ["sbom", "enrich", "bom.json"]);
add("sbom-enrich-spdx", ["sbom", "enrich", "bom.json", "--format", "spdx"]);
add("sbom-enrich-predictions", ["sbom", "enrich", "bom.json", "--predictions"]);
add("sbom-enrich-out", ["sbom", "enrich", "bom.json", "--out", "out.json"]);
add("sbom-same-out", ["sbom", "enrich", "bom.json", "--out", "bom.json"]);
add("sbom-bad-format", ["sbom", "enrich", "bom.json", "--format", "xml"]);
add("sbom-usage", ["sbom"]);
add("sbom-help", ["sbom", "--help"]);
add("sbom-missing-file", ["sbom", "enrich", "absent.json"]);
add("validate-help", ["validate", "--help"]);
for (const format of ["text", "json", "github"]) add(`validate-${format}`, ["validate", "declaration.json", "--format", format]);
add("validate-kind", ["validate", "document.json", "--kind", "document"]);
add("validate-invalid", ["validate", "bom.json"]);
add("validate-missing", ["validate", "absent.json"]);
add("validate-bad-format", ["validate", "declaration.json", "--format", "xml"]);
add("validate-json-flag", ["validate", "declaration.json", "--json"]);
add("conformance-help", ["conformance", "--help"]);
add("conformance-bare", ["conformance"]);
add("conformance-producer", ["conformance", "producer", "document.json"]);
add("conformance-producer-invalid", ["conformance", "producer", "bom.json"]);
add("conformance-consumer-no-adapter", ["conformance", "consumer"]);

// mcp
for (const agent of ["claude-code", "claude-desktop", "cursor", "vscode", "nope"]) add(`mcp-config-${agent}`, ["mcp", "--print-config", agent]);
add("mcp-self-test", ["mcp", "--self-test"]);
add("mcp-ping", ["mcp"], { stdin: '{"jsonrpc":"2.0","id":1,"method":"ping"}\n' });
add("mcp-bad-input", ["mcp"], { stdin: "{\n" });

const names = new Set(cases.map((c) => c.name));
if (names.size !== cases.length) throw new Error("duplicate case name");
process.stdout.write(cases.map((c) => JSON.stringify(c)).join("\n") + "\n");
