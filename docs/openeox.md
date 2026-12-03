---
title: Experimental OpenEoX
layout: doc
permalink: /openeox/
---

The static API publishes experimental OpenEoX projections against [OpenEoX Core 1.0 Committee Specification Draft 01](https://docs.oasis-open.org/openeox/eox-core/v1.0/csd01/eox-core-v1.0-csd01.html), dated 13 July 2026. Ebb found no newer published Core draft when checked on 2 December 2026. See [OASIS's CSD01 public review](https://groups.oasis-open.org/discussion/invitation-to-comment-on-openeox-core-schema-v10-csd01-30-day-public-review-ends-13-august-2026-1).

The [static index](https://velella.sh/ebb/api/v1/index.json) lists an `openeox` path and digest for each component with projected milestones. For example, see [Node.js](https://velella.sh/ebb/api/v1/openeox/generic/nodejs.json). The Ebb envelope labels the document as experimental and records the draft version and date. Each `records` entry carries the exact Ebb `vers` scope and a `core` object using the OASIS fields.

The export preserves the date and range when a reviewed publisher policy establishes that all support ends or the security commitment ends. Generic support or the transition out of active support does not by itself establish the end of security support. Maintainers can use reviewed evidence with `x-openeox.vendorSupportEnd` or `x-openeox.securitySupportEnd` to identify the relevant boundary. The export currently recognizes those policies for Node.js, PHP and Laravel. An absent or disputed required milestone appears as `tba`, and incompatible dates for one range omit the record. The original source, recommendation, severity and rule identity remain in Ebb's main component document. See [the full mapping](spec/1.0/mapping.md).
