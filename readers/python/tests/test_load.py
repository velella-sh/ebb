import hashlib
import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from velella_ebb import load

ROOT = Path(__file__).resolve().parents[3]


class LoadTests(unittest.TestCase):
    def test_registry_path(self):
        reader = load(ROOT / "registry" / "npm.json")
        self.assertEqual(reader.check("pkg:npm/next", "12.3.4").status, "affected")

    def test_bundle_v1_and_v2(self):
        registry = json.loads((ROOT / "registry" / "npm.json").read_text())
        filename = "registry/npm.json"

        def file_integrity():
            content = json.dumps(
                registry, ensure_ascii=False, sort_keys=True, separators=(",", ":")
            ).encode()
            digest = hashlib.sha256(content).hexdigest()
            line = f"{filename} {digest}"
            content_digest = (
                "sha256:" + hashlib.sha256((line + "\n").encode()).hexdigest()
            )
            return len(content), digest, line, content_digest

        provenance = registry["rules"][0]["provenance"]
        method = provenance.pop("method")
        size, digest, line, content_digest = file_integrity()
        manifest = {
            "schemaVersion": "ebb.data-bundle.v1",
            "version": "2026.01.01",
            "createdAt": "2026-01-01T00:00:00Z",
            "minimumEbbVersion": "0.2.0",
            "contentDigest": content_digest,
            "files": [
                {
                    "path": filename,
                    "kind": "registry",
                    "schemaVersion": "ebb.registry.v2",
                    "ecosystem": "npm",
                    "rules": len(registry["rules"]),
                    "maxReviewAgeDays": registry.get("freshness", {}).get(
                        "maxReviewAgeDays", 180
                    ),
                    "sha256": digest,
                    "bytes": size,
                }
            ],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bundle.json"
            bundle = {"manifest": manifest, "files": {filename: registry}}
            path.write_text(json.dumps(bundle))
            self.assertEqual(
                load(path).check("pkg:npm/next", "12.3.4").status, "affected"
            )
            manifest.update(
                schemaVersion="ebb.data-bundle.v2",
                sequence=1,
                digestList=[line],
                digests={filename: digest},
            )
            path.write_text(json.dumps(bundle))
            with self.assertRaisesRegex(ValueError, "rule provenance"):
                load(path)
            provenance["method"] = method
            size, digest, line, content_digest = file_integrity()
            manifest.update(
                contentDigest=content_digest,
                digestList=[line],
                digests={filename: digest},
            )
            manifest["files"][0].update(sha256=digest, bytes=size)
            path.write_text(json.dumps(bundle))
            transport = hashlib.sha256(path.read_bytes()).hexdigest()
            self.assertEqual(
                load(path, expected_sha256=transport)
                .check("pkg:npm/next", "12.3.4")
                .status,
                "affected",
            )
            with self.assertRaisesRegex(ValueError, "transport SHA-256"):
                load(path, expected_sha256="0" * 64)
            content_digest = manifest["contentDigest"]
            manifest["contentDigest"] = "sha256:" + "0" * 64
            path.write_text(json.dumps(bundle))
            with self.assertRaisesRegex(ValueError, "content digest"):
                load(path)
            manifest["contentDigest"] = content_digest
            registry["rules"][0]["title"] += " altered"
            path.write_text(json.dumps(bundle))
            with self.assertRaisesRegex(ValueError, "file integrity"):
                load(path)

    def test_real_builder_bundle_when_provided(self):
        bundle = os.environ.get("EBB_TEST_BUILT_BUNDLE")
        if bundle:
            self.assertEqual(
                load(bundle).check("pkg:npm/next", "12.3.4").status, "affected"
            )

    def test_caller_supplied_url(self):
        registry = (ROOT / "registry" / "npm.json").read_bytes()
        digest = hashlib.sha256(registry).hexdigest()

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(registry)

            def log_message(self, *_):
                pass

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                reader = load(
                    f"http://127.0.0.1:{server.server_port}/registry.json",
                    expected_sha256=digest,
                )
                self.assertEqual(
                    reader.check("pkg:npm/next", "12.3.4").status, "affected"
                )
            finally:
                server.shutdown()
                thread.join()
