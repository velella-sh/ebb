/**
 * Verifies that every EBB_ERROR_CODES entry can be triggered and is an EbbError with the expected code.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { EBB_ERROR_CODES, EbbError, docsLink } from "../../src/errors.js";
import { parsePurl } from "../../src/purl.js";
import { versContains } from "../../src/vers.js";
import { daysLeft } from "../../src/result.js";
import { required } from "../../src/required.js";
import { findPackageFileSync } from "../../src/package-files.js";
import { DataUpdateError } from "../../src/data-update.js";
import { DataPinError } from "../../src/data-source.js";
import { sourcesOf } from "../../src/sources-of.js";

function catchEbb(fn: () => unknown): EbbError {
  try {
    fn();
    throw new Error("Expected EbbError but nothing was thrown");
  } catch (err) {
    assert(err instanceof EbbError, `Expected EbbError, got: ${err}`);
    return err;
  }
}

describe("error codes reachable", () => {
  const coveredCodes = new Set<string>();

  it("invalid-purl is reachable", () => {
    const err = catchEbb(() => parsePurl("not-a-purl"));
    assert.equal(err.code, "invalid-purl");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("invalid-version is reachable", () => {
    const err = catchEbb(() => versContains("vers:npm/1.0.0", "not-valid!!!"));
    assert.equal(err.code, "invalid-version");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("invalid-date is reachable", () => {
    const err = catchEbb(() => daysLeft(null, "not-a-date"));
    assert.equal(err.code, "invalid-date");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("package-file-not-found is reachable", () => {
    const err = catchEbb(() => findPackageFileSync("nonexistent-file.xyz", pathToFileURL("/").href));
    assert.equal(err.code, "package-file-not-found");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("internal is reachable", () => {
    const err = catchEbb(() => required(undefined, "test-field"));
    assert.equal(err.code, "internal");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("data-update-failed is reachable", () => {
    const err = catchEbb(() => {
      throw new DataUpdateError("update failed");
    });
    assert.equal(err.code, "data-update-failed");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("data-unavailable is reachable", () => {
    const err = catchEbb(() => {
      throw new DataPinError("data unavailable");
    });
    assert.equal(err.code, "data-unavailable");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("invalid-data-version is reachable", () => {
    const err = catchEbb(() => {
      throw new DataPinError("malformed version string", true);
    });
    assert.equal(err.code, "invalid-data-version");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("rule-not-found is reachable", () => {
    const err = catchEbb(() => sourcesOf("nonexistent-test-rule-id"));
    assert.equal(err.code, "rule-not-found");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("offline is reachable", () => {
    const err = catchEbb(() => {
      throw new DataUpdateError("offline mode", "offline");
    });
    assert.equal(err.code, "offline");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("no-network is reachable", () => {
    const err = catchEbb(() => {
      throw new DataUpdateError("no network", "no-network");
    });
    assert.equal(err.code, "no-network");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("dns-failure is reachable", () => {
    const err = catchEbb(() => {
      throw new DataUpdateError("dns failure", "dns-failure");
    });
    assert.equal(err.code, "dns-failure");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("proxy-error is reachable", () => {
    const err = catchEbb(() => {
      throw new DataUpdateError("proxy error", "proxy-error");
    });
    assert.equal(err.code, "proxy-error");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("rate-limited is reachable", () => {
    const err = catchEbb(() => {
      throw new DataUpdateError("rate limit", "rate-limited");
    });
    assert.equal(err.code, "rate-limited");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("cache-read-only is reachable", () => {
    const err = catchEbb(() => {
      throw new DataUpdateError("cache directory is read-only", "cache-read-only");
    });
    assert.equal(err.code, "cache-read-only");
    assert(err instanceof EbbError);
    coveredCodes.add(err.code);
  });

  it("every code in EBB_ERROR_CODES is covered", () => {
    for (const code of EBB_ERROR_CODES) {
      assert.ok(coveredCodes.has(code), `Code "${code}" must have a reachability test`);
    }
  });

  it("docsLink returns correct anchor link for each code", () => {
    for (const code of EBB_ERROR_CODES) {
      assert.equal(docsLink(code), `https://velella.sh/ebb/errors/#${code}`);
    }
  });

  it("direct EbbError messages end with their docs link", () => {
    for (const code of EBB_ERROR_CODES) {
      const err = new EbbError(code, `Sample message for ${code}`);
      assert.ok(err.message.endsWith(docsLink(code)), `Message for ${code} must end with docs link: ${err.message}`);
    }
  });
});
