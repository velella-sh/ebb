"""Answer {purl, version} lines with the Python reader's verdict."""

import glob
import json
import sys

from velella_ebb import Reader

rules = []
for path in sorted(glob.glob(f"{sys.argv[1]}/*.json")):
    with open(path, encoding="utf-8") as file:
        document = json.load(file)
    if document.get("schemaVersion") == "ebb.registry.v2":
        rules += document["rules"]
with open(sys.argv[2], encoding="utf-8") as file:
    reader = Reader(rules, aliases=json.load(file))
for line in sys.stdin:
    query = json.loads(line)
    try:
        answer = reader.check(query["purl"], query["version"]).verdict or "invalid-version"
    except Exception as error:  # A reader failure is a disagreement to report.
        answer = f"error: {error}"
    print(json.dumps(answer))
