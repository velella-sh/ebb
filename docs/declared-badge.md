# Lifecycle declaration badges

A lifecycle badge reports the result of Ebb's latest check of a project's machine-readable declaration. The project still owns its support policy and published dates.

## Proposed badge states

| State | Badge text | Meaning |
| --- | --- | --- |
| Declared | `lifecycle · next end 2027-04-30` or `lifecycle · declared` | The declaration passed validation. If the index records a next declared end date, the badge shows it in YYYY-MM-DD form. |
| Invalid | `lifecycle · declaration invalid` | The declaration failed its last validation. Run the validator on your published declaration to locate the problem. |
| Unknown | `lifecycle · unknown` | Ebb has no verified declaration status to show. |

The SVG uses white text on Ebb's charcoal label and teal, rust, or muted green fills. The state is written in text for light and dark themes. An outlined edge keeps the badge boundary visible on dark backgrounds. The SVG's accessible name includes the full project name.

## Add a badge after publication

These URL templates are for the planned static API. Replace the example package names with your project's name after it appears in the verified declaration directory. Link the badge to your own published declaration or support policy so readers can see which releases and phases the dates cover.

For npm use `/badges/declared/npm/<name>.svg`. Keep the scope as a path segment for scoped packages, as in `/badges/declared/npm/@scope/name.svg`.

```markdown
[![Lifecycle declaration for @scope/name](https://velella.sh/ebb/api/v1/badges/declared/npm/@scope/name.svg)](https://example.org/lifecycle.json)
```

For PyPI, lowercase the name and replace runs of dots, underscores, and hyphens with a single hyphen. For example, `Example_Package` uses `/badges/declared/pypi/example-package.svg`.

```html
<a href="https://example.org/lifecycle.json">
  <img src="https://velella.sh/ebb/api/v1/badges/declared/pypi/example-package.svg" alt="Lifecycle declaration for example-package">
</a>
```

The same paths ending in `.json` supply data for a [Shields endpoint](https://shields.io/badges/endpoint-badge). For an explicit unknown badge, use `/badges/declared/unknown.svg` or `/badges/declared/unknown.json` under the same API base.

Badge updates follow the weekly crawl and site build. To fix an invalid badge, run `ebb validate` in the project directory, correct the diagnostics, and publish the corrected declaration. See the [validation guide](validate.md) for examples. The next crawl checks the newly published file.
