---
title: Lifecycle Format 1.0 JSON Schemas
description: Immutable IDs for the rule, registry, bundle and optional lifecycle data schemas.
layout: doc
permalink: /schemas/lifecycle/1.0/
---

The draft 2020-12 schema files below describe the instances in the [Ebb Lifecycle Format specification](https://velella.sh/ebb/spec/1.0/). Each link is the schema's stable `$id`. Fixes use a new patch path.

- [Rule](https://velella.sh/ebb/schemas/lifecycle/1.0/rule.schema.json)
- [Registry document](https://velella.sh/ebb/schemas/lifecycle/1.0/document.schema.json)
- [Bundle and manifest](https://velella.sh/ebb/schemas/lifecycle/1.0/bundle-manifest.schema.json)
- [Runtime and build-tool compatibility](https://velella.sh/ebb/schemas/lifecycle/1.0/runtime-support.schema.json)
- [Image variants](https://velella.sh/ebb/schemas/lifecycle/1.0/image-variants.schema.json)
- [Release codenames](https://velella.sh/ebb/schemas/lifecycle/1.0/codenames.schema.json)
- [Maintainer declaration](https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json)
- [Predictions](https://velella.sh/ebb/schemas/lifecycle/1.0/prediction.schema.json)

For an extracted manifest, use the bundle schema's `#/$defs/manifest` fragment. The [compatibility notes](https://github.com/velella-sh/ebb/blob/main/schemas/lifecycle/README.md) describe differences from the existing v2 schemas.
