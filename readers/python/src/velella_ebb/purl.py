"""Package URL parsing and canonical component identities."""

import re
from dataclasses import dataclass
from urllib.parse import quote, unquote


def _decode(value: str) -> str:
    if re.search(r"%(?![0-9a-fA-F]{2})", value):
        raise ValueError(f"invalid percent encoding: {value!r}")
    return unquote(value, errors="strict")


def _encode(value: str) -> str:
    return quote(value, safe=":")


def _path(value: str) -> str:
    return "/".join(_encode(segment) for segment in value.split("/"))


@dataclass(frozen=True)
class Purl:
    type: str
    namespace: str | None
    name: str
    version: str | None = None
    qualifiers: dict[str, str] | None = None
    subpath: str | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.type, str) or not re.fullmatch(
            r"[a-z][a-z0-9.+-]*", self.type
        ):
            raise ValueError("invalid Package URL type")
        if not isinstance(self.name, str) or not self.name or "/" in self.name:
            raise ValueError("invalid Package URL name")
        if any(
            not re.fullmatch(r"[a-z][a-z0-9._-]*", key) for key in self.qualifiers or {}
        ):
            raise ValueError("invalid qualifier key")

    @property
    def identity(self) -> str:
        path = _path(self.namespace) + "/" if self.namespace else ""
        return f"pkg:{self.type}/{path}{_encode(self.name)}"

    def __str__(self) -> str:
        result = self.identity
        if self.version:
            result += "@" + _encode(self.version)
        if self.qualifiers:
            result += "?" + "&".join(
                f"{key}={_encode(value)}"
                for key, value in sorted(self.qualifiers.items())
            )
        if self.subpath:
            result += "#" + _path(self.subpath)
        return result


def parse_purl(value: str) -> Purl:
    """Parse a Package URL and apply known type-specific normalization."""
    scheme, _, rest = value.strip().partition(":")
    if scheme.lower() != "pkg":
        raise ValueError("a Package URL must begin with pkg:")

    path_and_query, _, subpath = rest.partition("#")
    path, _, query = path_and_query.partition("?")
    package_type, _, path = path.lstrip("/").partition("/")
    package_type = package_type.lower()
    if not re.fullmatch(r"[a-z][a-z0-9.+-]*", package_type):
        raise ValueError("invalid Package URL type")

    segments = [segment for segment in path.split("/") if segment]
    if not segments:
        raise ValueError("a Package URL requires a name")
    name, _, version = segments.pop().partition("@")
    name = _decode(name)
    namespace = [_decode(segment) for segment in segments]
    if not name or "/" in name or any("/" in segment for segment in namespace):
        raise ValueError("invalid Package URL path")
    if package_type in {"github", "bitbucket", "composer", "docker", "deb", "apk"}:
        namespace = [segment.lower() for segment in namespace]
        name = name.lower()
    if package_type in {"npm", "pypi", "hex", "pub"}:
        name = name.lower()
    if package_type == "npm":
        namespace = [segment.lower() for segment in namespace]
    if package_type == "pypi":
        if namespace:
            raise ValueError("PyPI Package URLs have no namespace")
        name = re.sub(r"[-_.]+", "-", name)

    qualifiers: dict[str, str] = {}
    for pair in filter(None, query.split("&")):
        key, equals, item = pair.partition("=")
        key = key.lower()
        if (
            not equals
            or not re.fullmatch(r"[a-z][a-z0-9._-]*", key)
            or key in qualifiers
        ):
            raise ValueError("invalid or duplicate Package URL qualifier")
        qualifiers[key] = _decode(item)
    qualifiers = {key: item for key, item in qualifiers.items() if item}
    subpath_segments = [_decode(segment) for segment in subpath.split("/")]
    if any("/" in segment for segment in subpath_segments):
        raise ValueError("invalid Package URL subpath")
    subpath = "/".join(part for part in subpath_segments if part not in {"", ".", ".."})
    return Purl(
        package_type,
        "/".join(namespace) or None,
        name,
        _decode(version) or None,
        qualifiers or None,
        subpath or None,
    )


def purl_identity(value: str) -> str:
    """Canonical PURL without version, qualifiers, or subpath."""
    return parse_purl(value).identity
