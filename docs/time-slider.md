---
title: Time slider
description: See when each of your packages reaches a published end or goes quiet.
layout: doc
permalink: /time-slider/
tool:
  module: _data/site-records/time-slider.js
  data: [_data/site-records/explorer.json, _data/site-records/lines.idx]
---

:::tool-island{title="Your packages over time" fallback="Run ebb check-all on your project." href="/ebb/products/" privateInputs="true" urlLabel="Example name (rails, angular or django) or shared list"}
No file at hand? Open an example: [Rails](?input=rails), [Angular](?input=angular) or [Django](?input=django). They are small lists we wrote, not a real project.

Choose a CycloneDX or SPDX JSON file, or enter one Package URL per line, such as `pkg:npm/request@2.88.2`. The limits are 5 MiB and 2000 packages. Your browser does all the work: package names are not sent anywhere.

A result offers a **share link** and a **card**. The link holds the listed package URLs and versions in the part of the address after `#`, which a browser does not send to a server. Anyone who has the link can read the list. It opens with the current data, so a later result can differ. A long list gets no link. The card is an SVG image with counts, the date and the data version, and no package names.

**Ended (published)** means a publisher or registry states an end. **Quiet** means a release line has had no recent release. Quiet is not end of life. **No end reached** does not establish that a version is supported.
:::
