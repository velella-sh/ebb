---
"@velella/ebb": minor
---

**Breaking:** a component with no lifecycle rules now returns `status: "no-data"` instead of `"ok"` from `check`, `checkAll`, JSON, the CLI and MCP (announced in 0.2.4). `summary.byStatus` gains a `no-data` count, and the MCP `check` tool reports `no-data` where it reported `unknown`. Exit codes are unchanged: `no-data` exits 0. Code that treats `status !== "ok"` as a finding must also exclude `no-data`.
