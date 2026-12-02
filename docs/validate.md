---
title: Validate lifecycle declarations and rule documents
description: Check the Lifecycle Format locally or in GitHub Actions.
layout: doc
permalink: /validate/
---

Run Ebb in the project directory or pass a declaration, project directory, or registry document. The validator reads local files and checks their structure and contents without fetching any source URLs.

```bash
ebb validate
ebb validate lifecycle.json --kind declaration --format json
ebb validate registry.json --kind document --format github
```

Discovery checks `lifecycle.json`, then the declarations in `package.json` and `pyproject.toml`. When more than one declaration exists, each must be valid and their normalized contents must agree. To check a specific declaration, pass its file or its manifest.

For Python, use `[tool.lifecycle]` and `[[tool.lifecycle.lines]]` with bare keys and single-line quoted strings, booleans, and inline tables. Keep the package name in `[project].name`. The [maintainer declaration guide](/lifecycle-file/) shows each supported form.

## Output and exit codes

| Format | Output |
| --- | --- |
| `text` (default) | A success message or diagnostics with the file, line, requirement ID, and JSON pointer. |
| `json` | An object with `valid`, `file`, and `diagnostics`. Each diagnostic has an `id`, `pointer`, `message`, `file`, and `line`. |
| `github` | GitHub workflow error annotations with a file and line. |

For a field missing from the source, the line points to the enclosing object. An empty JSON pointer identifies the document root.

| Code | Meaning |
| --- | --- |
| `0` | Validation succeeded. |
| `1` | The document is invalid or the project has no declaration. |
| `2` | The arguments are invalid or the requested input cannot be opened. |

## Run before committing

Add this command to a local pre-commit hook in a project that declares its lifecycle.

```bash
ebb validate lifecycle.json
```

## Run on pull requests

```yaml
name: Validate lifecycle
on: pull_request
permissions:
  contents: read
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: "22"
      - uses: velella-sh/ebb/validate@v0.2.3
        with:
          path: lifecycle.json
```

Omit `path` to discover the declaration. The Action runs the exact Ebb package version recorded at its Git ref, and a release tag must match the package version.

## Fix a diagnostic

| Requirement | What to check |
| --- | --- |
| `ELF-DECLARATION-01` | Use the canonical declaration schema and an unversioned PURL without qualifiers or a subpath. Check top-level fields and use an HTTPS policy URL without credentials. |
| `ELF-DECLARATION-02` | Give each line a milestone and a canonical VERS range that fits the component. Use the same version ordering across lines and avoid overlap. Put releases in their ranges and order real dates from release through end of life. Same-day boundaries are allowed. |
| `ELF-DECLARATION-03` | Write a support milestone as a day string or an object containing precisely `date` and `planned: true`. |
| `ELF-DECLARATION-04` | Fix malformed JSON or unsupported manifest syntax, check the manifest's package name, and omit the schema and component from embedded forms. A referenced JSON file must stay inside the package and declare the same component. |
| `ELF-DECLARATION-05` | Provide a declaration, add the referenced file to the package, or reconcile conflicting declarations. |
| `ELF-DECLARATION-06` | Use an HTTPS CLE link without credentials and omit `lines` when using `cle`. |
| `ELF-DIST-01` | Fix the JSON or registry envelope. Check `schemaVersion`, `ecosystem`, and the `rules` array. |
| `ELF-RULE-01` | Fix the indicated rule field to match the rule schema. |
| `ELF-RULE-02` | Check rule identity and ecosystem, the PURL and VERS range, and the reported rule-level constraints. |
| `ELF-EVENT-01` | Use a real deadline and avoid describing a future event as completed. |
| `ELF-EVENT-02` | Check the event's deadline or severity against the rule schema. |
| `ELF-EVIDENCE-01` | Supply authoritative sources with valid HTTPS URLs and correct review dates and provenance. |
