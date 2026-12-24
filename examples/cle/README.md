# Export CLE documents for an SBOM

`export-cle.mjs` reads an SBOM, writes one [CLE 1.0.0](https://tc54.org/cle/) document for each component that has a CLE event, and judges each component with the file it wrote. It runs offline on the rules in the installed package.

In an empty directory, copy `export-cle.mjs` and `bom.json` from this folder, then run:

```sh
npm install @velella/ebb
node export-cle.mjs bom.json cle
```

Pass your own CycloneDX 1.3–1.7, SPDX 2.3 or SPDX 3.0 JSON file in place of `bom.json`.

## Consuming the documents

- Each file is named after its `identifier`, percent-encoded. Match it against a component PURL without version, qualifiers and subpath.
- `versions[].range` is a [VERS](https://github.com/package-url/vers-spec) range and `effective` is the date of the event. Apply an event to a component only when its version is inside the range.
- `supportId` points into `definitions.support`, which links the publisher's policy.
- Keep the whole document and replace it on each export. Event IDs are local to one snapshot.
- In JavaScript, `readCle` from `@velella/ebb/sbom` validates a document and returns a `check(purl, version)` function.

CLE has no event for deprecation or removal, and Ebb leaves out tentative dates. "No matching CLE event" therefore does not mean a component is supported. Use `ebb check-all` for the full verdict. See [the CLE mapping](../../docs/cle.md).

Ebb also publishes these documents as [static files](https://velella.sh/ebb/api/v1/index.json), listed under `components[].cle`.
