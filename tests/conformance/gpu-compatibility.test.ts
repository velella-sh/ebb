import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { requirementsOf, supports, type GpuCompatibilityQuery } from "../../src/compat.js";
import { checkProducer } from "../../src/conformance/producer.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const directory = "tests/conformance/gpu-compatibility";
const torch: GpuCompatibilityQuery = {
  subject: "pkg:pypi/torch",
  version: "2.5.1",
  os: "linux",
  build: "cu121",
};

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  const { validateGpuCompatibility } = await standaloneValidators();
  assert.equal(validateGpuCompatibility(positive), true);
  assert.equal(validateGpuCompatibility(negative), false);
  assert.ok((await checkProducer(negative, "2026-12-23")).some((issue) => issue.includes("/status")));
});

test("a driver just below the documented minimum fails and a CPU build needs none", async () => {
  const { validateGpuCompatibility } = await standaloneValidators();
  const ask = (query: GpuCompatibilityQuery) => {
    const result = supports(query);
    assert.equal(validateGpuCompatibility(result), true, JSON.stringify(result));
    return result;
  };
  assert.equal(ask({ ...torch, driver: "530.30.02" }).driver?.mode, "toolkit");
  const minor = ask({ ...torch, driver: "525" });
  assert.equal(minor.status, "supported");
  assert.equal(minor.driver?.mode, "minor-version");
  assert.ok(minor.caveats.length > 1);
  assert.equal(ask({ ...torch, driver: "524.99" }).status, "not-supported");
  const cpu = ask({ ...torch, build: "cpu" });
  assert.equal(cpu.status, "not-required");
  assert.equal(cpu.requirement, null);
  assert.equal(ask(torch).status, "unknown");
  assert.equal(ask({ ...torch, build: "cu999", driver: "600" }).status, "unknown");
  assert.equal(ask({ subject: "pkg:pypi/torch", version: "2.5.1", os: "linux", driver: "600" }).status, "unknown");

  const tensorflow: GpuCompatibilityQuery = {
    subject: "pkg:pypi/tensorflow",
    version: "2.17.0",
    os: "linux",
    driver: "550",
  };
  assert.deepEqual(ask(tensorflow).requirement, { cuda: "12.3", cudnn: "8.9", runtime: "tested-configuration" });
  assert.equal(ask({ ...tensorflow, cuda: "11.8" }).status, "unknown");
  assert.equal(ask({ ...tensorflow, cudnn: "9.3" }).status, "unknown");
  assert.equal(ask({ ...tensorflow, os: "windows" }).status, "unknown");
  assert.equal(requirementsOf("pkg:pypi/torch", "2.5.1").length, 3);
});

test("invalid versions and operating systems are rejected", () => {
  assert.throws(() => supports({ ...torch, driver: "latest" }), { code: "invalid-version" });
  assert.throws(() => supports({ ...torch, os: "macos" as "linux" }), { code: "invalid-version" });
});

test("shared gpu-compatibility fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok gpu-compatibility typescript/m);
  assert.match(go, /^ok gpu-compatibility go/m);
  assert.match(python, /^ok gpu-compatibility python/m);
});
