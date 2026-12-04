"""Create the portable Ebb Lifecycle Format conformance release archive."""

import gzip
import hashlib
import json
from pathlib import Path
import sys
import tarfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
output = Path(sys.argv[1])
output.mkdir(parents=True, exist_ok=True)
archive = output / f"ebb-conformance-{version}.tar.gz"
with archive.open("wb") as raw, gzip.GzipFile(fileobj=raw, filename="", mode="wb", mtime=0) as zipped:
    with tarfile.open(fileobj=zipped, mode="w") as tar:
        files = [*root.glob("conformance/**/*"), *root.glob("schemas/lifecycle/*.schema.json")]
        for path in sorted(path for path in files if path.is_file()):
            info = tar.gettarinfo(path, arcname=str(path.relative_to(root)))
            info.mtime = info.uid = info.gid = 0
            info.mode = 0o644
            info.uname = info.gname = ""
            with path.open("rb") as source:
                tar.addfile(info, source)
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix(archive.suffix + ".sha256").write_text(f"{checksum}  {archive.name}\n", encoding="ascii")
