<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/velella-sh/ebb/main/.github/assets/mark-night.svg">
    <img src="https://raw.githubusercontent.com/velella-sh/ebb/main/.github/assets/mark-day.svg" width="80" height="80" alt="Ebb">
  </picture>
</p>

<h1 align="center">Ebb</h1>

<p align="center">
  <strong>Nothing ships forever. Everything ebbs.</strong><br>
  The open almanac of software end-of-life.<br>
  Dates, replacements and sources for packages, runtimes and actions. Offline, for tools and AI agents.
</p>

<p align="center">
  <a href="https://github.com/velella-sh/ebb/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/velella-sh/ebb/ci.yml?branch=main&label=CI&logo=github&logoColor=white&labelColor=1F1F28&color=3F6E66&style=flat"></a>
  <a href="https://github.com/velella-sh/ebb/actions/workflows/ci.yml"><img alt="Coverage" src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fvelella-sh%2Febb%2Fbadges%2Fcoverage.json&labelColor=1F1F28&style=flat"></a>
  <a href="https://www.npmjs.com/package/@velella/ebb"><img alt="npm" src="https://img.shields.io/npm/v/@velella/ebb?label=npm&logo=npm&logoColor=white&labelColor=1F1F28&color=3F6E66&style=flat"></a>
  <a href="https://jsr.io/@velella/ebb"><img alt="JSR" src="https://img.shields.io/badge/JSR-@velella%2Febb-3F6E66?logo=jsr&logoColor=white&labelColor=1F1F28&style=flat"></a>
  <!-- <a href="https://github.com/velella-sh/ebb/blob/main/lifecycle.json"><img alt="Ebb lifecycle declaration" src="https://velella.sh/ebb/api/v1/badges/declared/npm/@velella/ebb.svg"></a> -->
  <!-- <a href="https://www.bestpractices.dev/en/projects/18385"><img alt="OpenSSF Best Practices" src="https://www.bestpractices.dev/projects/18385/badge"></a> -->
  <!-- <a href="https://scorecard.dev/viewer/?uri=github.com/velella-sh/ebb"><img alt="OpenSSF Scorecard" src="https://api.securityscorecards.dev/projects/github.com/velella-sh/ebb/badge"></a> -->
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#command-line">CLI</a> ·
  <a href="#library">Library</a> ·
  <a href="#ai-coding-agents">AI agents</a> ·
  <a href="#ci-and-supply-chain">CI &amp; SBOM</a> ·
  <a href="#documentation">Docs</a>
</p>

[![Ebb terminal demo](https://velella.sh/ebb/demo/terminal.svg)](https://velella.sh/ebb/demo/)

## Quick start

No install needed:

```bash
npx @velella/ebb check pkg:npm/request@2.88.2 # exit 1
# Stdout: ✖ pkg:npm/request@2.88.2: deprecated
```

The result tells you what happened, when, what to use instead and where the evidence is:

```text
✖ pkg:npm/request@2.88.2: deprecated
  Rule: npm.package.request.deprecated
  Lifecycle evidence: https://velella.sh/ebb/rules/npm-package-request-deprecated/
  Confidence: tentative
  Event: deprecated (2020-02-11)
  Replacement: Native fetch or a maintained HTTP client
  Sources:
    - https://www.npmjs.com/package/request
```

Use it in code:

```bash
npm install @velella/ebb
```

```ts
import { check, replacementFor } from "@velella/ebb";

const request = check("pkg:npm/request", "2.88.2");
request.status;                              // "deprecated"
replacementFor("pkg:npm/request", "2.88.2"); // "Native fetch or a maintained HTTP client"

const node = check("pkg:github/nodejs/node", "18.20.4");
node.status;           // "end-of-life"
node.matches[0]?.date; // "2025-04-30"
```

Ebb answers with one of these states: `ok`, `scheduled`, `deprecated`, `unsupported`, `end-of-life` or `removed`. See the [result model](docs/result-model.md).

## Features

| | What you get |
| --- | --- |
| 🔎 **Lifecycle checks** | One package, a batch, or a whole SBOM. [Batch checking](docs/check-all.md) |
| 🔁 **Replacements** | What to move to when something is retired |
| 🧭 **Version picking** | Release lines Ebb knows and which one to take. [Pick a version](docs/pick-version.md) |
| 📅 **Deadlines** | Upcoming, recent and forecast events, plus a [calendar feed](docs/upcoming.md#subscribable-calendar) |
| ⏳ **Time travel** | Evaluate any past or future date with [`asOf`](docs/upcoming.md#evaluate-at-a-fixed-date) |
| 🧾 **Evidence** | [Sources](docs/sources-of.md) and [confidence level](docs/confidence.md) for every rule |
| 📦 **SBOM** | [Enrich CycloneDX and SPDX](docs/sbom.md) with lifecycle data and predictions |
| 🛡️ **Scanners** | Pair Trivy or Grype reports with lifecycle findings |
| 🐳 **Container images** | Resolve a Docker Official Images tag to [its base distribution](docs/image-variants.md) |
| 🤖 **AI agents** | [MCP server](docs/mcp.md) and [Agent Skill](docs/skills.md) that check before installing |
| ✍️ **Signed data** | Sigstore-signed updates with rollback and diff. [Data bundles](docs/DATA.md) |
| 🌐 **Runs anywhere** | Node.js, browsers, Edge workers, Deno and Bun. [Runtimes](docs/runtimes.md) |
| 📴 **Offline by default** | Rules ship in the package, so queries need no network. [Offline guide](docs/offline.md) |
| 🪶 **Zero runtime dependencies** | Pure ESM with a CI-enforced [size cap](docs/SIZE.md) |

Coverage spans language packages (npm, Python, Go, Rust, Java, .NET, PHP, Ruby and more), runtimes, Linux distributions, container images, databases, Kubernetes, infrastructure, serverless platforms, GitHub Actions and AI models. See the [coverage report](docs/coverage-report.md).

## Command line

```bash
# Batch check a CycloneDX or SPDX SBOM, or a list of PURLs
npx @velella/ebb check-all bom.json # exit 1

# List release lines and the best known option
npx @velella/ebb versions pkg:github/nodejs/node --as-of 2026-11-15
# Stdout: pkg:github/nodejs/node as of 2026-11-15

# What ends in the next 90 days?
npx @velella/ebb upcoming --within 90d --ecosystem nodejs --as-of 2026-04-01
# Stdout: Upcoming deadlines within 90d (as of 2026-04-01, until 2026-06-30): 2 events

# Will this still be supported on a future date?
npx @velella/ebb as-of 2027-05-01 node 22.11.0 # exit 1
# Stdout: ✖ node@22.11.0: end-of-life

# What should I use instead?
npx @velella/ebb replacement pkg:npm/request 2.88.2
# Stdout: Native fetch or a maintained HTTP client
```

<details>
<summary><strong>All commands</strong></summary>

| Command | Purpose |
| --- | --- |
| `check`, `as-of`, `check-all` | Check now, at a date, or in batch |
| `replacement`, `versions`, `rules` | Find what to use next |
| `upcoming`, `forecast`, `recent`, `timeline` | Follow deadlines |
| `sources`, `stale`, `decision-diff` | Audit evidence and explain verdict changes |
| `sbom enrich`, `bridge` | Work with SBOMs and scanner reports |
| `update`, `diff`, `verify`, `cache`, `data-status`, `release-log` | Manage signed data |
| `validate`, `conformance` | Check lifecycle declarations and Lifecycle Format readers |
| `mcp` | Serve AI agents |

Output formats: `text`, `markdown`, `json`, `ical` and `openmetrics`. Exit codes: `0` success, `1` policy threshold met, `2` bad input. Full reference: [CLI documentation](docs/cli.md).

</details>

## Library

A warm single-package lookup had a median of 9.1 µs in the [Node.js benchmark](docs/benchmarks.md#recorded-ci-measurement).

```ts
import { check } from "@velella/ebb";

check("pkg:npm/left-pad", "1.3.0").status;                      // "deprecated"
check("pkg:github/nodejs/node", "28.0.0").status;               // "ok"
check("pkg:github/nodejs/node", "22.11.0", "2026-04-01").status; // "scheduled"
check("node", "18.20.4").status;                                // "end-of-life"
```

```ts
import { checkAll, rulesFor } from "@velella/ebb";

const pythonEolRules = rulesFor("pkg:github/python/cpython", { event: "end-of-life" });
pythonEolRules.some((rule) => rule.id === "python.runtime.eol-3.10-and-older"); // true

const batch = checkAll([
  { purl: "pkg:npm/request", version: "2.88.2" },
  { purl: "pkg:github/nodejs/node", version: "18.20.4" },
]);
batch.summary.total; // 2
```

The legacy keys `pkg:generic/nodejs` and `pkg:generic/python` still work. Start with the [Quickstart](docs/QUICKSTART.md), or read lifecycle files from [Python](docs/python.md) and [Go](docs/go.md).

## AI coding agents

Agents often suggest packages and runtimes that are already dead. Ebb lets them check first.

[![ebb MCP server](https://glama.ai/mcp/servers/velella-sh/ebb/badges/score.svg)](https://glama.ai/mcp/servers/velella-sh/ebb)

Browse the tools and check the quality score on the [Glama listing](https://glama.ai/mcp/servers/velella-sh/ebb).

```bash
claude mcp add ebb -- npx -y @velella/ebb mcp
```

```bash
npx skills add velella-sh/ebb
```

The [MCP server](docs/mcp.md) has setup snippets for Claude Code, Cursor, Codex, Gemini CLI, VS Code, Windsurf and Zed. Its tools:

| Tool | Answers |
| --- | --- |
| `check_install`, `check_all` | Is it safe to add this? |
| `replacement_for`, `pick_version` | What should I use instead, and which version? |
| `runtime_support` | Is this runtime still supported? |
| `sources_of`, `decision_diff` | Why, and what changed? |
| `predict_eol` | When is it likely to end? |

See the [agent demo](docs/demo/agent.md) and [evaluation report](docs/agent-evals.md).

## CI and supply chain

```yaml
- uses: actions/checkout@v4
- uses: velella-sh/ebb@v0
  with:
    purls: |
      pkg:npm/request@2.88.2
      pkg:generic/node@22.0.0
```

The [GitHub Action](action/README.md) writes a job summary with deadlines, replacements and evidence links. It can also enrich an SBOM:

```bash
npx @velella/ebb sbom enrich bom.json --out bom.enriched.json
```

Ready-made [examples](examples): GitHub Actions, Dockerfile, `package.json`, CycloneDX, scanners, Prometheus, Grafana, Cloudflare and Vercel workers, browser, Deno, Bun and a static API.

Also available without installing anything: the [static JSON API](docs/static-api.md) and [embeddable release-line cards](docs/cards.md).

## Trust

- **Evidence, not opinion.** Every rule cites a vendor announcement, release schedule or registry flag, never a blog post. See [writing a rule](docs/RULES.md).
- **Standard identifiers.** [Package URLs](https://github.com/package-url/purl-spec) and [VERS](docs/vers.md) ranges, passing the official test suites.
- **Verifiable releases.** Data bundles are signed with Sigstore Cosign and verified offline. See [Verify this release](docs/verify.md).
- **Measured in public.** A weekly audit reports how many sampled rules could be checked and how many of those were right. See the [method and results](docs/accuracy.md) and the [comparison with other databases](docs/compare.md).

<!-- precision:start -->
Audit 2026-12-24: [coverage](docs/accuracy.md#coverage) 81.3% (1673/2059) of sampled rules could be checked · [correctness](docs/accuracy.md#correctness) 99.1% (1658/1673) of checked rules were right.
<!-- precision:end -->

<!-- numbers:start -->
Data 2026.12.19 · 3064 rules · 28 registries · 2052 components · 89.0% date agreement · 1.1 MiB packed
<!-- numbers:end -->

## An open format

Ebb is also a specification. The [Lifecycle Format](docs/spec/README.md) has [schemas](docs/spec/schemas.md), a [declaration guide](docs/lifecycle-file.md) and a [conformance suite](docs/conformance.md), so maintainers can [declare their own lifecycle dates](docs/declared.md) and other tools can read them.

## Documentation

- **Guides**: [Quickstart](docs/QUICKSTART.md) · [CLI](docs/cli.md) · [Trust & Verification](docs/verify.md) · [Comparing Sources](docs/compare.md) · [Writing a Rule](docs/RULES.md) · [Importers](docs/IMPORTERS.md)
- **Features**: [Static JSON API](docs/static-api.md) · [Calendar Subscription](docs/upcoming.md#subscribable-calendar) · [Upcoming Deadlines](docs/upcoming.md) · [Time-Travel (`asOf`)](docs/upcoming.md#evaluate-at-a-fixed-date) · [GitHub Action](action/README.md) · [SBOM](docs/sbom.md)
- **Agents**: [MCP Server](docs/mcp.md) · [Agent Skills](docs/skills.md) · [Agent Demo](docs/demo/agent.md) · [Evaluations Report](docs/agent-evals.md)
- **Runtimes**: [Node.js](docs/QUICKSTART.md) · [Browsers](docs/runtimes.md#browser) · [Edge / Workers](docs/runtimes.md#edge-and-workers) · [Deno](docs/runtimes.md#deno-and-jsr) · [Bun](docs/runtimes.md#bun)
- **Reference**: [Result Model](docs/result-model.md) · [Batch Checking](docs/check-all.md) · [Evidence Sources](docs/sources-of.md) · [Confidence Levels](docs/confidence.md) · [API Stability](docs/API-STABILITY.md) · [Data Changelog](DATA-CHANGELOG.md)

## Contributing

Missing a product or spotted a wrong date? Contributions are welcome. Every rule needs an authoritative source: see [CONTRIBUTING.md](CONTRIBUTING.md) and [adding a product](docs/add-a-product.md).

## License

Code is [MIT](LICENSE); the dataset is [CC BY 4.0](LICENSE-DATA). Part of [Velella](https://velella.sh).

<p align="center">
  <strong>Nothing ships forever. Everything ebbs.</strong><br>
  <a href="https://github.com/velella-sh/ebb">⭐ Star Ebb on GitHub</a>
</p>
