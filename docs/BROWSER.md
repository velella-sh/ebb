---
title: Running Ebb in the Browser
description: Zero-dependency client-side software lifecycle evaluation in modern web browsers.
layout: doc
permalink: /browser/
---

# Running Ebb in the Browser

Ebb runs in modern web browsers with **zero Node.js dependencies**, zero native bindings, and zero runtime polyfills.

All core evaluation logic (`check`, `checkAll`, `rulesFor`, `replacementFor`, `createEbb`) executes entirely client-side.

---

> [!TIP]
> Ebb executes 100% offline in browser contexts with zero runtime dependencies. For optimal bundle size, use `createEbb` with specific ecosystem modules or configure the lightweight static API fetch loader.

---

## Quick Start

### Installation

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

### Usage with Modern Bundlers (Vite, Webpack, esbuild, Rollup)

Bundlers automatically resolve the `"browser"` export condition defined in `package.json`:

```typescript
import { check, replacementFor } from "@velella/ebb";

const result = check("pkg:npm/request", "2.88.2");
console.log(result.status); // "deprecated"

const replacement = replacementFor("pkg:npm/node-sass", "9.0.0");
console.log(replacement); // "pkg:npm/sass"
```

---

## Data Loading Strategies

Ebb supports two data strategies in browser environments:

### 1. Bundled In-Memory Data (Default, 100% Offline)

By default, the browser entry point bundles lifecycle data in-memory:

- **Works Synchronously:** Synchronous `check()` calls work immediately without awaiting any network request.
- **Works Completely Offline:** Zero network requests are made.
- **In-memory lookups:** The bundled entry point includes the full lifecycle dataset.

### 2. Static API Fetch Loader (Ultra-Lightweight Bundle)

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

### 3. Scoped Instances (`createEbb`)

When your web app only inspects specific ecosystems (e.g. npm packages), bundle only the data for those ecosystems:

```typescript
import { createEbb } from "@velella/ebb/create";
import npmData from "@velella/ebb/data/npm";

const ebb = createEbb({ ecosystems: [npmData] });
const result = ebb.check("pkg:npm/request", "2.88.2");
```

Measure the size of the generated client bundle after tree-shaking and compression. The [benchmark page](https://velella.sh/ebb/benchmarks/) records separate Node.js package measurements.

## Supported Browsers

Ebb is continuously tested against:

- **Chromium** (Google Chrome, Microsoft Edge, Brave, Opera)
- **Firefox**
- **WebKit** (Apple Safari, iOS Safari)

Browser tests run automatically in CI using Playwright.
