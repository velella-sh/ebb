"""Read release history vectors from the installed Ebb CLI."""
import json
from pathlib import Path
import subprocess
import sys


def verify(binary, vector):
    output = subprocess.check_output(
        ["node", binary, "versions", vector["purl"], "--as-of", vector["asOf"], "--json"],
        text=True,
    )
    actual = json.loads(output)
    if actual.get("versionCommand") != vector.get("versionCommand"):
        raise ValueError(f"{vector['name']}: unexpected version command")
    if ("history" in actual) != ("lines" in vector):
        raise ValueError(f"{vector['name']}: unexpected history presence")
    if "history" in actual:
        by_id = {line["id"]: line for line in actual["history"]["lines"]}
        for expected in vector["lines"]:
            if by_id.get(expected["id"]) != expected:
                raise ValueError(f"{vector['name']}: unexpected release bounds for {expected['id']}")


def main():
    vector_path, binary = sys.argv[1:]
    vectors = json.loads(Path(vector_path).read_text(encoding="utf-8"))
    for vector in vectors:
        verify(binary, vector)
    print(f"Python read {len(vectors)} release history vectors")


if __name__ == "__main__":
    main()
