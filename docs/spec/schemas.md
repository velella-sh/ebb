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
- [Release metadata](https://velella.sh/ebb/schemas/lifecycle/release-metadata.schema.json)
- [Maintainer declaration](https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json)
- [Predictions](https://velella.sh/ebb/schemas/lifecycle/prediction.schema.json)

For an extracted manifest, use the bundle schema's `#/$defs/manifest` fragment. The [compatibility notes](https://github.com/velella-sh/ebb/blob/main/schemas/lifecycle/README.md) describe differences from the existing v2 schemas.
