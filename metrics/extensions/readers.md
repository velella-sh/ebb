# Optional field release checks

[Go reader issue 6](https://github.com/velella-sh/ebb-go/issues/6) and [Python reader issue 9](https://github.com/velella-sh/ebb-python/issues/9) track the 0.2.7 removal plan. The conformance archive includes [three consumer vectors](../../conformance/vectors/extension-fields.json). Run them against both readers before dropping the legacy copies.

For 0.2.6, run the packed trail test against the release tarball. Verify CPython 3.8.1, actions/checkout 4.1.0 and request 2.88.2 match their recorded rule IDs and dates. After deployment, check the [published rule table](https://velella.sh/ebb/spec/rule/#elf-rule-01) for releaseLineDeadlines, endOfLifeMonth, estimated, usageScope and calendarSequence.

Regenerate the inventory with `node dist/tools/extension-audit.js` after building. Module references include writers and dynamic ecosystem hint readers. Counts reflect the current registry. A zero count marks a compatibility or importer path.
