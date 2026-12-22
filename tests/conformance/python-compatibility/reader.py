import json
import os
import sys

here = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "positive.json"), encoding="utf-8") as handle:
    document = json.load(handle)
with open(os.path.join(here, "expected.json"), encoding="utf-8") as handle:
    expected = json.load(handle)

for field in ("schemaVersion", "query"):
    if document[field] != expected[field]:
        raise SystemExit(f"python-compatibility Python reader mismatch: {field}")
if document["documented"]["status"] != expected["documentedStatus"]:
    raise SystemExit("python-compatibility Python reader documented status mismatch")
if document["declared"]["status"] != expected["declaredStatus"]:
    raise SystemExit("python-compatibility Python reader declared status mismatch")
if document["documented"]["row"]["kind"] != expected["documentedRowKind"]:
    raise SystemExit("python-compatibility Python reader documented row kind mismatch")
if document["declared"]["row"]["kind"] != expected["declaredRowKind"]:
    raise SystemExit("python-compatibility Python reader declared row kind mismatch")
if len(document["requirements"]) != expected["requirementCount"]:
    raise SystemExit("python-compatibility Python reader requirement count mismatch")
kinds = sorted(row["kind"] for row in document["requirements"])
if kinds != expected["requirementKinds"]:
    raise SystemExit("python-compatibility Python reader requirement kinds mismatch")
for row in document["requirements"]:
    for field in expected["requirementFields"]:
        if field not in row:
            raise SystemExit(
                f"python-compatibility Python reader missing requirement field: {field}"
            )
for answer in (document["documented"], document["declared"]):
    for field in expected["answerFields"]:
        if field not in answer:
            raise SystemExit(
                f"python-compatibility Python reader missing answer field: {field}"
            )
urls = sorted({row["source"]["url"] for row in document["requirements"]})
if urls != expected["sourceUrls"]:
    raise SystemExit("python-compatibility Python reader source URLs mismatch")
if len(document["unknowns"]) != expected["unknowns"]:
    raise SystemExit("python-compatibility Python reader unknown mismatch")
print("ok python-compatibility python")
