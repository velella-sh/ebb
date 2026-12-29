# Worker size budget for support statements

The support statements and the two GHC rules took the Worker bundle from just under 740,000 gzip bytes to 740,278.

Set the Worker gzip budget to 745,000 bytes. Measure with the edge test after a clean build. The raw limit and the npm bundle budget stay the same.
