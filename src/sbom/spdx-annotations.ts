import { type Evidence, type JsonRecord, isRecord, profilePrefix, records, spdxHasType } from "./model.js";

const author = "urn:ebb:lifecycle:annotator";
const annotationPrefix = "urn:ebb:lifecycle:annotation:";
const spdx2Annotator = "Organization: Ebb";

function statement({ ruleId, event, url, evidenceUrls, date, replacement }: Evidence): string {
  return JSON.stringify({ profile: profilePrefix, ruleId, event, ruleUrl: url, evidenceUrls, date, replacement });
}

function isStatement(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(`{"profile":"${profilePrefix}",`);
}

export function annotateSpdx2(pkg: JsonRecord, evidence: Evidence[], timestamp: string): void {
  if (pkg.annotations === undefined && !evidence.length) return;
  const annotations = records(pkg.annotations, "annotations");
  const old = annotations.filter(
    (entry) => entry.annotator === spdx2Annotator && entry.annotationType === "OTHER" && isStatement(entry.comment),
  );
  const added = evidence.map((entry) => {
    const comment = statement(entry);
    const previous = old.find((annotation) => annotation.comment === comment)?.annotationDate;
    return {
      annotationType: "OTHER",
      annotator: spdx2Annotator,
      annotationDate: typeof previous === "string" ? previous : timestamp,
      comment,
    };
  });
  pkg.annotations = [...annotations.filter((entry) => !old.includes(entry)), ...added];
}

function creationInfo(created: string, version: string): JsonRecord {
  return { type: "CreationInfo", specVersion: version, createdBy: [author], created };
}

function references(value: unknown): unknown[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function memberId(value: unknown): unknown {
  return isRecord(value) ? (value.spdxId ?? value["@id"]) : value;
}

function refreshMembership(node: JsonRecord, old: JsonRecord[], annotations: JsonRecord[]): void {
  if (!spdxHasType(node, "SpdxDocument") || node.element === undefined) return;
  const original = references(node.element);
  const subjects = new Set([...original, ...references(node.rootElement)].map(memberId));
  const desired = annotations.filter(({ subject }) => subjects.has(subject)).map(({ spdxId }) => spdxId);
  const obsolete = new Set(old.map(({ spdxId }) => spdxId).filter((spdxId) => !desired.includes(spdxId)));
  const members = original.filter((member) => !obsolete.has(memberId(member)));
  const present = new Set(members.map(memberId));
  if (desired.length) {
    for (const id of [author, ...desired]) {
      if (!present.has(id)) members.push(id);
    }
  }
  if (members.length !== original.length || members.some((member, index) => member !== original[index])) {
    node.element = members;
  }
}

export function spdx3Annotations(graph: JsonRecord[], version: string, timestamp: string) {
  const old = graph.filter(
    (entry) =>
      entry.type === "Annotation" &&
      entry.annotationType === "other" &&
      entry.contentType === "application/json" &&
      typeof entry.spdxId === "string" &&
      entry.spdxId.startsWith(annotationPrefix) &&
      isStatement(entry.statement) &&
      isRecord(entry.creationInfo) &&
      Array.isArray(entry.creationInfo.createdBy) &&
      entry.creationInfo.createdBy.includes(author),
  );
  const annotations: JsonRecord[] = [];
  return {
    add(pkg: JsonRecord, evidence: Evidence[]) {
      const subject = pkg.spdxId;
      if (typeof subject !== "string" || !subject.includes(":")) return;
      for (const entry of evidence) {
        const spdxId = `${annotationPrefix}${encodeURIComponent(subject)}:${encodeURIComponent(entry.ruleId)}`;
        const payload = statement(entry);
        const previous = old.find((annotation) => annotation.spdxId === spdxId && annotation.statement === payload);
        const created = isRecord(previous?.creationInfo) ? previous.creationInfo.created : undefined;
        annotations.push({
          type: "Annotation",
          spdxId,
          annotationType: "other",
          contentType: "application/json",
          subject,
          statement: payload,
          creationInfo: creationInfo(typeof created === "string" ? created : timestamp, version),
        });
      }
    },
    finish() {
      if (!old.length && !annotations.length) return;
      const retained = graph.filter((element) => !old.includes(element));
      if (annotations.length && !retained.some((element) => element.spdxId === author)) {
        retained.push({
          type: "SoftwareAgent",
          spdxId: author,
          name: "Ebb",
          creationInfo: creationInfo(timestamp, version),
        });
      }
      for (const node of retained) refreshMembership(node, old, annotations);
      return [...retained, ...annotations];
    },
  };
}
