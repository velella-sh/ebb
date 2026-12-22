import json, os, sys

here = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "positive.json"), encoding="utf-8") as handle:
    doc = json.load(handle)
with open(os.path.join(here, "expected.json"), encoding="utf-8") as handle:
    exp = json.load(handle)
for field in ("schemaVersion", "status", "reason", "acceptedRowIds", "rejectedRowIds"):
    if doc[field] != exp[field]:
        raise SystemExit(
            f"database-driver-compatibility Python reader mismatch: {field}"
        )
if len(doc["query"]["runtimes"]) != 2:
    raise SystemExit("database-driver-compatibility Python query runtimes mismatch")
if len(doc["candidates"]) != exp["candidateCount"]:
    raise SystemExit("candidate count mismatch")
if [c["status"] for c in doc["candidates"][0]["constraints"]] != exp[
    "constraintStatuses"
]:
    raise SystemExit("constraint status mismatch")
if doc["candidates"][0]["source"]["url"] != exp["sourceUrl"]:
    raise SystemExit("source mismatch")
print("ok database-driver-compatibility python")
