---
layout: doc
title: Library API removals
permalink: /library-api-removals/
---

A library API removal rule says which functions and classes a release removed, so a scanner that reads source code can point at the calls that stop working. React, React DOM, Django and pandas are covered today.

The rules are [source-scoped symbol rules](/rules/#source-scoped-rules): `check()` does not report the package itself, and `rulesFor()` returns the rule with its `usage` symbols. There is one rule per package and release.

## What counts as a source

| Requirement | Example |
| --- | --- |
| The project's own changelog or release notes, pinned to a commit | React `CHANGELOG.md`, Django `docs/releases/6.0.txt`, pandas `doc/source/whatsnew/v3.0.0.rst` |
| A sentence that says the symbol was removed and names it | "`django.conf.urls.url()` is removed." |
| A line that states the release day | "What's new in 2.0.0 (April 3, 2023)" |

A deprecation warning, an upgrade tip or a blog post is not enough. Leave the symbol out when the source does not name it ("all other utilities have been removed"), when the removal has an exception that a scanner cannot see ("except in historical migrations"), or when the project removes an instance method, argument or setting that an import cannot identify.

[The coverage file](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/library-api-removals.json) records each project's source, its limits and what was left out.

## Add the next library

Every rule comes from [`tools/importers/selection/library-api-removals.json`](https://github.com/velella-sh/ebb/blob/main/tools/importers/selection/library-api-removals.json).

1. Find the release notes and take the URL of the raw file at a commit, not a branch. Add it under `sources` with a `title` and the commit day as `date`.
2. Add a release. This example is shortened to one symbol:

```json
{
  "id": "npm.symbol.react.19.removed",
  "ecosystem": "npm",
  "purl": "pkg:npm/react",
  "vers": "vers:npm/>=19.0.0",
  "title": "React 19 removes createFactory",
  "project": "React",
  "version": "19.0.0",
  "source": "react-changelog",
  "dateStatement": "## 19.0.0 (December 5, 2024)",
  "symbols": [
    {
      "module": "react",
      "symbol": "createFactory",
      "shape": "call",
      "quote": "* Removed: `React.createFactory`: Now that JSX is broadly supported, all `createFactory` usage can be migrated to JSX components.",
      "replacement": { "text": "JSX", "quote": "JSX components" }
    }
  ]
}
```

Copy `quote` and `dateStatement` from the source; only spacing may differ. Use `shape: "call"` for a function and `"reference"` for a class or a value. Add `replacement` only when the project names one. Set `replacementSource` when it is named in an earlier release's notes, and `replacement.purl` when it lives in another package.

3. Draft the rules and cases, then replay the evidence gates:

:::terminal
$ npm run build
$ node dist/tools/importers/library-api-removals.js
$ npm run build
$ node dist/tools/rules/review-trail.js --write <rule-id>
$ npm run check
:::

The importer adds missing rules to `registry/shards/<ecosystem>/`, a version case on each side of the range and the captured source. It refuses a quote or date that is not in the file. A new ecosystem needs one entry in its list of shard files.
