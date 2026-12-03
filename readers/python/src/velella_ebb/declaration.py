"""Discover maintainer declarations and project their reviewed milestones."""

import json
import re
import tomllib
from collections.abc import Callable, Iterable, Mapping
from datetime import datetime
from hashlib import sha256
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import quote, urlsplit

from .check import Rule, calendar_day
from .purl import purl_identity
from .vers import _read_vers, ranges_overlap, vers_contains

SCHEMA = "https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json"
CLE_SCHEMA = "https://tc54.org/schemas/cle/cle-1.0.0.schema.json"
_MILESTONES = {
    "released": ("released", None),
    "endOfActiveSupport": ("end-of-active-support", "active"),
    "endOfSupport": ("end-of-support", "standard"),
    "endOfExtendedSupport": ("end-of-extended-support", "extended"),
    "endOfLife": ("end-of-life", None),
}


class DeclarationError(ValueError):
    """Declaration input prevents a reliable conversion."""

    def __init__(self, number: int, message: str) -> None:
        self.requirement = f"ELF-DECLARATION-{number:02}"
        super().__init__(f"{self.requirement} {message}")


def _require(condition: bool, number: int, message: str) -> None:
    if not condition:
        raise DeclarationError(number, message)


def _day(value: Any, number: int = 2) -> str:
    try:
        if isinstance(value, str):
            return calendar_day(value).isoformat()
    except ValueError:
        pass
    raise DeclarationError(number, f"invalid UTC calendar day: {value!r}")


def _https(url: Any) -> bool:
    if not isinstance(url, str):
        return False
    try:
        parsed = urlsplit(url)
        return (
            parsed.scheme == "https"
            and bool(parsed.hostname)
            and not re.search(r"\s", url)
        )
    except ValueError:
        return False


def _milestones(line: Mapping[str, Any]):
    for key in _MILESTONES:
        if key not in line:
            continue
        value = line[key]
        if key == "released":
            _require(
                isinstance(value, dict)
                and set(value) == {"version", "date"}
                and isinstance(value["version"], str),
                2,
                "invalid release milestone",
            )
            try:
                in_range = vers_contains(line["versions"], value["version"])
            except ValueError as error:
                raise DeclarationError(2, str(error)) from error
            _require(in_range, 2, "release is outside its version range")
            yield key, _day(value["date"]), False
        elif isinstance(value, dict):
            _require(
                set(value) == {"date", "planned"} and value["planned"] is True,
                3,
                "invalid planned milestone",
            )
            yield key, _day(value["date"], 3), True
        else:
            yield key, _day(value), False


def _standalone(value: Any) -> dict[str, Any]:
    _require(
        isinstance(value, dict) and value.get("$schema") == SCHEMA,
        1,
        "invalid declaration schema",
    )
    component = value.get("component")
    try:
        canonical = purl_identity(component) if isinstance(component, str) else None
    except ValueError as error:
        raise DeclarationError(1, str(error)) from error
    _require(
        canonical is not None and component == canonical,
        1,
        "expected a canonical unversioned PURL",
    )
    _require("policy" not in value or _https(value["policy"]), 1, "invalid policy URL")
    _require(
        "contact" not in value
        or isinstance(value["contact"], str)
        and bool(value["contact"].strip()),
        1,
        "invalid contact",
    )
    _require(
        ("lines" in value) != ("cle" in value),
        6,
        "declare either lines or a CLE pointer",
    )
    if "cle" in value:
        _require(_https(value["cle"]), 6, "invalid CLE URL")
    else:
        _require(
            isinstance(value["lines"], list) and bool(value["lines"]),
            2,
            "declare at least one line",
        )
        for line in value["lines"]:
            _require(
                isinstance(line, dict)
                and isinstance(line.get("versions"), str)
                and bool(set(line) & _MILESTONES.keys()),
                2,
                "each line requires a range and a milestone",
            )
            try:
                _read_vers(line["versions"])
            except ValueError as error:
                raise DeclarationError(2, str(error)) from error
            for _ in _milestones(line):
                pass
    return value


def _manifest_component(type_: str, name: Any) -> str:
    if type_ == "pypi":
        pattern = r"[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?"
    else:
        pattern = r"(?:@[A-Za-z0-9._~-]+/)?[A-Za-z0-9._~-]+"
    _require(
        isinstance(name, str) and bool(re.fullmatch(pattern, name)),
        4,
        "manifest has no valid project name",
    )
    return purl_identity(f"pkg:{type_}/{quote(name, safe='/')}")


def _local_json_path(value: str) -> str:
    value = value.removeprefix("./")
    path = PurePosixPath(value)
    _require(
        path.as_posix() == value
        and ".." not in path.parts
        and not path.is_absolute()
        and path.suffix == ".json"
        and not re.search(r"[:?#%\\\x00-\x1f]", value),
        4,
        "expected a confined relative JSON path",
    )
    return value


def resolve_declaration(
    format_: str,
    document: Any,
    *,
    root: Any = None,
    read_reference: Callable[[str], Any] | None = None,
) -> dict[str, Any] | None:
    """Resolve a standalone, parsed Python, or parsed npm declaration."""
    if format_ == "standalone":
        return _standalone(document)
    standalone = _standalone(root) if root is not None else None
    _require(
        format_ in {"pypi", "npm"} and isinstance(document, dict),
        4,
        "invalid project manifest",
    )
    if format_ == "pypi":
        tool = document.get("tool", {})
        project = document.get("project", {})
        _require(
            isinstance(tool, dict) and isinstance(project, dict),
            4,
            "invalid Python manifest",
        )
        embedded, name = tool.get("lifecycle"), project.get("name")
    else:
        embedded, name = document.get("lifecycle"), document.get("name")
    if embedded is None:
        if standalone is not None and name is not None:
            _require(
                standalone["component"] == _manifest_component(format_, name),
                5,
                "root declaration names a different project",
            )
        return standalone

    identity = _manifest_component(format_, name)
    if format_ == "npm" and isinstance(embedded, str):
        path = _local_json_path(embedded)
        referenced = read_reference(path) if read_reference is not None else None
        _require(referenced is not None, 5, f"missing declaration: {path}")
        declaration = _standalone(referenced)
        _require(
            declaration["component"] == identity,
            4,
            "referenced declaration names a different project",
        )
    else:
        _require(
            isinstance(embedded, dict)
            and not {"$schema", "component"} & embedded.keys(),
            4,
            "embedded declarations omit schema and component",
        )
        declaration = _standalone(
            {"$schema": SCHEMA, "component": identity, **embedded}
        )
    _require(
        standalone is None or standalone == declaration,
        5,
        "root and manifest declarations disagree",
    )
    return standalone if standalone is not None else declaration


def read_declaration(
    directory: str | Path, *, format_: str = "pypi"
) -> dict[str, Any] | None:
    """Read lifecycle.json and a Python or npm manifest from a project directory."""
    _require(format_ in {"pypi", "npm"}, 4, "unsupported project manifest")
    path = Path(directory).resolve()
    root_path = path / "lifecycle.json"
    root = (
        _standalone(json.loads(root_path.read_text(encoding="utf-8")))
        if root_path.exists()
        else None
    )
    manifest = path / ("pyproject.toml" if format_ == "pypi" else "package.json")
    if not manifest.exists():
        return root
    if format_ == "pypi":
        with manifest.open("rb") as stream:
            return resolve_declaration(format_, tomllib.load(stream), root=root)

    def read_reference(relative: str) -> Any:
        target = (path / relative).resolve()
        _require(
            target.is_relative_to(path), 4, "declaration path escapes project directory"
        )
        return (
            json.loads(target.read_text(encoding="utf-8")) if target.is_file() else None
        )

    return resolve_declaration(
        format_,
        json.loads(manifest.read_text(encoding="utf-8")),
        root=root,
        read_reference=read_reference,
    )


def _projection_inputs(evidence: Mapping[str, str]) -> tuple[str, str, str]:
    url = evidence.get("url", "")
    _require(
        _https(url)
        and bool(
            re.search(r"/(?:[0-9a-f]{40}|[0-9a-f]{64})(?:/|$)", urlsplit(url).path)
        ),
        7,
        "evidence URL must be pinned to a full commit",
    )
    observed = _day(evidence.get("observedAt"), 7)
    reviewed = _day(evidence.get("reviewedAt"), 7)
    _require(
        observed <= reviewed
        and bool(re.fullmatch(r"[a-z0-9][a-z0-9-]*", evidence.get("ecosystem", "")))
        and bool(evidence.get("reviewer", "").strip()),
        7,
        "invalid review evidence",
    )
    published = evidence.get("published", "")
    try:
        if not re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z",
            published,
        ):
            raise ValueError(published)
        datetime.fromisoformat(published)
    except ValueError as error:
        raise DeclarationError(8, "invalid CLE publication timestamp") from error
    return observed, reviewed, published


def project_declaration(
    declaration: dict[str, Any],
    evidence: Mapping[str, str] | None = None,
    *,
    vendor_rules: Iterable[Rule] = (),
) -> tuple[list[dict[str, Any]], dict[str, Any] | str]:
    """Project reviewed rules and CLE events, or preserve a CLE pointer."""
    value = _standalone(declaration)
    if "cle" in value:
        return [], value["cle"]
    _require(evidence is not None, 7, "conversion requires review evidence")
    assert evidence is not None
    observed, reviewed, published = _projection_inputs(evidence)
    purl = value["component"]
    sources = [
        {
            "title": "Maintainer lifecycle declaration",
            "url": evidence["url"],
            "accessedAt": observed,
        }
    ]
    provenance = {
        "observedAt": observed,
        "reviewedAt": reviewed,
        "reviewer": evidence["reviewer"],
        "method": "upstream",
    }
    rules = []
    events = []
    support = set()
    vendor_rules = tuple(vendor_rules)
    for line in value["lines"]:
        vers = line["versions"]
        for milestone, day, planned in _milestones(line):
            event, program = _MILESTONES[milestone]
            cle = {
                "id": len(events) + 1,
                "effective": day + "T00:00:00Z",
                "published": published,
            }
            if milestone == "released":
                cle.update(type="released", version=line["released"]["version"])
            else:
                cle.update(
                    type="endOfLife" if program is None else "endOfSupport",
                    versions=[{"range": vers}],
                )
            if program is not None:
                cle["supportId"] = program
                support.add(program)
            events.append(cle)
            if milestone == "released":
                continue

            for vendor in vendor_rules:
                vendor_event = vendor["event"]
                if vendor_event == "scheduled-end-of-life":
                    vendor_event = "end-of-life"
                if (
                    purl_identity(vendor["purl"]) == purl
                    and vendor_event == event
                    and vendor.get("deadline") != day
                ):
                    try:
                        overlap = ranges_overlap(vers, vendor["vers"])
                    except ValueError as error:
                        raise DeclarationError(
                            7, f"cannot compare vendor evidence: {error}"
                        ) from error
                    _require(not overlap, 7, "conflicting vendor evidence")
            if milestone == "endOfSupport" and day > reviewed:
                continue
            if milestone == "endOfLife" and day > reviewed:
                event = "scheduled-end-of-life"
            identifier = sha256(
                json.dumps(
                    [purl, vers, milestone], separators=(",", ":"), ensure_ascii=False
                ).encode()
            ).hexdigest()[:20]
            rule = {
                "id": f"declaration.{identifier}",
                "ecosystem": evidence["ecosystem"],
                "purl": purl,
                "vers": vers,
                "event": event,
                "deadline": day,
                "title": f"{purl} {event}",
                "summary": f"Maintainer declaration gives {day} as {event} for {vers}.",
                "severity": "low",
                "confidence": "likely" if planned else "confirmed",
                "sources": sources,
                "provenance": provenance,
            }
            if planned:
                rule["confidenceNote"] = "The maintainer marked this date as planned."
            rules.append(rule)

    cle = {
        "$schema": CLE_SCHEMA,
        "identifier": purl,
        "updatedAt": published,
        "events": list(reversed(events)),
    }
    if support:
        programs = []
        for program in ("active", "standard", "extended"):
            if program in support:
                item = {"id": program, "description": f"{program} support"}
                if "policy" in value:
                    item["url"] = value["policy"]
                programs.append(item)
        cle["definitions"] = {"support": programs}
    return rules, cle
