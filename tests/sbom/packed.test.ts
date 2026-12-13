import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { packageTarball } from "../package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const python = "pkg:generic/python@3.10.14";
const golang = "pkg:generic/golang@1.26.0";

const fixtures = {
  cyclonedx: {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    version: 1,
    components: [
      { type: "library", name: "CPython", purl: python },
      { type: "library", name: "Go", purl: "pkg:generic/golang", version: "1.26.0" },
    ],
  },
  "spdx-2.3": {
    spdxVersion: "SPDX-2.3",
    packages: [
      {
        SPDXID: "SPDXRef-python",
        name: "CPython",
        versionInfo: "3.10.14",
        externalRefs: [
          { referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: "pkg:generic/python" },
        ],
      },
      {
        SPDXID: "SPDXRef-go",
        name: "Go",
        versionInfo: "1.26.0",
        externalRefs: [
          { referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: "pkg:generic/golang" },
        ],
      },
    ],
  },
  "spdx-3.0": {
    "@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld",
    "@graph": [
      { type: "software_Package", spdxId: "urn:example:python", name: "CPython", software_packageUrl: python },
      {
        type: "software_Package",
        spdxId: "urn:example:go",
        name: "Go",
        externalIdentifier: [{ type: "ExternalIdentifier", externalIdentifierType: "packageUrl", identifier: golang }],
      },
    ],
  },
};

const expected = {
  cyclonedx: { pointers: ["/components/0", "/components/1"], purls: ["/components/0/purl", "/components/1/purl"] },
  "spdx-2.3": {
    pointers: ["/packages/0", "/packages/1"],
    purls: ["/packages/0/externalRefs/0/referenceLocator", "/packages/1/externalRefs/0/referenceLocator"],
  },
  "spdx-3.0": {
    pointers: ["/@graph/0", "/@graph/1"],
    purls: ["/@graph/0/software_packageUrl", "/@graph/1/externalIdentifier/0/identifier"],
  },
};

const consumer = `
import { readFileSync } from "node:fs";
import { checkSbom, enrichSbom, readSbom } from "@velella/ebb/sbom";
const out = {};
for (const name of ${JSON.stringify(Object.keys(fixtures))}) {
  const bom = JSON.parse(readFileSync(name + ".json", "utf8"));
  const read = readSbom(bom);
  const checked = checkSbom(bom);
  const { document } = enrichSbom(bom, undefined, new Date("2026-12-01T00:00:00Z"), { predictions: true });
  const roundTrip = readSbom(document);
  out[name] = {
    format: read.format,
    components: checked.components.map(({ component, purl, release, result, prediction }) => ({
      pointer: component.pointer,
      purlPointer: component.purlPointer,
      declared: component.purl,
      purl,
      release,
      status: result?.status,
      prediction,
      stored: roundTrip.components.find((entry) => entry.pointer === component.pointer)?.predictions,
    })),
    untouched: readSbom(bom).components.every((component) => component.predictions.length === 0),
  };
}
console.log(JSON.stringify(out));
`;

test("a clean consumer reads, checks and round-trips predictions for each SBOM family from the packed package", () => {
  const root = mkdtempSync(join(tmpdir(), "ebb-packed-sbom-"));
  try {
    const tarball = packageTarball(resolve("."), root);
    const app = join(root, "app");
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, "package.json"), JSON.stringify({ name: "sbom-consumer", private: true, type: "module" }));
    execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
      cwd: app,
      stdio: "pipe",
    });
    for (const [name, bom] of Object.entries(fixtures)) writeFileSync(join(app, `${name}.json`), JSON.stringify(bom));
    writeFileSync(join(app, "consumer.mjs"), consumer);
    const stdout = execFileSync(process.execPath, ["consumer.mjs"], {
      cwd: app,
      encoding: "utf8",
      env: { ...process.env, EBB_OFFLINE: "1" },
    });
    const result = JSON.parse(stdout) as Record<
      string,
      {
        format: string;
        untouched: boolean;
        components: {
          pointer: string;
          purlPointer: string;
          declared: string;
          purl: string;
          release: string;
          status: string;
          prediction?: { purl: string; line: string };
          stored: unknown[];
        }[];
      }
    >;
    for (const [name, want] of Object.entries(expected)) {
      const got = result[name]!;
      assert.equal(got.untouched, true, name);
      assert.deepEqual(
        got.components.map(({ pointer }) => pointer),
        want.pointers,
        name,
      );
      assert.deepEqual(
        got.components.map(({ purlPointer }) => purlPointer),
        want.purls,
        name,
      );
      const [py, go] = got.components;
      assert.equal(py?.purl.split("@")[0], "pkg:generic/python", name);
      assert.equal(py?.release, "3.10.14", name);
      assert.equal(py?.status, "end-of-life", name);
      assert.equal(py?.prediction, undefined, name);
      assert.equal(go?.purl.split("@")[0], "pkg:generic/golang", name);
      assert.equal(go?.release, "1.26.0", name);
      assert.equal(go?.status, "ok", name);
      assert.equal(go?.prediction?.purl, "pkg:generic/golang", name);
      assert.equal(go?.prediction?.line, "1.26", name);
      assert.deepEqual(go?.stored, [go?.prediction], name);
      assert.deepEqual(py?.stored, [], name);
    }
    assert.deepEqual(
      Object.values(result).map(({ format }) => format),
      ["cyclonedx", "spdx2", "spdx3"],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
