---
title: Ebb runtimes
description: Install and run Ebb in a browser, at the edge, with Deno and JSR, or with Bun.
layout: doc
permalink: /runtimes/
---

For Node.js, start with the [quickstart](QUICKSTART.md). The runtime-specific installation, data loading, and limits are below.

## Browser

Ebb runs in modern web browsers with **zero Node.js dependencies**, zero native bindings, and zero runtime polyfills.

All core evaluation logic (`check`, `checkAll`, `rulesFor`, `replacementFor`, `createEbb`) executes entirely client-side.

---

> [!TIP]
> Ebb executes 100% offline in browser contexts with zero runtime dependencies. For optimal bundle size, use `createEbb` with specific ecosystem modules or configure the lightweight static API fetch loader.

---

### Quick Start

#### Installation

:::code-tabs{labels='["npm", "pnpm", "yarn", "bun"]'}
```bash
npm install @velella/ebb
```
```bash
pnpm add @velella/ebb
```
```bash
yarn add @velella/ebb
```
```bash
bun add @velella/ebb
```
:::

#### Usage with Modern Bundlers (Vite, Webpack, esbuild, Rollup)

Bundlers automatically resolve the `"browser"` export condition defined in `package.json`:

```typescript
import { check, replacementFor } from "@velella/ebb";

const result = check("pkg:npm/request", "2.88.2");
console.log(result.status); // "deprecated"

const replacement = replacementFor("pkg:npm/node-sass", "9.0.0");
console.log(replacement); // "pkg:npm/sass"
```

---

### Data Loading Strategies

Ebb supports two data strategies in browser environments:

#### 1. Bundled In-Memory Data (Default, 100% Offline)

By default, the browser entry point bundles lifecycle data in-memory:

- **Works Synchronously:** Synchronous `check()` calls work immediately without awaiting any network request.
- **Works Completely Offline:** Zero network requests are made.
- **In-memory lookups:** The bundled entry point includes the full lifecycle dataset.

#### 2. Static API Fetch Loader (Ultra-Lightweight Bundle)

To omit bundled data from the initial client build, configure Ebb to load lifecycle rules on demand over HTTP from the [Ebb Static API](/static-api/):

<!-- example: network loads rules from the static API -->
```typescript
import { check, createFetchLoader, setDataLoader, preload } from "@velella/ebb/browser";

// Configure fetch loader using official CDN or self-hosted API
setDataLoader(createFetchLoader({
  baseUrl: "https://velella.sh/ebb/api/v1",
}));

// Preload specific ecosystem(s) before evaluating
await preload(["npm"]);

// Synchronous check works once ecosystem data is loaded
const result = check("pkg:npm/request", "2.88.2");
```

#### 3. Scoped Instances (`createEbb`)

When your web app only inspects specific ecosystems (e.g. npm packages), bundle only the data for those ecosystems:

```typescript
import { createEbb } from "@velella/ebb/create";
import npmData from "@velella/ebb/data/npm";

const ebb = createEbb({ ecosystems: [npmData] });
const result = ebb.check("pkg:npm/request", "2.88.2");
```

Measure the size of the generated client bundle after tree-shaking and compression. The [benchmark page](https://velella.sh/ebb/benchmarks/) records separate Node.js package measurements.

### Supported Browsers

Ebb is continuously tested against:

- **Chromium** (Google Chrome, Microsoft Edge, Brave, Opera)
- **Firefox**
- **WebKit** (Apple Safari, iOS Safari)

Browser tests run automatically in CI using Playwright.

## Edge and Workers

Ebb is fully supported in serverless Edge runtimes, including **Cloudflare Workers (`workerd`)**, **Vercel Edge Functions (`edge-light`)**, Fastly Compute, and Deno Deploy.

---

### Why Ebb Works at the Edge

Edge runtimes execute code in V8 isolates without access to standard Node.js APIs like `node:fs` or `node:child_process`.

Ebb is architected for edge runtimes:
- **Zero Node Dependencies:** Core evaluation (`check`, `checkAll`, `replacementFor`, `rulesFor`) has zero platform dependencies.
- **Dedicated Export Conditions:** `package.json` maps `"workerd"`, `"worker"`, and `"edge-light"` conditions to `./dist/src/browser.js`.

---

### Edge Handlers

:::code-tabs{labels='["Cloudflare Workers", "Vercel Edge Functions"]'}
```typescript
// Cloudflare Worker (wrangler.jsonc)
import { check, checkAll } from "@velella/ebb";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const purl = url.searchParams.get("purl") ?? "pkg:npm/request";
    const version = url.searchParams.get("version") ?? "2.88.2";

    const result = check(purl, version);
    return Response.json(result);
  },
};
```
```typescript
// Vercel Edge Function (api/check.ts)
import { check } from "@velella/ebb";

export const config = {
  runtime: "edge",
};

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const purl = url.searchParams.get("purl")!;
  const version = url.searchParams.get("version")!;

  return Response.json(check(purl, version));
}
```
:::

---

### Deployment size

Check the compiled function size against your platform limits. The [benchmark page](https://velella.sh/ebb/benchmarks/) links the separate npm package budget.

### Continuous Testing in CI

Edge compatibility is tested in CI under Cloudflare's native `workerd` runtime using Miniflare (`tests/edge/edge.test.ts`). These tests verify initialization and lifecycle evaluation.

## Deno and JSR

Ebb runs in [Deno](https://deno.com) natively and is published to [JSR](https://jsr.io/@velella/ebb) as `@velella/ebb`.

It has **zero runtime dependencies** and works with Deno's native TypeScript support, modern ES modules, and Node compatibility layer.

---

> [!TIP]
> Ebb is published to both npm and JSR (`@velella/ebb`) with first-class TypeScript types and zero runtime dependencies.

> [!NOTE]
> In JSR version 0.2.0, lifecycle checks through the root import fail because the bundled data loader expects files on disk. Use `jsr:@velella/ebb@0.2.0/browser` for offline checks or `npm:@velella/ebb@0.2.0` for the root API.

---

### Quick Start

#### Installation & Import

:::code-tabs{labels='["JSR (offline)", "npm (root API)"]'}
```bash
# Add Ebb from JSR
deno add jsr:@velella/ebb@0.2.0
```
<!-- example: illustrative uses the Deno npm: loader -->
```typescript
// Direct ESM import without prior install
import { check } from "npm:@velella/ebb";

const result = check("pkg:npm/request", "2.88.2");
console.log(result.status); // "deprecated"
```
:::

#### Basic Usage

After adding Ebb from JSR, use the browser entry point to evaluate package lifecycles:

```typescript
import { check, checkAll, replacementFor } from "@velella/ebb/browser";

// Single component check
const result = check("pkg:npm/left-pad", "1.3.0");
console.log(result.status); // "deprecated"

// Replacement lookup
const replacement = replacementFor("pkg:npm/node-sass", "9.0.0");
console.log(replacement); // "pkg:npm/sass"

// Batch evaluation
const batch = checkAll([
  { purl: "pkg:npm/left-pad", version: "1.3.0" },
  { purl: "pkg:npm/react", version: "18.2.0" },
]);
console.log(batch.summary);
```

Run this example with zero permissions:

:::terminal
$ deno run main.ts
:::

---

### Running Fully Offline with Zero Permissions

If your Deno environment runs with strict permissions (zero `--allow-read` or sandboxed workers), import from `@velella/ebb/browser` which uses in-memory bundled data:

<!-- example: illustrative uses the Deno JSR loader -->
```typescript
import { check } from "jsr:@velella/ebb@0.2.0/browser";

// Zero permissions required (--allow-read NOT needed)
const result = check("pkg:npm/left-pad", "1.3.0");
console.log(result.status); // "deprecated"
```

---

### Running the Ebb CLI under Deno

You can run the Ebb CLI directly using `deno run`:

:::terminal
$ deno run --allow-read --allow-env npm:@velella/ebb check pkg\:npm/left-pad@1.3.0
:::

---

### Testing with Deno

Ebb maintains automated CI tests verifying Deno compatibility across all public APIs and CLI workflows.

## Bun

Ebb runs natively in [Bun](https://bun.sh) with **zero runtime dependencies** and full feature parity with Node.js.

All APIs (`check`, `checkAll`, `rulesFor`, `replacementFor`, `createEbb`), CLI commands, and batch operations execute with ultra-fast startup times.

---

> [!TIP]
Ebb has zero runtime dependencies. The published [benchmark measurements](https://velella.sh/ebb/benchmarks/) cover Node.js.

---

### Quick Start

#### Installation

:::terminal
$ bun add @velella/ebb
:::

#### Basic Usage

Create an `index.ts` file:

```typescript
import { check, checkAll, replacementFor } from "@velella/ebb";

// Single component check
const result = check("pkg:npm/left-pad", "1.3.0");
console.log(result.status); // "deprecated"

// Replacement lookup
const replacement = replacementFor("pkg:npm/node-sass", "9.0.0");
console.log(replacement); // "pkg:npm/sass"

// Batch evaluation
const batch = checkAll([
  { purl: "pkg:npm/left-pad", version: "1.3.0" },
  { purl: "pkg:npm/react", version: "18.2.0" },
]);
console.log(batch.summary);
```

Run with Bun:

:::terminal
$ bun run index.ts
:::

---

### Running the CLI with `bunx`

Run the Ebb CLI instantly with `bunx` without installing:

<!-- example: exit 1 -->
:::terminal
$ bunx @velella/ebb check pkg\:npm/left-pad@1.3.0
:::

---

### Performance in Bun

Bun startup and throughput can be measured with your own dependency set and deployment environment.
