"""Check package runtime observations through the installed Ebb CLI."""
import json
from pathlib import Path
import subprocess
import sys

vectors = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
for case in vectors:
    query = case["purl"] + "@" + case["version"]
    run = subprocess.run(["node", sys.argv[2], "check", query, "--json"], stdout=subprocess.PIPE)
    if run.returncode not in (0, 1):
        run.check_returncode()
    result = json.loads(run.stdout)
    evidence = {k: result[k] for k in ("runtimeSupport", "runtimeStatus", "stranded") if k in result}
    if evidence != case["expected"]:
        raise ValueError(query)
print(f"Python verified {len(vectors)} runtime observations")
