---
title: "Lifecycle rules"
description: "Every lifecycle claim in Ebb is a rule in registry/."
layout: doc
permalink: /rules/
---

Start with [Add a product in five minutes](/add-a-product/) and use `npm run new-rule` to draft a rule and its cases.

Every lifecycle claim in Ebb is a rule in `registry/`. A rule says which component is affected, in which versions, what happened to it, who says so, and when that was last checked. This page is the reference for writing one.

> [!IMPORTANT]
> Rules in Ebb are reviewed data, not heuristic code. Every rule requires an authoritative source, canonical Package URL (PURL), valid VERS range, and recorded provenance.

The format is `ebb.registry.v2`. Its JSON Schema is [`schemas/registry.v2.schema.json`](https://github.com/velella-sh/ebb/blob/main/schemas/registry.v2.schema.json), and the reasoning is in [Decision 0004](https://github.com/velella-sh/ebb/blob/main/records/decisions/0004-registry-v2.md).

A rule names a component by its [Package URL](https://github.com/package-url/purl-spec) and its versions by a [VERS](https://github.com/package-url/vers-spec) range. It never says how to find the component in a project: that is the job of whoever reads the data, such as a scanner. So a rule is useful to any tool that knows a purl and a version. Choose the PURL type and namespace using the [identifier guide](https://velella.sh/ebb/identifiers/).

## Draft a rule and verify its evidence

This walkthrough follows one real rule, `npm.package.request.deprecated` ([below](#a-complete-rule)), from the notice that justifies it to the pull request that adds it. The reference sections explain each field; this is the order to work in.

### 1. Find the claim and its source

Open the authoritative notice. For `request` it is the deprecation notice on the package's [npm page](https://www.npmjs.com/package/request). Write down:

- the URL, and the day you read it;
- the affected versions;
- the event, in the source's words;
- what the source says, and separately what a maintainer recommends instead;
- any date the source gives.

If the notice is vague about versions, the event, or a date, do not guess: say so in the issue. A rule without an authoritative source is not a rule; see [Evidence policy](#evidence-policy).

### 2. Write the rule

Run `npm run new-rule` and supply the evidence you collected. To work by hand, use a nearby rule in the [owning registry](#registry-ownership) or [the complete rule below](#a-complete-rule). Give the rule a new `id` and set every field from the source. The left column is what to avoid leaving behind; the right column is what the submitted `npm.package.request.deprecated` rule uses:

| Copied or placeholder value | The `request` rule |
|---|---|
| `purl: "pkg:generic/<rule-id>"` | `"pkg:npm/request"` |
| `vers: "vers:semver/*"` | `"vers:npm/*"`, every version the notice covers |
| `event: "deprecated"` | unchanged, because the notice says deprecated |
| `title`, `summary`: "Replace this placeholder…" | the claim in one line and two sentences, with no advice |
| `severity: "info"` | `"high"`, because the whole package is abandoned |
| `replacement: "Replace with the replacement…"` | `"Native fetch or a maintained HTTP client"` |
| `sources`: an `example.com` link | the npm page, with the title the page uses |
| `provenance`: `reviewer: "unreviewed"`, today's dates | `observedAt` the day you read the source, plus the gate version and day from a passing replay |
| no `deadline` | `"2020-02-11"`, when the source gives one |
| no `migration` | constraints, ordered steps, and a verification command |
| `usage`: `module: "<rule-id>"` | `module: "request"` |

[A rule](#a-rule) describes every field. Keep `summary` factual and put advice in `replacement`; a `scheduled-end-of-life` rule needs the announced date as its `deadline` and `severity: "low"`.

When you change or remove an existing deadline, increment its `calendarSequence` (the default is zero). Calendar
clients use this revision with the rule ID to update the existing event, even when a deadline moves earlier.

### 3. Add cases

A case says what the rule must judge: this purl, at this version, is matched by exactly these rules. Add at least one version the rule covers and one it does not to `cases/<ecosystem>.json`, so the range is checked from both sides:

```json
[
  { "purl": "pkg:generic/nodejs", "version": "20.18.0", "rules": ["nodejs.runtime.eol-20"] },
  { "purl": "pkg:generic/nodejs", "version": "24.1.0", "rules": [] }
]
```

`rules` lists every version rule that must match, and no other may. Package cases exclude symbol rules. An explicit [browser extension symbol PURL](/identifiers/#browser-extensions) identifies the observed API, so its cases use the manifest version.

Other symbol rules are judged by cases under `symbols` in the same file. Each names the `module.symbol` a source file uses:

```json
{ "purl": "pkg:github/nodejs/node", "version": "21.0.0", "symbol": "fs.Stats", "rules": [] }
```

### 4. Run the checks

:::terminal
$ npm ci
$ npm run lint\:rules   # every registry: schema, dates, source URLs, duplicate ids; and every case
$ npm run check        # formatting and the whole test suite
:::

In a pull request, the [`Registry gates` check](https://github.com/velella-sh/ebb/blob/main/.github/workflows/new-rule-check.yml) lints only the changed registry files and checks only the cases the changed rules can affect, and the job summary names each changed rule.

### 5. Open the pull request

:::terminal
$ git add registry/shards/npm cases/npm.json
$ git commit -m "feat(rules): add npm.package.request.deprecated"
:::

Put the evidence link in the description. The versioned gates record verification and CI checks the result before acceptance.

## A complete rule

<!-- example: output registry.v2.schema.json -->
```json
{
  "schemaVersion": "ebb.registry.v2",
  "ecosystem": "npm",
  "freshness": { "maxReviewAgeDays": 365 },
  "rules": [
    {
      "id": "npm.package.request.deprecated",
      "ecosystem": "npm",
      "purl": "pkg:npm/request",
      "vers": "vers:npm/*",
      "event": "deprecated",
      "title": "request is deprecated",
      "summary": "The package is fully deprecated and no new changes are expected.",
      "severity": "high",
      "replacement": "Native fetch or a maintained HTTP client",
      "replacements": [
        {
          "purl": "pkg:npm/undici",
          "name": "undici",
          "kind": "alternative",
          "note": "Modern HTTP/1.1 client for Node.js"
        },
        {
          "purl": "pkg:npm/axios",
          "name": "axios",
          "kind": "alternative",
          "note": "Promise-based HTTP client"
        },
        {
          "purl": "pkg:npm/got",
          "name": "got",
          "kind": "alternative",
          "note": "Human-friendly HTTP request library for Node.js"
        }
      ],
      "deadline": "2020-02-11",
      "sources": [
        {
          "title": "request package deprecation notice",
          "url": "https://www.npmjs.com/package/request",
          "accessedAt": "2026-10-13"
        }
      ],
      "provenance": {
        "observedAt": "2026-10-13",
        "reviewedAt": "2026-10-14",
        "reviewer": "arminazimi",
        "reviewers": ["arminazimi"],
        "method": "manual"
      },
      "migration": {
        "constraints": ["Preserve request method, headers, authentication, redirects, and error semantics at each call site."],
        "steps": [
          { "id": "replace-request-calls", "title": "Rewrite request usages", "instructions": "Translate each reported import and call to native fetch or a maintained client.", "targets": "usages" }
        ],
        "verification": [
          { "command": "npm run test --if-present", "purpose": "Run the repository tests when defined." }
        ]
      },
      "usage": [
        { "kind": "import", "language": "javascript", "module": "request" }
      ]
    }
  ]
}
```

A second, smaller example lives in [`examples/registry.v2.example.json`](https://github.com/velella-sh/ebb/blob/main/examples/registry.v2.example.json). The bundled files in `registry/` are the best reference for each ecosystem.

## Registry ownership

Choose the ecosystem whose component the notice affects. A package follows its package registry. A runtime or API follows its platform. A hosted support window belongs to the hosted product even when the vendor names an upstream runtime. Keep the same ID, ecosystem and relative position for corrections. Use the existing PURL and cases to distinguish related products.

| Owner | Source groups under `registry/shards/<owner>/` |
|---|---|
| ai-models | Published model identifiers scoped to the API and, for Bedrock, the AWS Region |
| dotnet | .NET runtime, NuGet packages, platform APIs and Entity Framework 6 |
| npm | npm packages, including symbols in those packages. Node.js runtime notices stay in nodejs. |
| php | PHP runtime and Packagist packages |
| kubernetes | Kubernetes APIs, Helm use of those APIs, releases, feature gates and managed cluster windows |
| database | Engine schedules and provider-specific database support, including managed Redis |
| serverless | Lambda, Cloud Functions, App Engine, App Service and Azure Functions runtime windows |
| infrastructure | Helm CLI, Odoo, Linux kernel and MinIO. Individual charts belong to helm-charts and distribution releases to distro. |

Other ecosystems use `registry/<ecosystem>.json`. The [post-0.2.6 inventory](https://github.com/velella-sh/ebb/blob/main/metrics/registry/layout.json) records all source sizes. The 900 KiB (921,600 UTF-8 bytes) limit leaves room above Python (848,449 bytes) and splits the four largest sources, starting with PHP (1,031,780 bytes). The three smaller mixed groups separate independent service schedules.

Each shard is a complete v2 document. Keep the headers identical within one directory. Two-digit prefixes set public iteration order, so a group can span multiple files. Split at a rule boundary before exceeding the limit. Append new groups after existing ones to preserve order. Importers keep corrections in place and append new IDs to the last part. Move additions into a new numbered part when their service differs.

Run `npm run build` after checkout or editing shards. It assembles ignored `registry/<ecosystem>.json` files for existing tools, generated modules and package exports. Edit and stage the numbered sources. The next build overwrites edits to the assembled files. The npm package ships only the assembled registries. No public export changes are scheduled for 0.2.8.

## The registry file

| Field | Required | Meaning |
|---|---|---|
| `schemaVersion` | yes | Always `ebb.registry.v2`. |
| `ecosystem` | yes | A lowercase slug such as `npm`. Every rule in the file must use the same value. |
| `freshness.maxReviewAgeDays` | no | How long a rule may go without review before the weekly check reports it stale. Defaults to 365. |
| `rules` | yes | The rules, in the order consumers should consider them. |

## A rule

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Stable and unique, lowercase with dots and hyphens, for example `npm.package.request.deprecated`. Consumers store it in baselines and reports, so do not rename it. |
| `ecosystem` | yes | Matches the registry's `ecosystem`. |
| `purl` | yes | The affected component as a [Package URL](https://github.com/package-url/purl-spec), canonical and **without a version**: `pkg:npm/request`, `pkg:npm/%40angular/core`, `pkg:pypi/django-nose`, `pkg:github/actions/checkout`. Runtimes with no registry use `pkg:generic/<name>`, for example `pkg:generic/nodejs`. |
| `vers` | yes | The affected versions as a [VERS](https://github.com/package-url/vers-spec) range, for example `vers:npm/*` (every version), `vers:semver/<5.0.0`, `vers:semver/>=20.0.0\|<21.0.0`, `vers:pypi/<3.10`. Write it in canonical form: no spaces, no explicit `=`, constraints sorted by version. |
| `event` | yes | What happened, or what has been announced: `deprecated`, `end-of-support`, `end-of-life`, `removed`, `scheduled-end-of-life`, or `end-of-active-support`. Use the word the source uses; see [Choosing an event](#choosing-an-event). |
| `title` | yes | One line that names the problem. |
| `summary` | yes | One or two sentences stating what the source says, without advice. |
| `severity` | yes | `info`, `low`, `medium`, `high`, or `critical`. |
| `replacement` | no | What to move to. |
| `replacements` | no | Machine-readable replacement candidates (purl, version range, name, kind, note). See [Structured replacements](#structured-replacements). |
| `requires` | no | The lowest runtime versions the replacement works on, such as `{ "node": "18.0.0" }`. Only `node` and `python` are known. A consumer can warn when a project pins an older runtime. |
| `deadline` | no | The date from the source, as `YYYY-MM-DD`. Omit it when the source gives none. |
| `releaseDate` | no | The UTC day the vendor started this release line, as `YYYY-MM-DD`, for a rule that covers one line. A vendor's official schedule may plan a future day; record it as published. It must not be later than `deadline`. Cite the vendor source for it in `x-release-line`. A rule that groups several lines records a line's start under `x-release-line.lines.<line>` as `releaseDate`, `source` and `pointer`. |
| `lts` | no | `true` only when a cited vendor source designates the line long-term support. Omit it otherwise, and never write `false`: absent means unknown or not designated. |
| `singleSource` | no | A `reason` (`sole-publisher` or `second-source-unavailable`) and a `note` explaining dependence on a single source. |
| `noDeadline` | no | A `reason` (`vendor-states-no-date` or `vendor-gives-no-date`), cited `source` URL and UTC `checkedAt` day. Omit `deadline` when present. |
| `noSuccessor` | no | A `reason` (`vendor-names-none` or `removed-without-replacement`) and cited `source` URL. Omit `replacements` when present. Every `removed` rule needs one of the two, or `npm run lint:rules` fails. |
| `releaseLineDeadlines` | no | Vendor dates keyed by major or major.minor line for a grouped rule. Version-specific results use the matched line's date and omit it when there is no evidence for that line. A rule-level `deadline` gives the date by which the whole group has reached the event. |
| `sources` | yes | At least one authoritative source, each with a `title`, an `https` `url`, and the `accessedAt` day you read it (`YYYY-MM-DD`). The date travels with the rule to every consumer. |
| `provenance` | yes | Review metadata and audit trail. See [Provenance](#provenance). |
| `migration` | no | Constraints, ordered steps, and verification commands. Consumers use it to plan the change. Step `targets` are `declaration`, `usages`, or `all`; step ids are unique within the rule. |
| `usage` | no | Imports, calls, configuration keys, and deprecated symbols that show where a repository depends on the component. See [Symbol-level usage](#symbol-level-usage). |
| `x-<ecosystem>` | no | Matching hints that consumers read, such as `x-nodejs.major`, `x-python.kind`, or `x-github-actions.supportedFromMajor`. See [Ecosystem hints](#ecosystem-hints). |

A scanner can pass the version or release line it matched as `LifecycleFinding.version`. Forecast uses this field to attach the finding to the corresponding date for grouped rules. Leave it unset when a declaration covers multiple release lines with different dates.

### Structured replacements

A rule can declare one or more structured replacement candidates in `replacements`. While `replacement` provides human-readable summary text, `replacements` gives package managers, linters, and agents precise identifiers and relationships they can act on:

| Field | Required | Meaning |
|---|---|---|
| `purl` | yes | Canonical Package URL identifying the target package or runtime (e.g. `pkg:npm/undici` or `pkg:generic/nodejs`). |
| `name` | yes | Human-friendly name of the target package or release line (e.g. `undici`, `Node.js 22 LTS`). |
| `kind` | yes | Relationship to the deprecated or ending component: `successor` (official follow-up from the same project), `alternative` (separate package with equivalent capabilities), or `upgrade` (newer major or LTS release line of the same package). |
| `vers` | no | VERS range specifying the recommended target versions, e.g. `vers:generic/>=22.0.0` or `vers:npm/>=7.0.0`. |
| `note` | no | Brief context explaining the trade-off or migration role. |

Example:

```json
{
  "replacements": [
    {
      "purl": "pkg:npm/undici",
      "name": "undici",
      "kind": "alternative",
      "note": "Modern HTTP/1.1 client for Node.js"
    },
    {
      "purl": "pkg:npm/axios",
      "name": "axios",
      "kind": "alternative",
      "note": "Promise-based HTTP client"
    }
  ]
}
```

### Provenance

Every rule carries review metadata in `provenance`. Automated review is accepted when the required evidence checks pass:

| Field | Required | Meaning |
|---|---|---|
| `observedAt` | yes | Day the evidence was read at its source (`YYYY-MM-DD`). |
| `reviewedAt` | yes | Day the rule was reviewed (`YYYY-MM-DD`). Cannot precede `observedAt`. |
| `reviewer` | yes | Versioned check-set identity (for example `ebb-gates@3`). Older records may contain historical reviewer names. |
| `reviewers` | no | Optional list of historical verifier identities. |
| `method` | yes | How the rule was produced: `manual` (curated directly), `imported` (drafted by an importer tool), or `upstream` (direct official platform feed). |
| `importer` | no | Name of the importer tool when `method: "imported"` (e.g. `nodejs-schedule`, `endoflife-date`). |
| `importerVersion` | no | Version string of the importer tool that drafted the rule. |
| `checks` | no | Recorded `check`, `result`, UTC day `at` and versioned `tool` (`name@version` or `name@commit`) for each evidence check. |

Each check keeps the `check`, `result`, `at` and `tool` fields. The result is `pass`, `fail` or `skipped`. The [required gate map](https://github.com/velella-sh/ebb/blob/main/tools/rule-checks/gates.ts) covers schema, cases, reachability, archiving, claim and date evidence, PURL and VERS, disagreements, duplicates, and successors. Historical `second-source` and `vendor-drift` checks are also supported.

After building, run `node dist/tools/rules/review-trail.js --write <rule-id>` to replay the checks. For a registry flag, `--recording <file>` imports successful cited responses from a real importer recording. The evidence file holds the response URL, SHA-256, capture day and original body, with JSON pointers to the specific flags. The Go and Maven parsers project their text responses into JSON pointer targets while hashing the original text. For an HTML claim, capture the cited page and archive in the evidence file and configure its locator in `tools/vendor-drift/locators.json`. The locator identifies the version and event in one block and checks the deadline there. Free-form migration steps and notes are outside the claim, so a pull request that only edits `migration` keeps the rule's verification. Review those commands in the pull request. Outside-fork verification still reruns every gate.

To compare an importer draft with a rule under review, save the importer output to `tools/rule-checks/drafts/<name>.json` before replaying the rule. CI reads that same directory so a disagreement can be reproduced from the pull request. The conflict result identifies the other rule or draft. Drafts are evidence for conflict detection and remain outside the packaged registry.

The successor gate reads structured replacement PURLs or a plain package name in the affected rule's registry. It can replay newest-version evidence from npm, PyPI, NuGet, Packagist, the Go module proxy, crates.io and Maven Central. Include those official package responses in the evidence recording when the replacement needs registry verification.

The review command sets `provenance.reviewer` to `ebb-gates@<version>` when every required gate passes. Human review history stays in `provenance.reviewers`. CI recomputes the outcomes for new or changed claims. A skipped gate leaves the rule unapproved. The initial audit retains existing rules with unavailable or conflicting evidence and records their results in `provenance.checks`. See `metrics/gates/baseline.json` for counts and `metrics/gates/failures.json` for the reason behind each failure or skip. A vendor-page claim with ambiguous text cannot earn automated confirmation.

### Source-scoped rules

Set `"usageScope": "source"` with at least one `usage` matcher
when a rule describes an API or a configuration setting inside a runtime. Use
`rulesFor()` to retrieve the rule and compare `vers` against the target runtime.
The package-level `check()` verdict excludes these rules.

In `cases/<ecosystem>.json`, add `"scope": "source"` to test the version
boundaries of these rules. Ordinary cases still check the component's lifecycle.
See the [build-tool guide](/upgrade-rules/) and its examples.

### Java and Kotlin calls

For a Java or Kotlin `kind: "call"` matcher in `ebb.registry.v2`, set `module` to
the fully qualified class name (package and class) and list the method names in
`targets`. For example, `module: "com.example.BuildTool"` and
`targets: ["configure"]` identify a call to `BuildTool.configure()`. Use
`kind: "import"` for Java or Kotlin usage in the Lifecycle Format wire schema.

### Symbol-level usage

A `usage` entry of kind `symbol` marks one deprecated function, method, class, or option inside a module, so a rule can say `ReactDOM.render` is deprecated without flagging all of `react-dom`. `purl` and `vers` still say which package versions are affected; the entry says which symbol.

| Field | Required | Meaning |
|---|---|---|
| `kind` | yes | `symbol`. |
| `language` | yes | `javascript`, `typescript`, or `python`. Write one entry per language. |
| `module` | no | The module that exports the symbol, as it is imported: `react-dom`, `datetime`. Omit it for globals and builtins such as `Buffer` or `open`. |
| `symbol` | yes | Dotted path from the module: `render`, `Buffer.alloc`, `datetime.utcnow`. Identifier segments only. |
| `shape` | yes | How the symbol is used: `call`, `construct` (`new X()`, JavaScript and TypeScript only), `reference` (any other use, such as passing it as a value), `method` (called on any receiver inside a class that subclasses `unittest.TestCase` or `TestCase`, Python only), or `option` (a deprecated property in the call's options object). |
| `option` | when `shape` is `option` | The deprecated property name. Not allowed for other shapes. |
| `argument` | no | For `option`: zero-based position of the options argument. Defaults to the last argument. |
| `replacement` | no | What to use instead of this symbol. It overrides the rule's `replacement` in reports. |

Symbol entries are read by parser-backed usage analysis. Regex-based analysis ignores them, so a rule that has only symbol entries reports the declaration but no usages until that analysis runs. Add an `import` entry for the module as well when you want the regex scanner to find it. A hit is reported as a usage of kind `symbol` at the first identifier of the name (at the property name for `option`), with the module and symbol as its `symbol` text, such as `fs.exists` or `fs.rmdir(recursive)`. Names are followed through imports, `require`, destructuring, aliases, and a `node:` prefix, and a global such as `Buffer` is not reported when the file imports or declares that name itself. Scopes are not modelled, so a local variable that shadows an imported name can be reported. For Python, an `option` matches a keyword argument anywhere in the call, or a positional argument at `argument`. Each symbol entry needs its own evidence: the rule's `sources` must name the symbol, not only the package.

A complete rule, also in [`examples/registry.v2.symbol.example.json`](https://github.com/velella-sh/ebb/blob/main/examples/registry.v2.symbol.example.json):

<!-- example: output registry.v2.schema.json -->
```json
{
  "schemaVersion": "ebb.registry.v2",
  "ecosystem": "npm",
  "freshness": {
    "maxReviewAgeDays": 365
  },
  "rules": [
    {
      "id": "npm.symbol.react-dom.render.deprecated",
      "ecosystem": "npm",
      "purl": "pkg:npm/react-dom",
      "vers": "vers:npm/>=18.0.0",
      "event": "deprecated",
      "title": "ReactDOM.render is deprecated",
      "summary": "React 18 deprecates ReactDOM.render; it runs the app in React 17 mode and logs a warning.",
      "severity": "medium",
      "replacement": "createRoot from react-dom/client",
      "sources": [
        {
          "title": "React 18 upgrade guide: react-dom render",
          "url": "https://react.dev/blog/2022/03/08/react-18-upgrade-guide",
          "accessedAt": "2026-10-19"
        }
      ],
      "provenance": {
        "observedAt": "2026-10-19",
        "reviewedAt": "2026-10-19",
        "reviewer": "arminazimi",
        "reviewers": ["arminazimi"],
        "method": "manual"
      },
      "migration": {
        "constraints": [
          "Keep the application's root container and rendered tree unchanged."
        ],
        "steps": [
          {
            "id": "use-create-root",
            "title": "Switch to createRoot",
            "instructions": "Replace each reported render call with createRoot(container).render(element).",
            "targets": "usages"
          }
        ],
        "verification": [
          {
            "command": "npm run test --if-present",
            "purpose": "Run the repository tests when defined."
          }
        ]
      },
      "usage": [
        {
          "kind": "import",
          "language": "javascript",
          "module": "react-dom"
        },
        {
          "kind": "symbol",
          "language": "javascript",
          "module": "react-dom",
          "symbol": "render",
          "shape": "call",
          "replacement": "createRoot(container).render(element)"
        },
        {
          "kind": "symbol",
          "language": "typescript",
          "module": "react-dom",
          "symbol": "render",
          "shape": "call",
          "replacement": "createRoot(container).render(element)"
        }
      ]
    }
  ]
}
```

To add one: find the official deprecation notice for the symbol, copy the rule above, set `purl` and `vers` to the package versions the notice covers, write one `symbol` entry per language, and run `npm run check`.

#### Walkthrough: add a symbol rule

This example adds a rule for `fs.exists`, which Node.js documents as deprecated in favour of `fs.access` or `fs.stat`. Follow the same steps for any symbol.

1. **Find the evidence.** Open the official documentation of the symbol and look for a deprecation notice. Here it is the `fs.exists` entry in the Node.js `fs` documentation, which carries `Stability: 0 - Deprecated`. Note the URL; the rule cites it. Without an authoritative notice for this symbol there is no rule.
2. **Pick the module and the symbol path.** `module` is what code imports: `fs`. `symbol` is the dotted path inside it: `exists`. Do not put the module in the symbol.
3. **Pick the shape.** `fs.exists(path, callback)` is called, so `shape` is `call`. Use `construct` for `new Buffer(size)`, `reference` when merely passing the function around is the problem, and `option` for a deprecated property of an options object.
4. **Write one entry per language.** Node.js code is JavaScript or TypeScript, so write two `symbol` entries that differ only in `language`. Add an `import` entry for the module too if you want the regex scanner to point at the file.
5. **Write the rule.** Copy the complete rule above, then set `purl`, `vers`, `title`, `summary`, `replacement`, `sources`, and `provenance` from the notice. `summary` states what the source says; the advice goes in `replacement`.
6. **Add cases.** A symbol rule is judged by the call it finds in source code, which is the consumer's job (consumers keep their own fixtures for that). In this repository, make sure the rule's `purl` and `vers` say which runtime versions carry the deprecation, add [`symbols` cases](#3-add-cases) on both sides of the range, and check that `npm run lint:rules` passes. A Node.js rule that cites a `DEP` entry and the release index is verified from that entry's History table.
7. **Open the pull request** with `Closes #<issue>` and link the deprecation notice.

### Provenance

Provenance makes a rule auditable.

| Field | Meaning |
|---|---|
| `observedAt` | The date you last saw the claim at its source. |
| `reviewedAt` | The date the rule was last checked against its sources. It must not be earlier than `observedAt`. |
| `reviewer` | The versioned gate set that verified the evidence. |
| `importer` | The importer that drafted the rule, when one did. Omit it for hand-written rules. |

Dates are real calendar dates written `YYYY-MM-DD`; timestamps are rejected.

### Choosing an event

| Event | Use it when the source says |
|---|---|
| `deprecated` | The maintainer deprecated it, or put it in maintenance mode and recommends something else. |
| `end-of-support` | The release or version no longer receives support, for example because its runtime is gone. |
| `end-of-life` | The project or release line has reached end of life, is unmaintained, or is archived. |
| `removed` | The component, release, or service has been retired and no longer works. |
| `scheduled-end-of-life` | The vendor has announced a future end of life or end of support, with a date. The rule needs that date as its `deadline` and `severity: low`. It names the affected versions exactly as the later end-of-support or end-of-life rule will. When the date has passed, a reviewed change turns it into that rule (same `id`). See [decision 0010](https://github.com/velella-sh/ebb/blob/main/records/decisions/0010-scheduled-end-of-life.md). |
| `end-of-active-support` | The branch transitions to security-only maintenance on the stated deadline. Use a separate rule for the end of security support. |

If the source's wording fits two events, use the earlier one and quote the source in `summary`.

### Lines with no end date

A missing date is neither an end nor a sign of support. Write an undated `end-of-support` rule only when the vendor says that only the named lines are supported, and an undated `deprecated` rule when the vendor says a line is not recommended and gets no further release. A list of maintained lines that does not exclude the rest, a release cycle description or a minimum support window supports no rule. [Decision 0015](https://github.com/velella-sh/ebb/blob/main/records/decisions/0015-undated-release-lines.md) records the verdict for each affected product. A registry records what a vendor says in `supportStatements`: the component `purl`, the `listed` VERS range of supported lines when the vendor names any, and the `source` URL with the day it was read. `check()` answers `no-data` with `reason: "support-not-stated"` for a line that no rule matches and the statement does not list.

### Deadline evidence

| Event | Date to record in `deadline` |
| --- | --- |
| `deprecated`, `removed` | Release day of the version in which the source says deprecation or removal occurred. |
| `end-of-support`, `end-of-life`, `end-of-active-support`, `end-of-extended-support` | Vendor-announced end of that support phase. |
| `scheduled-end-of-life` | Announced future end of support or life. This event requires a date. |

Keep existing dates unless the evidence justifies a correction. For a documented event without a date, record
`noDeadline` with its `reason`, the cited `source` URL and the `checkedAt` day:

| Reason | Example |
| --- | --- |
| `vendor-states-no-date` | The maintainer announces deprecation and explicitly says the date has yet to be determined. |
| `vendor-gives-no-date` | The package registry confirms that a version is deprecated and publishes the maintainer's notice without naming a date or a deprecating release. |

A partial or unreachable source needs review. Package upload timestamps, source access days and pull-request merge days
supply no lifecycle date by themselves.

#### Version-anchored

For deprecation or removal, verify the release named for that exact event in the vendor notice, then confirm the day
in the vendor's release history. Documentation, warnings at runtime and removal can occur in different releases.

#### End date to research

For an end event, look for the authoritative schedule for the affected line. The audit also sends other unresolved
events without a clear version or likely undated registry notice to this class.

#### Likely no vendor date

Check the maintainer's changelog, repository and announcement for the matched release or day. Confirm affected
versions and the event from the cited source before adding an absence marker.

## Evidence policy

- Every rule needs an authoritative, versioned source: maintainer release notes, an official support or end-of-life policy, a registry deprecation flag, or platform documentation.
- Never infer lifecycle status from popularity, download counts, or a newer version existing.
- Dates, affected versions, and replacements must match the source. If the source is ambiguous, say so in the pull request.
- New and substantively changed rules must pass the versioned evidence gates, including the deadline gate for dated claims. Record the source response and a verified archive so CI can replay the evidence.

## Validation

Everything above is enforced when a registry loads, and `npm run lint:rules` runs it on every registry file. Validation reports every problem at once and names the rule and field, for example:

```text
Invalid registry (2 problems):
- rule "npm.package.request.deprecated": provenance.reviewedAt is required
- rule "npm.package.left-pad.deprecated": purl must be canonical and version-less (expected "pkg:npm/left-pad")
```

Beyond the schema, validation checks that:

- `purl` is canonical and has no version, qualifiers, or subpath;
- `vers` is canonical, its scheme is supported, every version in it is valid for that scheme, and the scheme fits the PURL type (for example `pypi` ranges on `pkg:pypi`);
- ids are unique, the rule's `ecosystem` matches the registry's, and there are no unknown fields (extensions must be named `x-<name>`);
- `migration` and `usage` entries are valid.

Supported version schemes are `semver`, `npm`, `cargo`, `golang`, `composer` (Semantic Versioning), `pypi` (PEP 440), `maven`, `nuget`, `gem`, `deb`, `rpm`, `apk`, and `intdot`.

## Freshness and sources

Reading the data never checks freshness and never uses the network, so results stay deterministic. Use [`stale()`](freshness.md#stale-rule-review) (or `ebb stale`) to list rules whose `provenance.reviewedAt` is older than the registry's `freshness.maxReviewAgeDays` (default 365), and rules that will cross that window within 30 days.

A weekly workflow, [`.github/workflows/stale-rules.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/stale-rules.yml), opens one `good first issue` with that list. Separately, [`.github/workflows/sources.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/sources.yml) runs `tools/sources/check-sources.ts` and reports:

- **stale** rules, reviewed longer ago than their `freshness.maxReviewAgeDays`;
- **changed** sources, whose final URL or title differs from the one recorded in `registry/sources.lock.json`;
- **unreachable** sources;
- **blocked** sources behind a bot challenge, which cannot be verified;
- **unrecorded** sources, not in the lock yet.

The check never edits rules. When it reports something, review the source, update the rule and its `reviewedAt`, and refresh the lock:

:::terminal
$ npm run build
$ node dist/tools/sources/check-sources.js --update-lock
:::

Run it locally with `npm run check:sources`. The review policy (zero stale on `main`, no bulk date bumps) is in [Stale rule review](freshness.md#stale-rule-review).

## Ecosystem hints

A few fields are specific to one ecosystem. They sit under `x-<ecosystem>` and are merged into the rule when the registry loads.

| Registry | Hints |
|---|---|
| `nodejs` | `x-nodejs.major` for one release line, or `x-nodejs.maximumMajor` for every line up to and including it |
| `python` | `x-python.kind` (`runtime` with `maximumVersion` such as `"3.9"`, or `package` with `package`) |
| `github-actions` | `x-github-actions.supportedFromMajor`, `x-github-actions.majorTags` |

The hints must agree with `purl` and `vers`: `x-github-actions.supportedFromMajor: 5` goes with `vers:semver/<5.0.0`. Do not add hints that `purl` and `vers` can already express.

`x-github-actions.majorTags` lists the moving major tags whose own `action.yml` declares the rule's runtime: `[2]` means `@v2` runs on it. A tag points at one release, so it can differ from other releases on the same major line, which `vers` cannot express. For a `@vN` reference, a rule that lists `N` applies. The rule must cite each listed tag's manifest.

## Drafting rules from sources

Rules do not have to be typed by hand. [Importers](IMPORTERS.md) read authoritative sources such as the Node.js release schedule and npm deprecation flags, then draft rules for the evidence gates.

### Registry-generated text

The npm, NuGet and Packagist importers share [registry text templates](../tools/importers/registry-text.ts).
Apply these only to generated fields. Keep authored explanations, source titles and publisher messages intact.

| Field | Template or decision |
|---|---|
| npm title | Use “name is deprecated”, “name major N is deprecated” or “name majors N–M are deprecated”. Keep the version notice as the summary. |
| NuGet summary | State the number of listed stable versions and the reasons, using singular forms for one. Append the publisher's message verbatim when present. |
| Packagist summary | State that Packagist marks the package as abandoned. Preserve the author's suggested package or link. Keep draft review status out of the confidence note. |
| Sole publisher | Name the registry and the flag it publishes. Multiple views of the same notice count as one publisher. Keep independent-source exceptions separate. |
| Missing date or successor | Cite the exact response used to establish absence. Record the UTC day for a missing date. Leave an unresolved alternate or possible date for review. Never infer absence from an empty field alone. |

Compare component, range, event, date, usage selectors and evidence before consolidating rules.
Retain each distinct claim. A consolidation must preserve lookup by every historical ID.
