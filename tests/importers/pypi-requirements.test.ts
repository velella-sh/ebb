import assert from "node:assert/strict";
import { test } from "node:test";
import { baseDependencies } from "../../tools/importers/pypi-requirements.js";

test("keeps only dependencies a base install can pull in", () => {
  const requirements = [
    "Zope.Interface>=5",
    "plain (>=1.0,<2,) ; python_version >= '3.9'",
    "old ; python_version < '3.0'",
    "extra-only ; extra == 'dev'",
    'windows ; sys_platform == "win32" and python_version >= "3.8"',
    'patch ; python_full_version <= "3.9.0"',
    "either ; (extra == 'x' or python_version ~= '3.9') and python_version != '3.8.*'",
    "direct @ https://example.invalid/a.whl ; python_version in '3.9 3.10'",
    "not a requirement",
    "broken ; python_version >=",
  ];
  assert.deepEqual(baseDependencies(requirements, ["3.9"]), [
    "direct",
    "either",
    "patch",
    "plain",
    "windows",
    "zope-interface",
  ]);
});
