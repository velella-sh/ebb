# Ebb Lifecycle Format JSON Schemas

The draft 2020-12 schemas for the Ebb Lifecycle Format use the ID pattern
`https://velella.sh/ebb/schemas/lifecycle/<name>.schema.json`. Each `$id`
serves that exact schema file. The format has no version number, so a schema
changes only additively. A breaking change needs a new wire format identifier. [Specification](https://velella.sh/ebb/spec/)

| Schema | Instance |
| --- | --- |
| `rule.schema.json` | A standalone lifecycle rule. |
| `document.schema.json` | An `ebb.registry.v2` registry. The optional instance `$schema` points to this schema. |
| `bundle-manifest.schema.json` | An `ebb.data-bundle.v1` or `ebb.data-bundle.v2` bundle. Use `#/$defs/manifest` for an extracted manifest. The registry files in a bundle reference the document schema, which references the rule schema. |
| `runtime-support.schema.json` | A documented or declared `ebb.compat.v1` table. Build-tool compatibility reuses this schema. |
| `image-variants.schema.json` | An `ebb.image-variants.v1` table. |
| `codenames.schema.json` | An `ebb.codenames.v1` release-codename table. |
| `release-metadata.schema.json` | An `ebb.release-metadata.v1` table of npm and PyPI release dates and optional usage. |
| `declaration.schema.json` | A maintainer timetable or CLE pointer. Use `#/$defs/embedded` for a manifest object. |
| `prediction.schema.json` | A separate prediction or an `ebb.prediction.v1` table. |

Removed APIs and version upgrade guidance use rule objects with usage, replacement or runtime requirement fields. The build-tool evidence described by ELF-COMPONENT-03 uses the existing compatibility row shape. There is no separate upgrade rules file. [Maintainer declaration format](https://velella.sh/ebb/spec/declaration/)

## Compatibility with v2

The existing `schemas/*.v2.schema.json` files retain their IDs and constraints.
The legacy copies already served under `/ebb/api/v1/schemas/` keep their routes.
The lifecycle schemas use the same event, evidence and replacement shapes, and current
registry files validate against both generations.

| Instance feature | Legacy schema | Lifecycle Format |
| --- | --- | --- |
| Registry `$schema` | v2 registry schema rejects it. | Optional canonical registry schema ID. Omit for a document that also validates as legacy v2. |
| Announced deadlines | v2 JSON Schema validates the date shape if present. | `scheduled-end-of-life` and `end-of-active-support` require the date. |
| Scheduled severity | v2 JSON Schema allows all recognized severities. | `scheduled-end-of-life` uses `low`. |
| Tentative confidence | v2 JSON Schema validates `confidenceNote` if present. | `tentative` requires a non-empty `confidenceNote`. |
| Evidence pointer | v2 JSON Schema checks the leading `/`. | The rest of the value must also use RFC 6901 escaping. |
| Calendar revision | v2 registry schema checks `x-ical.sequence`. | The lifecycle document schema preserves that check. Both standalone rule schemas accept object-valued `x-ical` as an extension. |
| Bundle registry files | The v1/v2 bundle schemas check that embedded files are objects. | The lifecycle bundle schema also validates registry files as lifecycle documents. Hashes, file sets, sizes and signatures still require the bundle verifier. |

The exported TypeScript `RegistryV2Rule` is a broader source-compatible type. Its
`renamedFrom` diff hint is outside the wire schema, evidence `accessedAt` is
optional at the type level, `sourceStatus` is an open string, and the
configuration matcher type accepts languages beyond the wire enum. The type
test accounts for these known differences. JSON Schema validates wire shape and
the documented conditions. The reader also checks calendar values, canonical
PURLs, VERS semantics, and the ordering of observation and review dates.

Get these artifacts from their canonical site URLs or from this directory
in the source checkout. npm continues to ship its existing schemas.
