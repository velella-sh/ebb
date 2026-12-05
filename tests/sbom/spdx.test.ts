import assert from "node:assert/strict";
import test from "node:test";

import { enrichSbom } from "../../src/sbom/index.js";

const purl = "pkg:generic/python@3.10.14";
const eol = "https://velella.sh/ebb/api/v1/rules/python.runtime.eol-3.10-and-older.json";
const timestamp = "2026-10-01T00:00:00Z";

test("SPDX 2.3 keeps SPDX package data and adds a valid-until date and rule references", () => {
  const input = {
    spdxVersion: "SPDX-2.3",
    packages: [
      {
        SPDXID: "SPDXRef-python",
        name: "CPython",
        versionInfo: "3.10.14",
        licenseConcluded: "MIT",
        externalRefs: [{ referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: purl }],
      },
    ],
    relationships: [
      { relationshipType: "DESCRIBES", spdxElementId: "SPDXRef-DOCUMENT", relatedSpdxElement: "SPDXRef-python" },
    ],
  };
  const result = enrichSbom(input, "spdx");
  const document = result.document as typeof input & { packages: { validUntilDate?: string }[] };
  const pkg = document.packages[0];
  assert.equal(pkg?.validUntilDate, timestamp);
  assert.equal(pkg?.licenseConcluded, "MIT");
  assert.deepEqual(pkg?.externalRefs[0], input.packages[0]?.externalRefs[0]);
  assert.ok(pkg?.externalRefs.some((ref) => ref.referenceCategory === "OTHER" && ref.referenceLocator === eol));
  assert.deepEqual(document.relationships, input.relationships);
  assert.deepEqual(enrichSbom(document), result);
  assert.equal(
    JSON.stringify(enrichSbom(document, "spdx", new Date("2031-02-01T10:00:00Z")).document),
    JSON.stringify(document),
  );
});

test("SPDX 3.0 JSON-LD enriches packages identified by the software field or a packageUrl external identifier", () => {
  const input = {
    "@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld",
    "@graph": [
      { type: "software_Package", spdxId: "urn:example:python", name: "CPython", software_packageUrl: purl },
      {
        type: "software_Package",
        spdxId: "urn:example:python-other",
        name: "CPython",
        externalIdentifier: [{ type: "ExternalIdentifier", externalIdentifierType: "packageUrl", identifier: purl }],
        validUntilTime: "2026-10-05T12:30:00Z",
        supportLevel: ["limitedSupport"],
      },
      { type: "Relationship", spdxId: "urn:example:relationship" },
    ],
  };
  const result = enrichSbom(input);
  const document = result.document as typeof input & {
    "@graph": { externalRef?: { locator: string[]; externalRefType: string }[] }[];
  };
  const [pkg, supplied, relationship] = document["@graph"];
  assert.deepEqual(result.summary, { checked: 2, enriched: 2, notIdentified: [] });
  assert.equal(pkg?.validUntilTime, timestamp);
  assert.deepEqual(pkg?.supportLevel, ["endOfSupport"]);
  assert.ok(pkg?.externalRef?.some((ref) => ref.externalRefType === "eolNotice" && ref.locator[0] === eol));
  assert.equal(supplied?.validUntilTime, "2026-10-05T12:30:00Z");
  assert.deepEqual(supplied?.supportLevel, ["limitedSupport"]);
  assert.deepEqual(relationship, input["@graph"][2]);
  assert.deepEqual(enrichSbom(document), result);
  assert.equal(
    JSON.stringify(enrichSbom(document, "spdx", new Date("2031-02-01T10:00:00Z")).document),
    JSON.stringify(document),
  );
});

const spdx3Context = "https://spdx.org/rdf/3.0.1/spdx-context.jsonld";
const packageId = "urn:example:python";
const annotatorId = "urn:ebb:lifecycle:annotator";
const annotationId = "urn:ebb:lifecycle:annotation:urn%3Aexample%3Apython:python.runtime.eol-3.10-and-older";
const fixedTime = new Date("2030-01-01T10:00:00Z");
const packageNode = { type: "software_Package", spdxId: packageId, name: "CPython", software_packageUrl: purl };

test("SPDX 3.0.1 adds a graph only when compact package enrichment introduces graph nodes", () => {
  const input = { "@context": spdx3Context, ...packageNode, description: "Producer detail" };
  const untouched = structuredClone(input);
  const result = enrichSbom(input, "spdx", fixedTime);
  const graph = result.document["@graph"] as Record<string, unknown>[];
  assert.equal(result.document["@context"], spdx3Context);
  assert.deepEqual(result.summary, { checked: 1, enriched: 1, notIdentified: [] });
  assert.deepEqual(
    graph.slice(0, 2).map((node) => node.spdxId),
    [packageId, annotatorId],
  );
  assert.ok(graph.slice(2).every((node) => node.type === "Annotation" && node.subject === packageId));
  assert.ok(graph.some((node) => node.spdxId === annotationId));
  assert.equal(graph[0]?.description, "Producer detail");
  assert.equal(graph[0]?.validUntilTime, timestamp);
  assert.equal(graph[2]?.subject, packageId);
  assert.deepEqual(input, untouched);
  assert.deepEqual(enrichSbom(result.document, "spdx", new Date("2031-02-01T10:00:00Z")), result);

  const noMatch = { ...input, software_packageUrl: "pkg:npm/ebb-test-unknown@3.10.14" };
  assert.deepEqual(enrichSbom(noMatch).document, noMatch);
});

test("SPDX 3.0.1 registers and refreshes annotations in the document's explicit membership", () => {
  const otherId = "urn:example:producer";
  const existing = [{ "@id": packageId }, otherId];
  const input = {
    "@context": spdx3Context,
    "@graph": [
      { type: ["SpdxDocument"], spdxId: "urn:example:document", element: existing },
      { ...packageNode },
      { type: "SoftwareAgent", spdxId: otherId },
    ],
  };
  const result = enrichSbom(input, "spdx", fixedTime);
  const graph = result.document["@graph"] as (typeof input)["@graph"];
  const annotationIds = graph.filter((node) => node.type === "Annotation").map(({ spdxId }) => spdxId);
  assert.ok(annotationIds.includes(annotationId));
  assert.deepEqual(graph[0]?.element, [...existing, annotatorId, ...annotationIds]);
  assert.deepEqual(enrichSbom(result.document, "spdx", new Date("2031-02-01T10:00:00Z")), result);

  const changedPackage = graph.find((entry) => entry.spdxId === packageId);
  assert.ok(changedPackage && "software_packageUrl" in changedPackage);
  changedPackage.software_packageUrl = "pkg:npm/ebb-test-unknown@3.10.14";
  const refreshed = enrichSbom(result.document).document["@graph"] as typeof graph;
  assert.deepEqual(refreshed[0]?.element, [...existing, annotatorId]);
  assert.ok(refreshed.every((entry) => entry.type !== "Annotation"));
});
