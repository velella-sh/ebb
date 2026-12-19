---
title: Component identifiers and PURL aliases
description: Choose a package identifier and resolve reviewed aliases without changing stored rule keys.
layout: doc
permalink: /identifiers/
---

Use a [registered Package URL type](https://github.com/package-url/purl-spec/blob/26671718c3da7225c582a94da319c0c6c3a60cf7/purl-types-index.json) when the identified artifact and namespace agree with its definition. For example, use `pkg:pypi/django` for the Python package, `pkg:docker/library/postgres` for the official image, and `pkg:github/nodejs/node` for the upstream Node.js repository. The registry version and VERS range remain separate from the component identity. See [rule fields](https://velella.sh/ebb/spec/rule/) and [component matching](https://velella.sh/ebb/spec/matching/#elf-match-01).

| Audit class | Identifier to use |
| --- | --- |
| Registered type | Use the registered artifact identity with a namespace confirmed by the upstream project. The reviewed repository PURLs also resolve to their existing Ebb rule keys. |
| Proposed type | Use the existing `pkg:generic` identity for a hosted service selector until its type and subtype naming are registered. `pkg:service` remains a [proposal](https://github.com/package-url/purl-spec/discussions/878). |
| No confirmed type | Use `pkg:generic/<product>` for a unique product and `pkg:generic/<vendor>/<product>` when the vendor is needed to disambiguate it. Existing keys retain their spelling. A project repository identifies an upstream project but cannot stand in for its individual features, build commands, distribution packages or hosted deployments. |

An image identified by Docker or OCI has its own lifecycle. The image variant table describes which base OS version an image contains. Use the base OS PURL to look up that OS separately. An image and its base OS are distinct entities.

## Reviewed aliases

The [published alias table](https://velella.sh/ebb/api/v1/aliases.json) pairs canonical repository PURLs with their legacy Ebb keys. Lookup follows either direction when the requested identity has no exact stored rule. `check()` and `checkAll()` mark a match resolved through the table with `matchedVia: "alias"`. `rulesFor()` returns the original stored rules. All three compare the version using the original rule's VERS. An existing exact PURL takes precedence when the active data contains both identities.

### endoflife.date product mappings

Ebb joins a rule or its reviewed canonical PURL to an endoflife.date product only when that product publishes the same PURL identity. The identity consists of type, namespace and name under the PURL type’s case rules. Versions, qualifiers and subpaths are ignored.

If one identity identifies multiple products, Ebb reports the ambiguity and records no product for that identity. Ebb never derives a PURL from a product name, CPE or vendor namespace. CPEs are recorded only as metadata alongside a verified PURL join. Ebb imports identifiers and their evidence URL and review day. All lifecycle fields come from Ebb rule evidence. A weekly CI job refreshes the mapping. [Alias schema](https://velella.sh/ebb/api/v1/schemas/aliases.v1.schema.json) · [endoflife.date API](https://endoflife.date/docs/api/v1/)

## Audit the registry

The audit counts stored rules and generic rules reachable through a reviewed registered PURL alias.

| Snapshot | Generic rule rows | Reachable rules | Reachable share |
| --- | ---: | ---: | ---: |
| December baseline | 620 | 447 / 922 | 48.5% |
| 0.2.2 with aliases | 620 | 530 / 922 | 57.5% |
| After the planned 0.2.5 switch | 392 | 530 / 922 | 57.5% |

The reachable share is below 60% because the review retains generic keys for repository mirrors, release tags incompatible with the existing VERS scheme, and identities that refer to distributions, hosted services or features. Switching the stored key for already reachable rules leaves the reachable share unchanged.

| Reason to keep a generic identity | Identities | Rule rows |
| --- | ---: | ---: |
| Managed service awaiting a registered type | 144 | 201 |
| Operating system distribution | 10 | 32 |
| Kubernetes API kind | 42 | 50 |
| Feature or setting inside a project | 11 | 12 |
| Rejected repository candidate | 15 | 97 |

[Baseline](https://github.com/velella-sh/ebb/blob/main/metrics/purl/baseline-2026-12.json) · [0.2.2 result](https://github.com/velella-sh/ebb/blob/main/metrics/purl/after-0.2.2.json) · [Remaining generic identities](https://github.com/velella-sh/ebb/blob/main/metrics/purl/remaining.json)

```sh
npm run build
node dist/tools/purl/purl-audit.js
node dist/tools/purl/purl-audit.js --ref 862a418 --json
node dist/tools/purl/purl-audit.js --remaining
node dist/tools/purl/purl-audit.js --migration-md
```

Pass `--input <file>` to reproduce the alias table using a saved response from the upstream `/api/v1/products/full` endpoint. See the [migration note](https://velella.sh/ebb/migration-canonical-purls/) for affected rule IDs and release policy.
