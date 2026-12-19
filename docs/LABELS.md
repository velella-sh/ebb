---
title: Lifecycle Labels
description: Authoritative vocabulary and states for software lifecycle rules.
layout: doc
permalink: /labels/
---

# GitHub Issue Labels

Ebb uses structured labels to categorize and route work efficiently for human maintainers and autonomous agents.

## Types

- `type:epic`: Groups the tasks of one major roadmap epic.
- `type:task`: One small change, implemented in exactly one pull request.

## Priority

- `priority:P0`: Highest priority, must be addressed immediately for the milestone.
- `priority:P1`: High priority for the current milestone.
- `priority:P2`: Normal priority backlog work.

## Lanes

- `lane:free-agent`: Self-contained task suitable for any contributor or autonomous agent without specialized domain context.
- `lane:strong-agent`: Requires advanced reasoning, architectural consistency, or detailed evidence verification.
- `lane:maintainer`: Actions restricted to core maintainers (e.g. credential provisioning, upstream publishing).

## Sizes

- `size:XS`: Very small change (e.g. documentation typo, single rule correction).
- `size:S`: Small change taking a few hours.
- `size:M`: Medium change affecting multiple modules or tests.

## Areas

- `area:core`: Core evaluation engine (`src/check.ts`, `src/check-all.ts`, `src/rules-for.ts`).
- `area:standards`: Package URL (purl) and VERS specification conformance.
- `area:data`: Rule registries, schemas, and static data bundles (`registry/`, `data/`).
- `area:agent`: Agent tools, Model Context Protocol (MCP) server, and skills.
- `area:release`: Packaging, size budgets, CI workflows, and publishing.
- `area:docs`: Documentation, guides, and specifications (`docs/`).
- `area:integration`: External integrations and consumer contracts.

## Repository autopilot

- `new-product` identifies a new product form. Both product and correction forms receive `area:data`, as do declared lifecycle requests.
- `spec` identifies specification proposals and pairs with `area:standards`.
- `waiting-on-author` means a maintainer needs information from the author. Remove it when the next step belongs to the project.

On opening, the bot reads form headings and labels. On pull requests it maps changed paths to areas. It adds missing labels, leaves existing ones in place and posts a first reply on human issues and outside pull requests. Registry changes can qualify for automatic review. Task replies explain how to claim work. Other requests go to a project owner.

A new issue can close as a duplicate of an older open issue with the same **Rule ID**, **Package URL (purl)** and **Event** pair, or **Failing workflow signature**. Use form headings or individual lines such as `Workflow signature: ci/check E42`. Similar prose never suffices. Maintainer authors, `lane:maintainer` and `priority:P0` are protected from automatic closure.

After 30 inactive days with `waiting-on-author`, the daily check warns before closing. Reply on the issue or PR within seven days to keep it open. Open milestones are exempt from stale handling. When main advances, green auto-merge PRs can receive conflict-free updates. Forks must permit maintainer edits.

The Monday run publishes the previous UTC week's counts as the **weekly-autopilot** artifact. The [initial report](https://github.com/velella-sh/ebb/blob/main/metrics/autopilot/2026-12-07.json) covers the last full week before activation.
