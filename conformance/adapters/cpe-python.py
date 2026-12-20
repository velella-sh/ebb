"""Replay Ebb's CPE input vectors with the Python reader."""

import json
from pathlib import Path
import re
import sys

from velella_ebb import Reader

FIELD = re.compile(r"(?:\\.|[^:\\])+")
ATTRIBUTE = re.compile(
    r"""(?:\*|-|(?:\*|\?+)?(?:[a-z0-9._-]|\\[!"#$%&'()*+,/:;<=>?@\[\]\\^`{|}~])+(?:\*|\?+)?)""",
    re.ASCII | re.IGNORECASE,
)
LANGUAGE = re.compile(r"(?:\*|-|[a-z]{2,3}(?:-(?:[a-z]{2}|[0-9]{3}))?)", re.ASCII | re.IGNORECASE)
QUOTED = re.compile(r"\\(.)")


def fields(cpe):
    if cpe[:8].lower() != "cpe:2.3:" or not re.fullmatch(r"[!-~]+", cpe[8:]):
        return None
    components = FIELD.findall(cpe[8:])
    if len(components) != 11 or ":".join(components) != cpe[8:] or components[0].lower() not in "aho*-":
        return None
    if not all((LANGUAGE if i == 6 else ATTRIBUTE).fullmatch(value) for i, value in enumerate(components)):
        return None
    return components


def load_aliases(path):
    aliases = {}
    for entry in json.loads(Path(path).read_text(encoding="utf-8"))["aliases"]:
        components = fields(entry["cpe"])
        if components is None:
            raise ValueError(f"invalid registry CPE {entry['cpe']}")
        key = tuple(value.lower() for value in components[:3])
        aliases[key] = None if key in aliases else (entry["purl"], [value.lower() for value in components[4:]])
    return aliases


def resolve(cpe, aliases):
    response = {}
    components = fields(cpe)
    if components is None:
        return response
    alias = aliases.get(tuple(value.lower() for value in components[:3]))
    scope = [value.lower() for value in components[4:]]
    if alias and (all(value in ("*", "-") for value in scope) or scope == alias[1]):
        response["purl"] = alias[0]
    version = components[3]
    if version != "-" and not re.search(r"[*?]", QUOTED.sub("", version)):
        response["version"] = QUOTED.sub(r"\1", version)
    return response


if __name__ == "__main__":
    aliases = load_aliases(sys.argv[1])
    for line in sys.stdin:
        request = json.loads(line)
        answer = resolve(request["cpe"], aliases)
        if "rules" in request:
            matches = ()
            if "purl" in answer and "version" in answer:
                matches = Reader(request["rules"]).check(answer["purl"], answer["version"], "2026-12-20").matched_rules
            answer["matchedRuleIds"] = [rule["id"] for rule in matches]
        print(json.dumps(answer), flush=True)
