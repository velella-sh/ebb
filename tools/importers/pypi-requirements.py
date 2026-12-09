"""Read base-install dependency names from batches of PyPI Requires-Dist values."""

import json
import re
import sys

try:
    from packaging.markers import Marker
    from packaging.requirements import InvalidRequirement, Requirement
    from packaging.utils import canonicalize_name
except ImportError:
    from pip._vendor.packaging.markers import Marker
    from pip._vendor.packaging.requirements import InvalidRequirement, Requirement
    from pip._vendor.packaging.utils import canonicalize_name


def possible(terms, environment):
    """Treat platform-dependent predicates as possible on some platform."""
    alternatives = [True]
    for term in terms:
        if term == "or":
            alternatives.append(True)
        elif term == "and":
            continue
        elif isinstance(term, list):
            alternatives[-1] &= possible(term, environment)
        else:
            left, operator, right = term
            if any(part.serialize() in environment for part in (left, right)):
                expression = " ".join(part.serialize() for part in (left, operator, right))
                alternatives[-1] &= Marker(expression).evaluate(environment)
    return any(alternatives)


def dependencies(requirements, minors):
    names = set()
    for value in requirements:
        try:
            requirement = Requirement(value)
        except InvalidRequirement:
            continue
        marker = requirement.marker
        if marker is not None:
            # Try patch zero and both sides of any explicit patch boundary.
            patches = {0, 1}
            for patch in re.findall(r"\b\d+\.\d+\.(\d+)\b", str(marker)):
                number = int(patch)
                patches.update((max(0, number - 1), number, number + 1))
            if not any(
                possible(marker._markers, {
                    "extra": "",
                    "python_version": minor,
                    "python_full_version": f"{minor}.{patch}",
                })
                for minor in minors
                for patch in patches
            ):
                continue
        names.add(canonicalize_name(requirement.name))
    return sorted(names)


versions, batch = json.load(sys.stdin)
json.dump([dependencies(requirements, versions) for requirements in batch], sys.stdout)
