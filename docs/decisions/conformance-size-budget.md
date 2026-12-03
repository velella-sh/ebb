---
title: Packed size budget for conformance
description: The npm tarball size limit after adding the offline conformance suite.
layout: doc
permalink: /decisions/conformance-size-budget/
---

The producer command ships the generated Lifecycle Format schema validator so it can operate offline. The consumer command ships the vector files and Ebb adapter so a clean install can run the same suite as CI. The validator has no imports and the npm package has no runtime dependencies.

With the previous cap of 650,000 bytes, a local Node 24 build measured 649,214 bytes on the schema prerequisite and 669,052 bytes with conformance, an increase of 19,838 bytes. The cap rises to 670,000 bytes. Existing npm artifacts, static API budgets and site data budgets are retained. [Conformance guide](/conformance/)
