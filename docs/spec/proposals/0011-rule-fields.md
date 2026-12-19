---
title: Optional lifecycle rule fields
description: Publish release line dates, precision, usage scope and calendar revisions.
layout: doc
permalink: /spec/proposals/0011-rule-fields/
---

## Motivation

The former [ELF-RULE-05](https://velella.sh/ebb/spec/rule/#elf-rule-05) permitted ignoring unknown extensions. Readers could consequently disagree about the date or include source-only matches.

## Specification text

Adopt the five optional rows in [ELF-RULE-01](https://velella.sh/ebb/spec/rule/#elf-rule-01) and the precedence and PURL derivation wording in ELF-RULE-05. Keep CLE-specific export metadata in its own extension.

## Compatibility

All previously valid rules remain accepted. Closed validators need the new schema before reading dual-written records. Retain legacy copies through 0.2.6 and remove the duplicates in 0.2.7. The extension-fields vectors cover minor-line selection, source exclusion and month precision.

## Decision

Accepted as additive by the specification maintainer on 2026-12-19 UTC. Optional fields preserve existing claims and make their interpretation portable. [Change issue and decision](https://github.com/velella-sh/ebb/issues/2346#issuecomment-7868601946)
