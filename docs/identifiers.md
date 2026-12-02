---
title: Component identifiers and PURL aliases
description: Choose a package identifier and resolve reviewed aliases without changing stored rule keys.
layout: doc
permalink: /identifiers/
---

Use a [registered Package URL type](https://github.com/package-url/purl-spec/blob/26671718c3da7225c582a94da319c0c6c3a60cf7/purl-types-index.json) when the identified artifact and namespace agree with its definition. For example, use `pkg:pypi/django` for the Python package, `pkg:docker/library/postgres` for the official image, and `pkg:github/nodejs/node` for the upstream Node.js repository. The registry version and VERS range remain separate from the component identity. See [rule fields](https://velella.sh/ebb/spec/1.0/rule/) and [component matching](https://velella.sh/ebb/spec/1.0/matching/#elf-match-01).

| Audit class | Identifier to use |
| --- | --- |
| Registered type | Use the registered artifact identity with a namespace confirmed by the upstream project. The reviewed repository PURLs also resolve to their existing Ebb rule keys. |
| Proposed type | Use the existing `pkg:generic` identity for a hosted service selector until its type and subtype naming are registered. `pkg:service` remains a [proposal](https://github.com/package-url/purl-spec/discussions/878). |
| No confirmed type | Use `pkg:generic/<product>` for a unique product and `pkg:generic/<vendor>/<product>` when the vendor is needed to disambiguate it. Existing keys retain their spelling. A project repository identifies an upstream project but cannot stand in for its individual features, build commands, distribution packages or hosted deployments. |

An image identified by Docker or OCI has its own lifecycle. The image variant table describes which base OS version an image contains. Use the base OS PURL to look up that OS separately. An image and its base OS are distinct entities.

## Reviewed aliases

The [published alias table](https://velella.sh/ebb/api/v1/aliases.json) maps canonical repository PURLs to their legacy Ebb keys. `check()` and `checkAll()` mark a match resolved through the table with `matchedVia: "alias"`. `rulesFor()` returns the original stored rules. All three compare the version using the original rule's VERS. An existing exact PURL takes precedence when the active data contains both identities.

CPE and endoflife.date IDs are identifiers for joining metadata. Ebb records them with the evidence URL and review day only where endoflife.date reports the same unversioned PURL verbatim. Each legacy or reviewed canonical PURL may identify at most one product in that source. Ebb does not translate a CPE, product name or vendor namespace into a rule key. Lifecycle dates come from Ebb rule evidence. [Alias schema](https://velella.sh/ebb/api/v1/schemas/aliases.v1.schema.json) · [endoflife.date API](https://endoflife.date/docs/api/v1/)

## Audit the registry

The 26 November 2026 audit snapshot has 229 generic identifiers and 575 rule rows. The current checkout reports 236 identifiers and 611 rows. It identifies 11 registered repository aliases, 141 managed-service selectors awaiting a type and 84 identifiers without a confirmed type. The report lists each excluded identity, its reason, the original rule sources in JSON and any independently identified images.

```sh
npm run build
node dist/tools/purl-audit.js
node dist/tools/purl-audit.js --ref 862a418 --json
node dist/tools/purl-aliases-endoflife.js --checked-at 2026-12-02 --output registry/aliases.json --runtime-output src/data/purl-aliases.ts
```

Pass `--input <file>` to reproduce the alias table using a saved response from the upstream `/api/v1/products/full` endpoint. See the [migration note](https://velella.sh/ebb/migration-canonical-purls/) for affected rule IDs and release policy.
