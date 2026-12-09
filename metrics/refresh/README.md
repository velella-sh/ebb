# Lifecycle refresh results

- Source freshness uploads the deadline transition and source-heal reports as `ebb-source-refresh`.
- Vendor drift uploads the scan plan and publication results as `ebb-vendor-drift-plan` and `ebb-vendor-refresh`.
- Reverify lifecycle data uploads `ebb-reverify`, with the gates, outcome counts, and prior observations for the next run.
- Refresh evidence checks uploads `ebb-review-trail` for the metadata-only weekly replay.

Every generated data pull request links to its workflow run. The job output records the pull request URL when auto-merge was requested. A link to an open pull request does not establish that the data has landed. The release workflow checks all four refresh paths using the packed reader.

The baseline report records the first replay of the December gate backlog. Five previously listed Helm rules replayed successfully against evidence already on main. The remaining records are held for stronger evidence. The source report also records the reasons that blocked the eight elapsed deadlines.
