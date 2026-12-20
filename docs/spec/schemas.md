---
title: Lifecycle Format JSON Schemas
description: Stable IDs for the rule, registry, bundle and optional lifecycle data schemas.
layout: doc
permalink: /schemas/lifecycle/
---

The draft 2020-12 schema files below describe the instances in the [Ebb Lifecycle Format specification](https://velella.sh/ebb/spec/). Each link is the schema's stable `$id`. Schemas change only additively, as [ELF-VERSION-02](https://velella.sh/ebb/spec/versioning/#elf-version-02) requires.

- [Rule](https://velella.sh/ebb/schemas/lifecycle/rule.schema.json)
- [Registry document](https://velella.sh/ebb/schemas/lifecycle/document.schema.json)
- [Bundle and manifest](https://velella.sh/ebb/schemas/lifecycle/bundle-manifest.schema.json)
- [Runtime and build-tool compatibility](https://velella.sh/ebb/schemas/lifecycle/runtime-support.schema.json)
- [Image variants](https://velella.sh/ebb/schemas/lifecycle/image-variants.schema.json)
- [Release codenames](https://velella.sh/ebb/schemas/lifecycle/codenames.schema.json)
- [Release history](https://velella.sh/ebb/schemas/lifecycle/release-history.schema.json)
- [Release metadata](https://velella.sh/ebb/schemas/lifecycle/release-metadata.schema.json)
- [Maintainer declaration](https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json)
- [Predictions](https://velella.sh/ebb/schemas/lifecycle/prediction.schema.json)

## Retired Ebb formats

Ebb 0.2.7 removes the two formats deprecated in 0.2.6.

| Deprecated format | Replacement |
| --- | --- |
| `ebb.rule.v1` in `rule.v1.schema.json` | [rule.v2.schema.json](https://github.com/velella-sh/ebb/blob/main/schemas/rule.v2.schema.json) in an `ebb.registry.v2` document |
| `ebb.data-bundle.v1` in `data-bundle.v1.schema.json` and the shared manifest | [ebb.data-bundle.v2](https://github.com/velella-sh/ebb/blob/main/schemas/data-bundle.v2.schema.json) with `manifest.sequence` |

See the [migration notice](https://velella.sh/ebb/api-stability/#v1-retirement) for producer and reader guidance.

For an extracted manifest, use the bundle schema's `#/$defs/manifest` fragment. The [compatibility notes](https://github.com/velella-sh/ebb/blob/main/schemas/lifecycle/README.md) describe differences from the existing v2 schemas.
