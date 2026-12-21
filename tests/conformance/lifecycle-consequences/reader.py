import json
import os
import sys

here = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "positive.json"), encoding="utf-8") as handle:
    document = json.load(handle)
with open(os.path.join(here, "expected.json"), encoding="utf-8") as handle:
    expected = json.load(handle)

if document["schemaVersion"] != expected["schemaVersion"]:
    raise SystemExit("lifecycle-consequences Python reader mismatch: schemaVersion")
if document["query"] != expected["query"]:
    raise SystemExit("lifecycle-consequences Python reader mismatch: query")
if len(document["milestones"]) != expected["milestoneCount"]:
    raise SystemExit("lifecycle-consequences Python reader count mismatch: milestones")
if len(document["operations"]) != expected["operationCount"]:
    raise SystemExit("lifecycle-consequences Python reader count mismatch: operations")
if [m.get("event") for m in document["milestones"]] != expected["events"]:
    raise SystemExit("lifecycle-consequences Python reader mismatch: events")
if [o.get("status") for o in document["operations"]] != expected["statuses"]:
    raise SystemExit("lifecycle-consequences Python reader mismatch: statuses")
for milestone in document["milestones"]:
    for field in expected["milestoneFields"]:
        if field not in milestone:
            raise SystemExit(f"missing milestone field: {field}")
    for field in expected["sourceFields"]:
        if field not in milestone["source"]:
            raise SystemExit(f"missing source field: {field}")
    if milestone.get("event") == "shutdown":
        raise SystemExit("unexpected shutdown milestone")
for operation in document["operations"]:
    for field in expected["operationFields"]:
        if field not in operation:
            raise SystemExit(f"missing operation field: {field}")
    if not operation.get("evidence"):
        raise SystemExit("missing operation evidence")
print("ok lifecycle-consequences python")
