# Packed size budget for PURL aliases

The npm package ships the reviewed alias table and its schema, the compact offline resolver, and both alias conformance vectors. CPE and endoflife.date metadata remain separate from the resolver. The package has no runtime dependencies. [Identifier guide](https://velella.sh/ebb/identifiers/)

A local Node 24 build measured 669,052 bytes with the conformance suite and 672,680 bytes with PURL aliases, an increase of 3,628 bytes. The cap rises from 670,000 to 674,000 bytes. Existing npm artifacts, static API budgets and site data budgets are retained. [Conformance size decision](conformance-size-budget.md)
