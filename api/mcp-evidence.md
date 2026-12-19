# MCP evidence review

The [surface review](surfaces.md) retains all ten tools. The [deprecation register](../schemas/deprecations.json) schedules no MCP removal. The MCP code, tests and [frozen schemas](mcp.contract.json) at the v0.2.7 tag and base commit `01c4f9f5` were identical. The baseline installed test called four tools. It checked the other six by name and description only.

Keep every registration, argument, required field and text format. Add optional evidence inside existing open objects. Use the exact matching rule ID for migration and documented absence. Different matches for one version can disagree. Preserve the verdict, date arithmetic and ordering from `check()`. A missing field conveys no evidence.

| Tool | Gap or existing boundary | Compatibility decision and installed example |
| --- | --- | --- |
| `check` | Matches already carry replacements and month precision but lack migration and explicit absence. | Keep `date` and structured `deadline`. Check request 2.88.2 for guidance on its deprecation rule. |
| `check_all` | Batch matches lack canonical links. The bare `node@18.0.0` example loses its version. | Share match formatting. Use a versioned request PURL and a separate Node name/version object. Keep positional errors. |
| `check_install` | Same batch gap. Parsing cannot resolve dependencies. | Keep parsed packages and command. Compare npm install request 2.88.2 with the single verdict. |
| `replacement_for` | The summary loses per-rule sources and steps. | Keep compact text and the selected targets. Add structured matches and source URLs. Compare request alternatives and npmlog 7.0.1 with cited absence. |
| `sources_of` | Citations have provenance but omit structured targets, guidance and date precision. | Extend the existing citation object for the request deprecation rule. Preserve unknown-rule errors. |
| `upcoming` | URL-only projection loses citation metadata and precision. The tool defaults to 90 days while the resource uses ten years. | Preserve deadlines and full event evidence. Python 3.11 in October 2027 uses month precision. |
| `pick_version` | Release lines identify rules but omit their evidence. A recommendation can be absent. | Enrich each known line by ID. Keep Node's recommendation and incomplete coverage on 2026-11-15. |
| `predict_eol` | A planning range has separate evidence and may be null. | Preserve the Go 1.26.0 prediction and its citations without creating a deadline. |
| `runtime_support` | Compatibility comes from a recorded row, with unknown when evidence is missing. | Preserve the first Django release and row source for Python 3.13. |
| `diff` | The description omitted renames and assumed a historical dataset. | Compare bundled and active data offline. Preserve Markdown text and structured change IDs and counts. |

The [installed test](../tests/mcp/packed.test.ts) replays each description example through the packaged CLI and compares the registrations, text and structured responses with the candidate. The package excludes the local source monitoring lock. Compare citation content across environments and check the health alias within each environment. The [evidence tests](../tests/mcp/evidence.test.ts) also compare individual rule fields and empty results.
