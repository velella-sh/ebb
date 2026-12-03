import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceLine, SourceError } from "../../src/validate/locations.js";
import { tomlSource } from "../../src/validate/toml.js";

test("the TOML reader parses the declaration subset and skips other tables", () => {
  const lines = [
    "[project]",
    'name = "Example_Tool"',
    'description = """',
    "[tool.lifecycle]",
    '"""',
    '[tool."something"]',
    'ignored = "stuff"',
    "[tool.lifecycle]",
    'policy = "https://example.test/support#contact" # package policy',
    "[[tool.lifecycle.lines]]",
    "versions = 'vers:pypi/>=2.0|<3.0'",
    'endOfSupport = { date = "2026-01-03", planned = true }',
  ];
  const source = tomlSource("pyproject.toml", lines.join("\n"));
  assert.deepEqual(JSON.parse(JSON.stringify(source.input)), {
    project: { name: "Example_Tool" },
    tool: {
      lifecycle: {
        policy: "https://example.test/support#contact",
        lines: [
          {
            versions: "vers:pypi/>=2.0|<3.0",
            endOfSupport: { date: "2026-01-03", planned: true },
          },
        ],
      },
    },
  });
  assert.equal(sourceLine(source.lines, "/tool/lifecycle/lines/0/endOfSupport/date"), 12);
});

test("the TOML reader locates unsupported syntax and duplicate keys", () => {
  for (const [invalid, line] of [
    ["[tool.lifecycle]\nlines = []", 2],
    ['[tool.lifecycle]\npolicy = """\nmultiline\n"""', 2],
    ['[tool.lifecycle]\npolicy = "one"\npolicy = "two"', 3],
    ['[tool.lifecycle]\n[[tool.lifecycle.lines]]\nendOfSupport = { date = "2026-01-03", }', 3],
    ["[tool.lifecycle]\n[tool.lifecycle.lines]", 2],
    ["[[tool.lifecycle.lines]]", 1],
    ['[tool."lifecycle"]', 1],
    ["[tool . lifecycle]", 1],
  ] as const) {
    assert.throws(
      () => tomlSource("pyproject.toml", invalid),
      (error) => error instanceof SourceError && error.file === "pyproject.toml" && error.line === line,
      invalid,
    );
  }
});
