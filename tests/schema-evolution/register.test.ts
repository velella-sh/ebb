import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRegister, readRegister } from "../../tools/schema-evolution/register.js";

const example = {
  schema: "schemas/example.schema.json",
  pointer: "/properties/hint",
  description: "Old text field",
  replacement: "message",
  announcedIn: "1.1.0",
  removeIn: "2.0.0",
};

test("validates the checked-in register and a worked example", () => {
  readRegister(process.cwd());
  const register = { entries: [example], frozen: ["schemas/lifecycle/1.0/"] };
  assert.deepEqual(parseRegister(register), register);
  assert.throws(() => parseRegister({ ...register, entries: [{ ...example, pointer: "/~2" }] }), /Invalid/u);
  assert.throws(() => parseRegister({ ...register, frozen: ["schemas/lifecycle/../"] }), /Invalid/u);
  assert.throws(
    () => parseRegister({ ...register, entries: [example, { ...example, replacement: "other" }] }),
    /Duplicate/u,
  );
  assert.throws(() => parseRegister({ ...register, entries: [{ ...example, removeIn: "1.0.0" }] }), /must follow/u);
});
