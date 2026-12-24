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

The MCP Registry and JSR rows were checked on 25 December 2026. Other rows retain their earlier observations. Recheck each row at every software release. Record a submission or release date only after it happens, and link to the resulting listing or pull request when one exists.

| Place | URL | Submitted or released on | State |
| --- | --- | --- | --- |
| GitHub repository | [Ebb on GitHub](https://github.com/velella-sh/ebb) | 2026-12-03 | The About text and homepage match this kit. The repository displays a [custom Ebb social preview](https://repository-images.githubusercontent.com/1450650180/ed7ae624-3152-4700-9391-1b71560b5035) and includes both `mcp` and `mcp-server` topics. |
| npm | [`@velella/ebb`](https://www.npmjs.com/package/@velella/ebb) | 2026-12-07 | Version 0.2.2 is live with the kit description, MCP keywords and a readable README. [npm listing check](https://github.com/velella-sh/ebb/issues/578#issuecomment-7480291278) |
| Official MCP Registry | [`io.github.velella-sh/ebb` 0.3.0](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.velella-sh%2Febb/versions/0.3.0) | 2026-12-24 | Published by the [publish workflow](https://github.com/velella-sh/ebb/actions/runs/51667583094), which verified the namespace through GitHub OIDC. Each stable release now submits its [server manifest](https://github.com/velella-sh/ebb/blob/main/server.json). |
| Glama | [![Ebb on Glama](https://glama.ai/mcp/servers/velella-sh/ebb/badges/score.svg)](https://glama.ai/mcp/servers/velella-sh/ebb) | 2026-12-25 | Listed. Browse the server and its score on Glama. |
| Awesome MCP Servers | [Pull request 24743](https://github.com/punkpeye/awesome-mcp-servers/pull/24743) | 2026-12-25 | Waiting for review. The request adds Ebb under Developer Tools with its [Glama listing](https://glama.ai/mcp/servers/velella-sh/ebb). The listing has no deployable release yet, so Glama shows no security or quality score. |
| Awesome Software Supply Chain Security | [Dependency intelligence](https://github.com/bureado/awesome-software-supply-chain-security#dependency-intelligence) | — | Submission deferred by the [maintainer decision](https://github.com/velella-sh/ebb/issues/581#issuecomment-7371829986). |
| Awesome SBOM | [Tools](https://github.com/awesomeSBOM/awesome-sbom#tools-and-classification) | — | Submission deferred by the [maintainer decision](https://github.com/velella-sh/ebb/issues/581#issuecomment-7371829986). |
| GitHub Marketplace | [Ebb GitHub Action](https://github.com/velella-sh/ebb/tree/main/action) | — | The Action has a name, description and branding. The owner publishes it in the GitHub web interface: edit the latest release, select **Publish this Action to the GitHub Marketplace**, accept the terms and save. Do not rename the Action after that. |
| JSR | [`@velella/ebb`](https://jsr.io/@velella/ebb) | 2026-12-23 | [Version 0.3.0](https://jsr.io/@velella/ebb@0.3.0) is live with `/mcp` and `/sbom`, and the [Deno guide](https://velella.sh/ebb/runtimes/#deno-and-jsr) links it. Module documentation for every entry point ships with the next release. The package description and runtime compatibility are owner settings on JSR and are not set. |
| deps.dev | [npm 0.2.2 index entry](https://deps.dev/npm/@velella%2Febb/0.2.2) · [API record](https://api.deps.dev/v3/systems/npm/packages/%40velella%2Febb/versions/0.2.2) | — | Automatically indexed. The API reports MIT, the GitHub source repository and the Ebb homepage. |
| jsDelivr | [npm package index](https://www.jsdelivr.com/package/npm/@velella/ebb) · [0.2.2 manifest](https://cdn.jsdelivr.net/npm/@velella/ebb@0.2.2/package.json) | — | Automatically indexed. The mirrored manifest has the release description, MIT license and GitHub source repository. |
| UNPKG | [0.2.2 manifest](https://unpkg.com/@velella/ebb@0.2.2/package.json) | — | Automatically mirrored. The manifest has the release description, MIT license and GitHub source repository. |
| Socket | [0.2.2 overview](https://socket.dev/npm/package/@velella/ebb/overview/0.2.2) · [License details](https://socket.dev/npm/package/@velella/ebb/license/0.2.2) | — | Automatically indexed. The overview shows the release description and GitHub source link. License details show MIT for the package metadata and CC BY 4.0 for `LICENSE-DATA`. |
| Libraries.io | [npm package index](https://libraries.io/npm/@velella%2Febb) | — | The package page returned HTTP 403 when checked. Its listing remains unverified. |
| Codex, VS Code and Claude stores | — | — | Skipped by project decision. The local stdio server is listed in the vendor-neutral MCP registry. |

Package indexes checked on 2026-12-07. The [published npm manifest](https://registry.npmjs.org/@velella%2Febb/0.2.2) already provides the software license and repository link, so the verified indexes required no manifest changes.

The [JSR package score](https://jsr.io/@velella/ebb/score) was 70% on 25 December 2026, down from 88% for [version 0.2.2](https://github.com/velella-sh/ebb/issues/583). Check the score again after each publication.
