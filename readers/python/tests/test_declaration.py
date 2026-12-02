import json
import tempfile
import unittest
from pathlib import Path

from velella_ebb import DeclarationError, read_declaration


class DeclarationTests(unittest.TestCase):
    def test_python_manifest_discovery_and_conflict(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "pyproject.toml").write_text(
                '[project]\nname = "Example_Tool"\n[tool.lifecycle]\n'
                '[[tool.lifecycle.lines]]\nversions = "vers:pypi/>=1.0|<2.0"\n'
                'endOfSupport = "2026-03-01"\n'
            )
            declaration = read_declaration(root)
            self.assertEqual(declaration["component"], "pkg:pypi/example-tool")
            file = root / "lifecycle.json"
            file.write_text(json.dumps(declaration))
            self.assertEqual(read_declaration(root), declaration)
            declaration["lines"][0]["endOfSupport"] = "2026-03-02"
            file.write_text(json.dumps(declaration))
            with self.assertRaisesRegex(DeclarationError, "ELF-DECLARATION-05"):
                read_declaration(root)

    def test_npm_reference_cannot_follow_symlink_outside_project(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            root = parent / "project"
            root.mkdir()
            (parent / "outside.json").write_text("{}")
            (root / "inside.json").symlink_to(parent / "outside.json")
            (root / "package.json").write_text(
                '{"name":"example","lifecycle":"inside.json"}'
            )
            with self.assertRaisesRegex(DeclarationError, "ELF-DECLARATION-04"):
                read_declaration(root, format_="npm")
