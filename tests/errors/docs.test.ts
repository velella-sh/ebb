import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { docsLink, EBB_ERROR_CODES } from "../../src/errors.js";

it("documents the cause, fix, example and CLI exit for every public error anchor", async () => {
  const page = await readFile("docs/ERRORS.md", "utf8");
  assert.match(page, /^permalink: \/errors\/$/m);
  const sections = page.split(/^### /m).slice(1);
  for (const code of EBB_ERROR_CODES) {
    const section = sections.find((part) => part.startsWith(`\`${code}\`\n`));
    assert.ok(section, `missing section for ${code}`);
    assert.equal(docsLink(code), `https://velella.sh/ebb/errors/#${code}`);
    for (const field of ["Cause", "Fix", "Example", "CLI exit"]) {
      assert.ok(
        section.split("\n").some((line) => line.startsWith(`- **${field}:** `) && line.length > field.length + 8),
        `missing ${field} for ${code}`,
      );
    }
  }
});
