---
title: Introducing the Ebb Lifecycle Format
published: false
---

# Introducing the Ebb Lifecycle Format

**Draft for maintainer review**

Package registries can mark an individual release as deprecated, but software support schedules often live in policy pages, version tables, or announcements. Turning those schedules into checks means recording which versions are affected, when the event occurs, and where the maintainer said so. A check can also know about a component without finding a matching rule for the version being checked. That result does not establish that the version is supported. [Coverage states and matching](https://velella.sh/ebb/spec/matching/)

The Ebb Lifecycle Format gives those claims a machine-readable structure. A rule identifies a component with a Package URL, describes the affected releases with a VERS range, and records the event, any announced deadline, and the evidence. If you publish lifecycle data, start with the rule and document schemas and the specification's evidence requirements. [Specification](https://velella.sh/ebb/spec/) · [JSON Schemas](https://velella.sh/ebb/schemas/lifecycle/) · [Evidence and provenance](https://velella.sh/ebb/spec/evidence/)

Project maintainers can keep dates at the source. Commit a `lifecycle.json`, add a declaration to `package.json` or `pyproject.toml`, or link an existing Common Lifecycle Enumeration (CLE) feed. The maintainer guide covers each form and the validator checks the declaration before it ships. Ebb publishes its own declaration alongside its code. [Declaration guide](https://velella.sh/ebb/lifecycle-file/) · [Validate a document](https://velella.sh/ebb/validate/) · [Ebb's declaration](https://github.com/velella-sh/ebb/blob/main/lifecycle.json)

Tool maintainers can validate what they produce or run the conformance vectors against their reader. The vectors check version boundaries, event ordering, historical queries, and optional profiles against cited requirements. The conformance policy shows how to report the scope of a result, including schemes a reader cannot evaluate. [Conformance suite](https://velella.sh/ebb/conformance/) · [Conformance claims](https://velella.sh/ebb/spec/conformance-claims/)

To use an existing reader, install `@velella/ebb` for TypeScript, `velella-ebb` for Python, or `github.com/velella-sh/ebb-go` for Go. Each quickstart shows how to look up a component and inspect the evidence behind the result. [TypeScript](https://velella.sh/ebb/quickstart/) · [Python](https://velella.sh/ebb/python/) · [Go](https://velella.sh/ebb/go/)

CLE, OpenEoX, and endoflife.date continue to cover their own formats and data. Ebb documents the information that can move between them, including the fields that cannot be represented in a target format. [Interchange mappings](https://velella.sh/ebb/spec/mapping/) · [About endoflife.date and other data sources](https://velella.sh/ebb/compare/)

If you maintain a project, start with a declaration for one release line. If you maintain a tool, run the suite against the format features your tool supports. [Declaration guide](https://velella.sh/ebb/lifecycle-file/) · [Conformance suite](https://velella.sh/ebb/conformance/)

## Maintainer launch checklist

- [x] The [unversioned specification](https://velella.sh/ebb/spec/) is public.
- [x] The [release checks](https://github.com/velella-sh/ebb/issues/989#issuecomment-7420956852) verified the v0.2.1 conformance archive checksum and attestation.
- [x] Both independent readers are available. [Python 0.1.1](https://github.com/velella-sh/ebb-python/releases/tag/v0.1.1) · [Go v0.1.1](https://github.com/velella-sh/ebb-go/releases/tag/v0.1.1)
- [x] Verified the public [home page link to the specification](https://velella.sh/ebb/) and the [terminal demo](https://velella.sh/ebb/demo/spec.svg).
- [x] The [integration table](https://velella.sh/ebb/integrations/) records release-day reactions and the subsequent outreach decisions.
- [x] The maintainer approved the announcement copy above on 4 December 2026. [Draft review](https://github.com/velella-sh/ebb/issues/982)
- [ ] Choose the launch date and venues, and approve the copy for each selected venue. On 19 December 2026 the owner kept [the launch decision](https://github.com/velella-sh/ebb/issues/988) open and deferred publication.

After the owner sets the date and venues, the posting task records the baseline immediately before posting and adds the public URLs here. [Posting](https://github.com/velella-sh/ebb/issues/990) · [First 48 hours](https://github.com/velella-sh/ebb/issues/991) · [Growth snapshots](https://github.com/velella-sh/ebb/issues/992)
