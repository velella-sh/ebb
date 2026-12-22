---
title: Python compatibility
description: Additive offline contract distinguishing documented Python support from registry-declared installability.
layout: doc
permalink: /spec/python-compatibility/
---

The python-compatibility profile compares documented framework support with registry-declared installation metadata for one exact PyPI release and Python runtime. It extends the [compatibility table format](https://velella.sh/ebb/formats/compat.v1/) without changing `ebb.compat.v1` tables or existing readers. An `ebb.python-compatibility.v1` document validates against the [JSON Schema](https://velella.sh/ebb/api/v1/schemas/python-compatibility.v1.schema.json).

## Units and fields

Dates are UTC calendar days in `YYYY-MM-DD` form. Subject and runtime identities are canonical, versionless Package URLs. Framework subjects use the normalized PyPI identity `pkg:pypi/<name>`, and the generic Python runtime is `pkg:generic/python`. Subject versions, runtime versions and bounds use PEP 440 ordering and `vers:pypi/` ranges.

Every document has `schemaVersion: "ebb.python-compatibility.v1"` and a `query` naming the exact framework release and Python runtime version. `requirements` lists the matching compatibility rows returned by `requirementsOf()`, preserving each row's `kind`, `subjectVers`, `requires`, `source` and optional evidence fields. `documented` and `declared` each report a `status`, a human-readable `reason` and the matching `row` or `null`. `unknowns` records every mode whose evidence cannot answer the query.

## Documented support and declared metadata

Documented rows are positive vendor claims from official release notes or compatibility tables. Declared rows are registry metadata such as PyPI `Requires-Python`. The two kinds stay separate: `Requires-Python` describes whether an installer may install a distribution and does not establish that the project officially supports every Python line it admits. A documented query filters out declared rows first; declared metadata alone leaves the answer `unknown` with an installability-only reason.

The importer reads the official Django installation FAQ, Flask change notes, FastAPI release notes, NumPy release notes and pandas installation and release notes. Django patch rows preserve the FAQ's rule that only the latest micro release of each listed Python line is officially supported. A Python line added in a patch release (for example Python 3.14 in Django 5.2.8) creates a new interval starting at that patch. Flask and FastAPI minimum-version changes similarly start new intervals, and the final interval stops at the next unreleased framework minor so future releases are not inferred. NumPy release notes state an explicit inclusive Python range for each release line. pandas 2.3 lists its supported Python lines and pandas 3.0 states its minimum line. Requires-Python metadata for newer pandas releases stays declared-only when release notes add no positive vendor claim.

Stable runtime versions only are compared for documented support. A prerelease runtime remains `unknown` because stable documentation does not establish support for it. An open lower bound in declared metadata never establishes documented future-runtime support, and every query is answered offline from supplied or bundled public tables.

## Matching semantics and unknowns

A compatibility row applies when the queried subject identity matches, the exact framework version falls inside the row's subject VERS range, and the runtime requirement has an arm for `pkg:generic/python` containing the queried runtime version. Overlapping intervals and aliases are normalized by PURL identity; split intervals and repeated aliases count as one fact. Documented evidence takes precedence in legacy `supports()`; explicit `documented` and `declared` queries inspect their own kind. When equally authoritative claims conflict, the evidence-resolution profile reports `unresolved`; the query APIs return `unknown` rather than collapsing the conflict.

`supported` means matching documented or (for a declared query) declared evidence admits the runtime. `not-supported` means an applicable row's requirement excludes the runtime version. `unknown` means no applicable evidence answered, the mode was filtered, the runtime is a prerelease outside documented support, or only installability metadata exists.

## Example output

<!-- example: output python-compatibility.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.python-compatibility.v1",
  "query": {
    "subject": "pkg:pypi/django",
    "version": "5.2.8",
    "runtime": "pkg:generic/python",
    "runtimeVersion": "3.14"
  },
  "requirements": [
    {
      "subject": "pkg:pypi/django",
      "subjectVers": "vers:pypi/5.0a1|5.0b1|5.0rc1|5.0|5.0.1|5.0.2|5.0.3|5.0.4|5.0.5|5.0.6|5.0.7|5.0.8|5.0.9|5.0.10|5.0.11|5.0.12|5.0.13|5.0.14|5.1a1|5.1b1|5.1rc1|5.1|5.1.1|5.1.2|5.1.3|5.1.4|5.1.5|5.1.6|5.1.7|5.1.8|5.1.9|5.1.10|5.1.11|5.1.12|5.1.13|5.1.14|5.1.15|5.2a1|5.2b1|5.2rc1|5.2|5.2.1|5.2.2|5.2.3|5.2.4|5.2.5|5.2.6|5.2.7|5.2.8|5.2.9|5.2.10|5.2.11|5.2.12|5.2.13|5.2.14|5.2.15|5.2.16|5.2.17|5.2.18|5.2.19",
      "requires": [
        {
          "purl": "pkg:generic/python",
          "vers": "vers:pypi/>=3.10"
        }
      ],
      "kind": "declared",
      "source": {
        "url": "https://pypi.org/pypi/django/json",
        "title": "django PyPI Requires-Python metadata",
        "accessedAt": "2026-11-28"
      }
    },
    {
      "subject": "pkg:pypi/django",
      "subjectVers": "vers:pypi/>=5.2.8|<5.3",
      "requires": [
        {
          "purl": "pkg:generic/python",
          "vers": "vers:pypi/>=3.10|<3.15"
        }
      ],
      "kind": "documented",
      "source": {
        "url": "https://docs.djangoproject.com/en/6.1/faq/install/#what-python-version-can-i-use-with-django",
        "title": "Django Python installation FAQ",
        "accessedAt": "2026-11-28"
      },
      "note": "Django officially supports the latest micro release of each listed Python line."
    }
  ],
  "documented": {
    "status": "supported",
    "reason": "documented evidence supports the runtime",
    "row": {
      "subject": "pkg:pypi/django",
      "subjectVers": "vers:pypi/>=5.2.8|<5.3",
      "requires": [
        {
          "purl": "pkg:generic/python",
          "vers": "vers:pypi/>=3.10|<3.15"
        }
      ],
      "kind": "documented",
      "source": {
        "url": "https://docs.djangoproject.com/en/6.1/faq/install/#what-python-version-can-i-use-with-django",
        "title": "Django Python installation FAQ",
        "accessedAt": "2026-11-28"
      },
      "note": "Django officially supports the latest micro release of each listed Python line."
    }
  },
  "declared": {
    "status": "supported",
    "reason": "declared evidence supports the runtime",
    "row": {
      "subject": "pkg:pypi/django",
      "subjectVers": "vers:pypi/5.0a1|5.0b1|5.0rc1|5.0|5.0.1|5.0.2|5.0.3|5.0.4|5.0.5|5.0.6|5.0.7|5.0.8|5.0.9|5.0.10|5.0.11|5.0.12|5.0.13|5.0.14|5.1a1|5.1b1|5.1rc1|5.1|5.1.1|5.1.2|5.1.3|5.1.4|5.1.5|5.1.6|5.1.7|5.1.8|5.1.9|5.1.10|5.1.11|5.1.12|5.1.13|5.1.14|5.1.15|5.2a1|5.2b1|5.2rc1|5.2|5.2.1|5.2.2|5.2.3|5.2.4|5.2.5|5.2.6|5.2.7|5.2.8|5.2.9|5.2.10|5.2.11|5.2.12|5.2.13|5.2.14|5.2.15|5.2.16|5.2.17|5.2.18|5.2.19",
      "requires": [
        {
          "purl": "pkg:generic/python",
          "vers": "vers:pypi/>=3.10"
        }
      ],
      "kind": "declared",
      "source": {
        "url": "https://pypi.org/pypi/django/json",
        "title": "django PyPI Requires-Python metadata",
        "accessedAt": "2026-11-28"
      }
    }
  },
  "unknowns": []
}
```

## Release verification

The `python-compatibility-7` acceptance key checks the clean packed candidate with `supports()` and `requirementsOf()`, including Django 5.2.7 outside Python 3.14 documented support, Django 5.2.8 inside it, an undocumented release, prerelease unknown cases and declared installability metadata. The same key runs during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.
