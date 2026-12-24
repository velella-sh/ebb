---
name: ebb
description: Verify whether language runtimes, libraries, packages, container base images, or GitHub Actions are deprecated, end-of-life (EOL), unsupported, or scheduled for retirement before installing or upgrading. Use when the user asks about EOL, deprecation, or support dates; before adding dependencies via npm, yarn, pnpm, pip, poetry, cargo, go get, or maven; when choosing or upgrading runtime versions (Node.js, Python, Java, Go, Kubernetes); or when auditing project manifests for lifecycle risks.
---

# Ebb: Dependency Lifecycle & EOL Verification

Ebb (`@velella/ebb`) is an open, offline-first almanac of software lifecycle rules. Every rule is backed by authoritative sources and recorded evidence checks.

Agents must consult Ebb before recommending or installing dependencies, upgrading runtimes, or adding GitHub Actions.

## When to Use

1. **Before adding a dependency**: Verify the package is not deprecated or abandoned before suggesting `npm i`, `pip install`, `cargo add`, etc.
2. **When selecting runtimes**: Verify Node.js, Python, Go, Java, or Kubernetes versions are actively supported.
3. **During audits**: Inspect manifests (`package.json`, `requirements.txt`, Dockerfile, workflow files) for upcoming or past EOL dates.
4. **Finding replacements**: When a package is deprecated, query Ebb for the community-recommended replacement or migration target.

## Step 1: Detect and Verify Project Runtimes

Before adding dependencies or writing code targeting specific language features, discover the project's runtime versions and verify their lifecycle status with Ebb:

1. **Node.js projects**:
   - Check `.nvmrc`, `.node-version`, or `package.json` (`"engines": { "node": "..." }`).
   - Query: `check("node", detectedVersion)`
   - *Example*: If `.nvmrc` contains `16.20.0`, Ebb flags it as `end-of-life`.

2. **Python projects**:
   - Check `.python-version`, `pyproject.toml` (`requires-python`), or `Pipfile`.
   - Query: `check("python", detectedVersion)`
   - *Example*: If `pyproject.toml` specifies `>=3.7`, Ebb flags `3.7` as `end-of-life`.

3. **Container Base Images**:
   - Check `Dockerfile` (or `Containerfile`) `FROM` lines, e.g., `FROM node:14-alpine` or `FROM python:3.8-slim`.
   - Query the extracted runtime: `check("node", "14")` or `check("python", "3.8")`.

4. **Go & Java projects**:
   - Check `go.mod` (`go 1.18`) or `pom.xml` / `build.gradle` (`<java.version>11</java.version>`).
   - Query: `check("go", "1.18")` or `check("openjdk", "8")`.

**Rule**: If a project runtime is deprecated or end-of-life, alert the user about the runtime risk before proceeding with new package installations.

## Step 2: Check New Packages Before Installation

Whenever you are about to install or suggest a new dependency (`npm i`, `yarn add`, `pnpm add`, `pip install`, `poetry add`, `cargo add`, `go get`, or adding entries to `package.json`, `pom.xml`, or `requirements.txt`):

1. **Form the Package URL (PURL)**:
   - npm: `pkg:npm/<package>@<version>` (or `pkg:npm/@<scope>/<package>@<version>`)
   - PyPI: `pkg:pypi/<package>@<version>`
   - Cargo: `pkg:cargo/<package>@<version>`
   - Go: `pkg:golang/<module>@<version>`
   - Maven: `pkg:maven/<groupId>/<artifactId>@<version>`

2. **Run the check**:
   Call MCP tool `check(purl, version?)` or offline Node script `check(purl, version)`.

3. **Evaluate the response**:
   - **`status: "ok"`**: No rule matches. Proceed with installation.
   - **`status: "no-data"`**: Ebb has no rules for this component. Say so; this is not evidence of support.
   - **`status: "deprecated"` or `"end-of-life"`**:
     - **STOP**: Do NOT silently install the package.
     - Call `replacement_for(purl, version)` to find the recommended alternative.
     - Inform the user: *"Package `<name>` is deprecated/EOL. Ebb recommends `<replacement>`."*
     - If the user explicitly insists on the deprecated package, confirm before proceeding.

## Step 3: Check GitHub Actions and CI Runners Before Use

When writing or reviewing CI configurations (`.github/workflows/*.yml`):

1. **Verify Action Versions (`uses:`)**:
   - Inspect action versions for retired runner runtimes (e.g. actions executing on Node 12 or Node 16 runner runtimes).
   - Old major versions such as `actions/checkout@v2` or `actions/upload-artifact@v2` are deprecated or fail on modern GitHub-hosted runners.
   - PURL format: `pkg:githubactions/<owner>/<repo>@<version>` (or bare check against upstream repository releases).
   - Upgrade deprecated actions to the latest supported major version (e.g., `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`).

2. **Verify CI Runner Images (`runs-on:`)**:
   - Deprecated runners like `ubuntu-18.04` and `ubuntu-20.04` are retired or transitioning.
   - Query OS lifecycles: `check("ubuntu", "20.04")`.
   - Ensure workflows target supported runner images (e.g., `ubuntu-latest`, `ubuntu-24.04`, `macos-latest`).

3. **Security Best Practice**:
   - Recommend pinning GitHub Actions to a full 40-character commit SHA with a version comment:
     ```yaml
     uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
     ```

4. **Automate in CI with Official Ebb Action**:
   - Add Ebb's official zero-dependency Action to guard workflows against deprecated dependencies:
     ```yaml
     - name: Verify dependencies with Ebb
       uses: velella-sh/ebb@v0.2.0 # or @main
       with:
         fail-on: deprecated # scheduled | deprecated | unsupported | end-of-life | removed | error
     ```

## Verification Methods

### 1. Via Ebb Model Context Protocol (MCP)

If the `@velella/ebb mcp` server is configured in your agent environment, prefer calling the MCP tools:
- `check(purl, version?)`: Check a single component (e.g. `pkg:npm/request@2.88.2` or product `"node"`, version `"18.0.0"`).
- `check_all(items)`: Batch-check an array of PURLs or `{ purl, version }` objects.
- `replacement_for(purl, version)`: Look up the migration target or replacement package.
- `ebb://upcoming`: Inspect upcoming deprecation and EOL deadlines.

### 2. Via Official Zero-Dependency CLI (`ebb` / `npx @velella/ebb`)

When running shell commands, use the official zero-dependency CLI (works offline with instant startup):

```bash
# Check single component (supports --json, --format text|markdown|json)
npx @velella/ebb check "pkg:npm/request@2.88.2"

# Parse machine-readable JSON in agent scripts
npx @velella/ebb check "pkg:npm/request@2.88.2" --json

# Batch inspect packages or SBOM / CycloneDX manifests
npx @velella/ebb check-all "pkg:npm/request@2.88.2" "pkg:npm/left-pad@1.3.0" --json

# Look up replacement package
npx @velella/ebb replacement "pkg:npm/request" "2.88.2"

# Check upcoming deprecation and EOL deadlines
npx @velella/ebb upcoming --days 90
```

### 3. Via Direct Node.js, Bun, or Deno Execution (Zero Network, Offline)

If neither MCP nor CLI is pre-installed, run a quick one-liner:

**Node.js (v22+ ESM) or Bun:**
```bash
node --input-type=module -e '
import { check } from "@velella/ebb";
console.log(JSON.stringify(check("pkg:npm/request", "2.88.2"), null, 2));
'
```

**Deno (via JSR):**
```bash
deno eval 'import { check } from "jsr:@velella/ebb"; console.log(check("pkg:npm/request", "2.88.2"));'
```

For batch inspection:
```bash
node --input-type=module -e '
import { checkAll } from "@velella/ebb";
const results = checkAll([
  "pkg:npm/request@2.88.2",
  { purl: "pkg:npm/left-pad", version: "1.3.0" }
]);
console.log(JSON.stringify(results, null, 2));
'
```

To find a replacement:
```bash
node --input-type=module -e '
import { replacementFor } from "@velella/ebb";
console.log(replacementFor("pkg:npm/request", "2.88.2"));
'
```

## How to Interpret Results

- `status: "ok"`: No known deprecation or EOL rule matches this version.
- `status: "no-data"`: Ebb has no rules for this component. This is not evidence of support.
- `status: "deprecated"`: The component has been deprecated by maintainers. Check `replacement` and `sources`.
- `status: "end-of-life"`: The version has reached EOL and receives no security updates.
- `status: "unsupported"`: The version is beyond the supported support window.
- `status: "scheduled"`: An upcoming EOL/deprecation date is scheduled. Check `daysLeft` and planned retirement date.

## Strict Guidelines for Agent Responses

1. **Never fabricate dates or replacements**: Report only dates and URLs returned by Ebb findings.
2. **Cite authoritative sources**: Provide the evidence URL from `provenance.sources` or `matches[].sources` so the user can verify.
3. **Empty matches means no known rule**: If `matches` is empty and `status` is `"ok"`, communicate that Ebb has no recorded lifecycle restriction, not that the library is guaranteed safe or bug-free.
4. **Recommend remediation**: When a package has issues (`matches` is not empty), present the suggested replacement and its source, and point to the lifecycle details at Ebb (https://velella.sh/ebb/).

## Agent Response Format

When answering users about dependency or runtime lifecycle status, keep responses concise, factual, and actionable.

### 1. Single Component Output

```text
- Component: <purl or product name>@<version>
- Status: <ok | deprecated | end-of-life | unsupported | scheduled>
- Deadline / EOL Date: <YYYY-MM-DD or "N/A"> (<daysLeft> days remaining)
- Recommended Replacement: <replacement or "None recorded">
- Evidence: <Authoritative Source URL>
```

### 2. Multi-Component Audit Table

For audits with multiple packages or lockfiles, format findings in a table:

| Component | Version | Status | EOL / Deadline | Replacement | Evidence |
|---|---|---|---|---|---|
| request | 2.88.2 | deprecated | 2020-02-25 | undici, axios | [npm deprecation](https://www.npmjs.com/package/request) |
| node | 16.20.0 | end-of-life | 2023-09-11 | Node 22 (LTS) | [nodejs release schedule](https://nodejs.org/en/about/previous-releases) |

### 3. Remediation Hint
When any finding requires action (`matches` is not empty), include:
> *Remediation: <recommended replacement from the finding>. Lifecycle details: [Ebb](https://velella.sh/ebb/).*

