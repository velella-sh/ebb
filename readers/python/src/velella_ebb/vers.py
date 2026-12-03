"""Containment for VERS semver, npm and PEP 440 ranges."""

import re
from urllib.parse import unquote

SUPPORTED_SCHEMES = ("semver", "npm", "pep440", "pypi")


class InvalidVersion(ValueError):
    """The version cannot be compared in the requested scheme."""


class UnsupportedScheme(ValueError):
    """The reader does not implement this VERS scheme."""


_NUMBER = r"(?:0|[1-9][0-9]*)"
_SEMVER = re.compile(
    rf"[vV]?({_NUMBER})\.({_NUMBER})\.({_NUMBER})"
    r"(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?"
    r"(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?",
    re.ASCII,
)
_PEP440 = re.compile(
    r"v?(?:(?P<epoch>[0-9]+)!)?(?P<release>[0-9]+(?:\.[0-9]+)*)"
    r"(?:[-_.]?(?P<pre>alpha|beta|preview|pre|rc|a|b|c)[-_.]?(?P<pre_n>[0-9]+)?)?"
    r"(?:(?:-(?P<post_dash>[0-9]+))|(?:[-_.]?(?P<post>post|rev|r)[-_.]?(?P<post_n>[0-9]+)?))?"
    r"(?:[-_.]?(?P<dev>dev)[-_.]?(?P<dev_n>[0-9]+)?)?"
    r"(?:\+(?P<local>[0-9a-z]+(?:[-_.][0-9a-z]+)*))?",
    re.ASCII | re.IGNORECASE,
)
_PRERELEASE = {
    "a": 1,
    "alpha": 1,
    "b": 2,
    "beta": 2,
    "c": 3,
    "rc": 3,
    "pre": 3,
    "preview": 3,
}


def _semver_key(version: str) -> tuple:
    match = _SEMVER.fullmatch(version)
    if not match:
        raise InvalidVersion(f"invalid semantic version: {version!r}")
    major, minor, patch, pre = match.groups()
    parts = pre.split(".") if pre else []
    if any(
        part.isdecimal() and len(part) > 1 and part.startswith("0") for part in parts
    ):
        raise InvalidVersion(f"invalid numeric prerelease identifier: {version!r}")
    prerelease = tuple(
        (0, int(part)) if part.isdecimal() else (1, part) for part in parts
    )
    return int(major), int(minor), int(patch), pre is None, prerelease


def _pep440_key(version: str) -> tuple:
    match = _PEP440.fullmatch(version)
    if not match:
        raise InvalidVersion(f"invalid PEP 440 version: {version!r}")
    parts = match.groupdict()
    release = [int(number) for number in parts["release"].split(".")]
    while len(release) > 1 and release[-1] == 0:
        release.pop()

    post = parts["post_dash"] or parts["post_n"]
    post_key = int(post or 0) if post is not None or parts["post"] else -1
    dev_key = (0, int(parts["dev_n"] or 0)) if parts["dev"] else (1, 0)
    if parts["pre"]:
        pre_key = _PRERELEASE[parts["pre"].lower()], int(parts["pre_n"] or 0)
    else:
        pre_key = (0, 0) if parts["dev"] and post_key == -1 else (4, 0)

    local = re.split(r"[-_.]", parts["local"].lower()) if parts["local"] else []
    local_key = tuple(
        (1, int(part)) if part.isdecimal() else (0, part) for part in local
    )
    return (
        int(parts["epoch"] or 0),
        tuple(release),
        pre_key,
        post_key,
        dev_key,
        local_key,
    )


def _scheme_key(scheme: str):
    if scheme in {"semver", "npm"}:
        return _semver_key
    if scheme in {"pypi", "pep440"}:
        return _pep440_key
    raise UnsupportedScheme(f"unsupported VERS scheme: {scheme}")


def _read_vers(expression: str) -> tuple[str, list[tuple[str, str]]]:
    match = re.fullmatch(r"vers:([a-z][a-z0-9.+-]*)/([!-~]+)", expression, re.ASCII)
    if not match:
        raise ValueError(f"invalid VERS range: {expression!r}")
    scheme, segments = match.groups()
    if segments == "*":
        return scheme, []
    constraints = []
    for segment in segments.split("|"):
        part = re.fullmatch(r"(>=|<=|!=|>|<)?([^<>=!*|]+)", segment)
        if not part or re.search(r"%(?![0-9A-F]{2})", segment):
            raise ValueError(f"invalid VERS constraint: {segment!r}")
        comparator, encoded = part.groups()
        version = unquote(encoded, errors="strict")
        if not re.fullmatch(r"[ -~]+", version) or re.search(
            r"%(?!20|25|3C|3E|3D|21|2A|7C)", encoded
        ):
            raise ValueError(f"invalid VERS version: {version!r}")
        constraints.append((comparator or "=", version))
    return scheme, constraints


def _validate_bounds(constraints: list[tuple[tuple, str]]) -> None:
    seen = set()
    previous = ""
    previous_bound = ""
    for version, operator in constraints:
        if version in seen:
            raise ValueError("duplicate VERS version")
        seen.add(version)
        if operator == "!=":
            continue
        if previous == "=" and operator.startswith("<"):
            raise ValueError("VERS equality cannot precede an upper bound")
        if operator != "=":
            if previous_bound == operator[0]:
                raise ValueError("VERS bounds must alternate")
            previous_bound = operator[0]
        previous = operator


def _version_key(scheme: str, version: str) -> tuple:
    key = _scheme_key(scheme)
    try:
        return key(version.strip())
    except ValueError as error:
        raise InvalidVersion(str(error)) from error


def vers_contains(expression: str, version: str) -> bool:
    """Evaluate containment, raising on invalid versions or unsupported schemes."""
    scheme, constraints = _read_vers(expression)
    current = _version_key(scheme, version)
    ordered = sorted((_version_key(scheme, bound), op) for op, bound in constraints)
    _validate_bounds(ordered)
    if any(current == bound and op == "!=" for bound, op in ordered):
        return False

    relations = [(bound, op) for bound, op in ordered if op not in {"=", "!="}]
    if any(current == bound and op == "=" for bound, op in ordered):
        return True
    if not relations:
        return all(op == "!=" for _, op in ordered)

    included = relations[0][1].startswith("<")
    for bound, op in relations:
        if current == bound:
            return op.endswith("=")
        if current < bound:
            return included
        included = op.startswith(">")
    return included


def ranges_overlap(left: str, right: str) -> bool:
    """Check vendor conflicts in a version scheme shared by both ranges."""
    left_scheme, left_constraints = _read_vers(left)
    right_scheme, right_constraints = _read_vers(right)
    if left == right:
        return True
    if _scheme_key(left_scheme) is not _scheme_key(right_scheme):
        raise UnsupportedScheme(
            "cannot compare VERS ranges with different version schemes"
        )
    key = _scheme_key(left_scheme)
    raw_bounds = {version for _, version in (*left_constraints, *right_constraints)}
    if any(
        vers_contains(left, version) and vers_contains(right, version)
        for version in raw_bounds
    ):
        return True

    def bounds(constraints: list[tuple[str, str]]) -> list[tuple[tuple, str]]:
        return sorted(
            (key(version), op) for op, version in constraints if op not in {"=", "!="}
        )

    left_bounds, right_bounds = bounds(left_constraints), bounds(right_constraints)
    left_open = (
        left_bounds[0][1].startswith("<")
        if left_bounds
        else all(op == "!=" for op, _ in left_constraints)
    )
    right_open = (
        right_bounds[0][1].startswith("<")
        if right_bounds
        else all(op == "!=" for op, _ in right_constraints)
    )
    for boundary in sorted(map(key, raw_bounds)):
        if left_open and right_open:
            return True
        if left_bounds and left_bounds[0][0] == boundary:
            left_open = left_bounds.pop(0)[1].startswith(">")
        if right_bounds and right_bounds[0][0] == boundary:
            right_open = right_bounds.pop(0)[1].startswith(">")
    return left_open and right_open
