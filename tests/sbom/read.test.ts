import assert from "node:assert/strict";
import test from "node:test";

import { parseCheckAllInput } from "../../src/cli/input.js";
import { predictEol } from "../../src/predict.js";
import { checkSbom, enrichSbom, readSbom } from "../../src/sbom/index.js";

const python = "pkg:generic/python@3.10.14";
const golang = "pkg:generic/golang@1.26.0";
const timestamp = new Date("2026-10-01T00:00:00Z");

const cyclonedx = {
  bomFormat: "CycloneDX",
  specVersion: "1.6",
  version: 1,
  metadata: { component: { type: "application", name: "app", "bom-ref": "app", purl: "pkg:npm/app@1.0.0" } },
  components: [
    {
      type: "library",
      name: "CPython",
      "bom-ref": "py",
      purl: python,
      components: [{ type: "library", name: "nested", version: "2.0.0", purl: "pkg:npm/nested" }],
    },
    { type: "library", name: "go", purl: "pkg:generic/golang", version: "1.26.0" },
    { type: "library", name: "no-purl", version: "1.0.0" },
  ],
};

const spdx2 = {
  spdxVersion: "SPDX-2.3",
  packages: [
    { SPDXID: "SPDXRef-a", name: "none", versionInfo: "1" },
    {
      SPDXID: "SPDXRef-py",
      name: "CPython",
      versionInfo: "3.10.14",
      externalRefs: [
        { referenceCategory: "SECURITY", referenceType: "cpe23Type", referenceLocator: "cpe:2.3:a:x" },
        { referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: "pkg:generic/python" },
      ],
    },
  ],
};

const spdx3 = {
  "@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld",
  "@graph": [
    { type: "SpdxDocument", spdxId: "urn:doc" },
    { type: "software_Package", spdxId: "urn:py", name: "CPython", software_packageUrl: python },
    {
      type: "software_Package",
      spdxId: "urn:go",
      name: "go",
      software_packageVersion: "1.26.0",
      externalIdentifier: [
        { type: "ExternalIdentifier", externalIdentifierType: "cpe23", identifier: "cpe:2.3:a:x" },
        { type: "ExternalIdentifier", externalIdentifierType: "packageUrl", identifier: "pkg:generic/golang" },
      ],
    },
  ],
};

test("CycloneDX components keep exact purls and JSON Pointers, including nested ones", () => {
  const read = readSbom(cyclonedx);
  assert.equal(read.format, "cyclonedx");
  assert.deepEqual(
    read.components.map(({ name, purl, version, pointer, purlPointer, versionPointer }) => ({
      name,
      purl,
      version,
      pointer,
      purlPointer,
      versionPointer,
    })),
    [
      {
        name: "app",
        purl: "pkg:npm/app@1.0.0",
        version: undefined,
        pointer: "/metadata/component",
        purlPointer: "/metadata/component/purl",
        versionPointer: undefined,
      },
      {
        name: "CPython",
        purl: python,
        version: undefined,
        pointer: "/components/0",
        purlPointer: "/components/0/purl",
        versionPointer: undefined,
      },
      {
        name: "go",
        purl: "pkg:generic/golang",
        version: "1.26.0",
        pointer: "/components/1",
        purlPointer: "/components/1/purl",
        versionPointer: "/components/1/version",
      },
      {
        name: "no-purl",
        purl: undefined,
        version: "1.0.0",
        pointer: "/components/2",
        purlPointer: undefined,
        versionPointer: "/components/2/version",
      },
      {
        name: "nested",
        purl: "pkg:npm/nested",
        version: "2.0.0",
        pointer: "/components/0/components/0",
        purlPointer: "/components/0/components/0/purl",
        versionPointer: "/components/0/components/0/version",
      },
    ],
  );
  for (const { pointer, purlPointer } of read.components) {
    assert.ok(resolve(cyclonedx, pointer));
    if (purlPointer) assert.equal(typeof resolve(cyclonedx, purlPointer), "string");
  }
});

test("SPDX 2.3 purls come from the PACKAGE-MANAGER reference at its own pointer", () => {
  const read = readSbom(JSON.stringify(spdx2));
  assert.equal(read.format, "spdx2");
  assert.equal(read.specVersion, "SPDX-2.3");
  assert.deepEqual(read.components[0], {
    name: "none",
    id: "SPDXRef-a",
    version: "1",
    pointer: "/packages/0",
    versionPointer: "/packages/0/versionInfo",
    predictions: [],
  });
  assert.equal(read.components[1]?.purlPointer, "/packages/1/externalRefs/1/referenceLocator");
  assert.equal(resolve(spdx2, read.components[1]!.purlPointer!), "pkg:generic/python");
});

test("SPDX 3 reads graph packages, both purl fields, and a compact standalone package", () => {
  const read = readSbom(spdx3);
  assert.equal(read.format, "spdx3");
  assert.equal(read.specVersion, "3.0.1");
  assert.deepEqual(
    read.components.map(({ id, pointer, purlPointer, versionPointer }) => ({
      id,
      pointer,
      purlPointer,
      versionPointer,
    })),
    [
      { id: "urn:py", pointer: "/@graph/1", purlPointer: "/@graph/1/software_packageUrl", versionPointer: undefined },
      {
        id: "urn:go",
        pointer: "/@graph/2",
        purlPointer: "/@graph/2/externalIdentifier/1/identifier",
        versionPointer: "/@graph/2/software_packageVersion",
      },
    ],
  );
  const compact = readSbom({ "@context": spdx3["@context"], ...spdx3["@graph"][1] });
  assert.deepEqual(
    compact.components.map(({ pointer, purlPointer }) => ({ pointer, purlPointer })),
    [{ pointer: "", purlPointer: "/software_packageUrl" }],
  );
});

test("pointers escape ~ and / in keys and unsupported inputs fail clearly", () => {
  assert.throws(() => readSbom("<bom/>"), /XML is not supported/u);
  assert.throws(() => readSbom("SPDXVersion: SPDX-2.3\n"), /tag-value is not supported/u);
  assert.throws(() => readSbom("{"), /Expected a JSON SBOM/u);
  assert.throws(() => readSbom({ bomFormat: "CycloneDX", specVersion: "1.1" }), /Expected CycloneDX/u);
  assert.throws(() => readSbom(cyclonedx, { format: "spdx" }), /Expected CycloneDX/u);
  assert.equal(readSbom(spdx2, { format: "spdx" }).format, "spdx2");
  const before = JSON.stringify(cyclonedx);
  readSbom(cyclonedx);
  assert.equal(JSON.stringify(cyclonedx), before);
});

test("CycloneDX 1.2 is read and checked, but not enriched", () => {
  const bom = { ...cyclonedx, specVersion: "1.2" };
  assert.equal(readSbom(bom).specVersion, "1.2");
  assert.deepEqual(checkSbom(bom).summary, checkSbom(cyclonedx).summary);
  assert.deepEqual(parseCheckAllInput(JSON.stringify(bom)), parseCheckAllInput(JSON.stringify(cyclonedx)));
  assert.ok(parseCheckAllInput(JSON.stringify(bom)).length > 0);
  assert.throws(() => enrichSbom(bom), /Expected CycloneDX 1\.3/u);
});

test("checkSbom keeps each verdict on its component and lists unidentified ones", () => {
  const checked = checkSbom(cyclonedx);
  assert.equal(checked.components.length, 5);
  const py = checked.components.find(({ component }) => component.pointer === "/components/0");
  assert.equal(py?.purl, python);
  assert.equal(py?.release, "3.10.14");
  assert.equal(py?.result?.status, "end-of-life");
  assert.equal(checked.summary.total, checked.components.filter(({ result }) => result).length);
  assert.deepEqual(
    checked.unidentified.map(({ pointer }) => pointer),
    ["/components/2"],
  );
  assert.equal(checked.components.find(({ component }) => component.name === "no-purl")?.result, undefined);
  for (const document of [spdx2, spdx3]) {
    const result = checkSbom(document);
    const first = result.components.find(({ component }) => component.name === "CPython");
    assert.equal(first?.result?.status, "end-of-life");
  }
});

test("checkSbom accepts a caller-owned instance and omits predictions for it", () => {
  const calls: { purl: string; version: string }[][] = [];
  const ebb = {
    checkAll(items: Iterable<{ purl: string; version: string }>) {
      const list = [...items];
      calls.push(list);
      const results = list.map(({ version }) => ({ schemaVersion: "1", status: "ok", matches: [], version }));
      return { results, summary: { total: list.length, byStatus: {}, byEvent: {}, errors: 0 } };
    },
  };
  const checked = checkSbom(spdx3, { ebb: ebb as never });
  assert.deepEqual(calls, [
    [
      { purl: python, version: "3.10.14" },
      { purl: "pkg:generic/golang", version: "1.26.0" },
    ],
  ]);
  assert.equal(checked.components[1]?.result?.status, "ok");
  assert.equal(checked.components[1]?.prediction, undefined);
});

const stored = predictEol("pkg:generic/golang", "1.26.0");

test("predictions round-trip through every supported JSON format", () => {
  assert.ok(stored);
  const formats = {
    cyclonedx: {
      bomFormat: "CycloneDX",
      specVersion: "1.6",
      version: 1,
      components: [
        { type: "library", name: "go", purl: golang },
        { type: "library", name: "py", purl: python },
      ],
    },
    spdx2: {
      spdxVersion: "SPDX-2.3",
      packages: [
        {
          SPDXID: "SPDXRef-go",
          name: "go",
          versionInfo: "1.26.0",
          externalRefs: [
            { referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: "pkg:generic/golang" },
          ],
        },
      ],
    },
    spdx3: {
      "@context": spdx3["@context"],
      "@graph": [{ type: "software_Package", spdxId: "urn:go", name: "go", software_packageUrl: golang }],
    },
  };
  for (const [name, input] of Object.entries(formats)) {
    const { document } = enrichSbom(input, undefined, timestamp, { predictions: true });
    const read = readSbom(document);
    assert.deepEqual(read.components[0]?.predictions, [stored], name);
    assert.deepEqual(readSbom(input).components[0]?.predictions, [], name);
    // Refreshing is stable, and a later run without the option keeps the stored prediction.
    const again = enrichSbom(document, undefined, new Date("2031-01-01T00:00:00Z"), { predictions: true }).document;
    assert.equal(JSON.stringify(again), JSON.stringify(document), name);
    const plain = enrichSbom(document, undefined, timestamp).document;
    assert.deepEqual(readSbom(plain).components[0]?.predictions, [stored], name);
    assert.deepEqual(checkSbom(document).components[0]?.prediction, stored, name);
  }
});

test("a prediction is removed when it no longer applies and foreign content is preserved", () => {
  const input = {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    version: 1,
    components: [{ type: "library", name: "go", purl: golang, properties: [{ name: "other", value: "keep" }] }],
  };
  const withPrediction = enrichSbom(input, undefined, timestamp, { predictions: true }).document as typeof input;
  assert.deepEqual(withPrediction.components[0]?.properties?.[0], { name: "other", value: "keep" });
  const outdated = structuredClone(withPrediction);
  outdated.components[0]!.purl = "pkg:generic/golang@0.1.0";
  const refreshed = enrichSbom(outdated, undefined, timestamp, { predictions: true }).document as typeof input;
  assert.deepEqual(readSbom(refreshed).components[0]?.predictions, []);
  assert.deepEqual(refreshed.components[0]?.properties?.[0], { name: "other", value: "keep" });
  assert.ok(withPrediction.components[0]?.properties?.some(({ name }) => name === "ebb:lifecycle:prediction"));
  assert.ok(!refreshed.components[0]?.properties?.some(({ name }) => name === "ebb:lifecycle:prediction"));
  assert.deepEqual(enrichSbom(input, undefined, timestamp).document, input);
});

function resolve(document: unknown, pointer: string): unknown {
  return pointer
    .split("/")
    .slice(1)
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce((node: any, part) => node[part], document);
}
