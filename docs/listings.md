---
title: Ebb listing kit
description: Project descriptions, brand assets and the status of Ebb's public listings.
layout: doc
permalink: /listings/
---

## Short description

Evidence-backed lifecycle data for packages, runtimes, images and developer tools.

## Project description

Ebb helps developers and scanners check when software is deprecated, reaches end of support, or reaches end of life. Its TypeScript library and command-line tool read lifecycle rules that link to vendor announcements, official release schedules, or package registry notices. Ebb publishes signed data releases separately from the software so consumers can verify the snapshot they use. [Trust and verification](https://velella.sh/ebb/verify/)

## Tags

`end-of-life`, `software-lifecycle`, `dependency-management`, `sbom`, `open-data`

## Listing facts

- Homepage · [velella.sh/ebb](https://velella.sh/ebb/)
- Install · `npm install @velella/ebb`
- Licenses · [MIT software](https://github.com/velella-sh/ebb/blob/main/LICENSE) and [CC BY 4.0 data](https://github.com/velella-sh/ebb/blob/main/LICENSE-DATA)
- Repository · [velella-sh/ebb](https://github.com/velella-sh/ebb)

## Brand assets

- Ebb logo · [Light theme SVG](https://velella.sh/ebb/brand/mark-light.svg) and [dark theme SVG](https://velella.sh/ebb/brand/mark-dark.svg)
- Homepage social card · [PNG](https://velella.sh/ebb/assets/social/index.png)

## Listing status

Last checked 2026-12-03. Recheck each row at every software release. Record a submission or release date only after it happens, and link to the resulting listing or pull request when one exists.

| Place | URL | Submitted or released on | State |
| --- | --- | --- | --- |
| GitHub repository | [Ebb on GitHub](https://github.com/velella-sh/ebb) | 2026-12-03 | The About text and homepage match this kit. The repository displays a [custom Ebb social preview](https://repository-images.githubusercontent.com/1450650180/ed7ae624-3152-4700-9391-1b71560b5035) and includes both `mcp` and `mcp-server` topics. |
| npm | [`@velella/ebb`](https://www.npmjs.com/package/@velella/ebb) | 2026-11-14 | Version 0.2.0 is live. The current source has the kit description, MCP keywords and an updated README. Verify the npm page after the next release. |
| Official MCP Registry | [Registry search](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.velella-sh%2Febb) | — | Pending. The current npm release does not provide `ebb mcp`. Publish a working package with the manifest, verify the namespace and submit the server. |
| Awesome MCP Servers | [Developer Tools](https://github.com/punkpeye/awesome-mcp-servers#developer-tools) | — | Pending the MCP Registry listing. The list also requires a [Glama listing backlink](https://github.com/punkpeye/awesome-mcp-servers/blob/main/CONTRIBUTING.md). |
| Awesome Software Supply Chain Security | [Dependency intelligence](https://github.com/bureado/awesome-software-supply-chain-security#dependency-intelligence) | — | Submission deferred by the [maintainer decision](https://github.com/velella-sh/ebb/issues/581#issuecomment-7371829986). |
| Awesome SBOM | [Tools](https://github.com/awesomeSBOM/awesome-sbom#tools-and-classification) | — | Submission deferred by the [maintainer decision](https://github.com/velella-sh/ebb/issues/581#issuecomment-7371829986). |
| GitHub Marketplace | [Ebb GitHub Action](https://github.com/velella-sh/ebb/tree/main/action) | — | The Action has a name, description and branding. Marketplace publication requires a release and the Marketplace terms. |
| JSR | [`@velella/ebb`](https://jsr.io/@velella/ebb) | 2026-11-14 | Version 0.2.0 is live. Use [the Deno guide](https://velella.sh/ebb/runtimes/#deno-and-jsr) for the working browser entry point. Recheck the root entry point after the next release. |
| deps.dev | [npm package index](https://deps.dev/npm/@velella%2Febb) | — | Automatically indexed. The index reports the MIT license and GitHub source repository for npm 0.2.0. |
| jsDelivr | [npm package index](https://www.jsdelivr.com/package/npm/@velella/ebb) | — | Automatically indexed. The mirrored npm 0.2.0 package records the MIT license and GitHub source repository. |
| Libraries.io and Socket | [Libraries.io](https://libraries.io/npm/@velella%2Febb), [Socket](https://socket.dev/npm/package/@velella/ebb) | — | Package pages returned HTTP 403 during the check. Their listings remain unverified. |
| Codex, VS Code and Claude stores | — | — | Skipped by project decision. The vendor-neutral MCP registry is the planned destination for the local stdio server. |

The [JSR package score](https://jsr.io/@velella/ebb/score) was 76. README examples, type checking and provenance are present. JSR reports gaps in the package description, runtime metadata and entry point documentation. The npm package already provides license and repository metadata, so the two verified aggregators required no changes.
