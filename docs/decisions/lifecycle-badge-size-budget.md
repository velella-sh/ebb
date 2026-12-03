---
title: Packed size budget for the lifecycle badge
description: The npm tarball size limit after adding the lifecycle declaration badge to the README.
layout: doc
permalink: /decisions/lifecycle-badge-size-budget/
---

The npm tarball includes the README, so publishing the lifecycle declaration badge adds to its packed size. A local Node 22 build with the badge measured 695,032 bytes against the previous 695,000-byte cap.

Set the cap to 695,100 bytes to cover the README addition. The project maintainer approved the 100-byte increase on 3 December 2026.
