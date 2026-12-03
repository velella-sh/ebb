---
title: Lifecycle declaration badges
description: Show your machine-readable lifecycle declaration in a README.
layout: doc
permalink: /declared-badge/
---

A lifecycle badge reports the result of Ebb's latest check of a project's machine-readable declaration. The project still owns its support policy and published dates.

## Badge states

| State | Badge text | Meaning |
| --- | --- | --- |
| Declared | `lifecycle · next end 2027-04-30` or `lifecycle · declared` | The declaration passed validation. If the index records a next declared end date, the badge shows it in YYYY-MM-DD form. |
| Invalid | `lifecycle · declaration invalid` | The declaration failed its last validation. Run the validator on your published declaration to locate the problem. |
| Unknown | `lifecycle · unknown` | Ebb has no verified declaration status to show. |

The SVG uses white text on Ebb's charcoal label and teal, rust, or muted green fills. The state is written in text for light and dark themes. An outlined edge keeps the badge boundary visible on dark backgrounds. The SVG's accessible name includes the full project name.

## Add a badge

Use your package name once Ebb has reviewed your declaration. Link the badge to your own published declaration or support policy so readers can see which releases and phases the dates cover.

For npm use `/badges/declared/npm/<name>.svg`. Keep the scope as a path segment for scoped packages, as in `/badges/declared/npm/@scope/name.svg`.

```markdown
[![Ebb lifecycle declaration](https://velella.sh/ebb/api/v1/badges/declared/npm/@velella/ebb.svg)](https://github.com/velella-sh/ebb/blob/main/lifecycle.json)
```

For PyPI, lowercase the name and replace runs of dots, underscores, and hyphens with a single hyphen. For example, `Example_Package` uses `/badges/declared/pypi/example-package.svg`.

```html
<a href="https://example.org/lifecycle.json">
  <img src="https://velella.sh/ebb/api/v1/badges/declared/pypi/example-package.svg" alt="Lifecycle declaration for example-package">
</a>
```

The same paths ending in `.json` supply data for a [Shields endpoint](https://shields.io/badges/endpoint-badge). For an explicit unknown badge, use `/badges/declared/unknown.svg` or `/badges/declared/unknown.json` under the same API base.

Badges reflect the reviewed index and refresh when the site builds after a review. The crawler checks for changes weekly once enabled. To fix an invalid badge, run `ebb validate` in the project directory, correct the diagnostics, and publish the corrected declaration. See the [validation guide](/validate/) for examples.
