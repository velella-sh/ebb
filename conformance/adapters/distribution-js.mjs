import { readFileSync } from "node:fs";
import { checkRollbackGuard, DATA_SIGNER, SUPPORTED_BUNDLE_SCHEMA_VERSIONS } from "@velella/ebb/data-bundle";
import { DataSignatureError, verifyArtifactSignature, verifyDataBundle } from "@velella/ebb/verify";

const fixtureFiles = new Set([
  "release-log.jsonl",
  "release-log-tampered.jsonl",
  "release-log.jsonl.sigstore.json",
  "trusted_root.json",
]);

function fixture(name) {
  if (!fixtureFiles.has(name)) throw new Error(`Unknown signed-distribution fixture: ${name}`);
  return readFileSync(new URL(`../fixtures/distribution/${name}`, import.meta.url));
}

const accept = (reason) => ({ decision: "accept", reason });
const reject = (reason) => ({ decision: "reject", reason });
const keep = (reason) => ({ decision: "keep", reason });

function verifyBundle({ bundle, readerVersion }) {
  try {
    verifyDataBundle(Buffer.from(JSON.stringify(bundle)), "signature checked separately", {
      ebbVersion: readerVersion,
      verifySignature: () => ({ identity: "synthetic integrity fixture", issuer: "synthetic integrity fixture" }),
    });
    return accept("verified");
  } catch (error) {
    const message = error.message;
    if (message.startsWith("Unsupported bundle format")) return reject("unsupported-format");
    if (message.startsWith("The bundle needs Ebb")) return reject("minimum-version");
    if (/(listed but missing|present but not listed|bundle is incomplete)/i.test(message)) return reject("file-set");
    if (/has \d+ bytes, not \d+/u.test(message)) return reject("file-size");
    if (message.includes("does not match its digest")) return reject("file-digest");
    if (message.includes("content digest does not match")) return reject("content-digest");
    return reject("invalid-bundle");
  }
}

function verifySignature({ artifact, signature, policy, trustedRoot }) {
  if (signature === null) return reject("missing-signature");
  try {
    verifyArtifactSignature(fixture(artifact), fixture(signature), { ...DATA_SIGNER, ...policy }, JSON.parse(fixture(trustedRoot)));
    return accept("verified");
  } catch (error) {
    if (!(error instanceof DataSignatureError)) throw error;
    if (error.message.includes("does not match policy pattern")) return reject("wrong-identity");
    if (error.message.includes("does not match policy issuer")) return reject("wrong-issuer");
    return reject("invalid-signature");
  }
}

function update({ cache, incoming, state, now }) {
  if (state === "offline") {
    if (!cache) return reject("cache-unavailable");
    const ageDays = Math.max(0, Math.floor((Date.parse(now) - Date.parse(cache.createdAt)) / 86_400_000));
    return { ...keep("offline-cache"), ageDays };
  }
  if (state === "interrupted") return cache ? keep("download-interrupted") : reject("download-interrupted");
  if (!SUPPORTED_BUNDLE_SCHEMA_VERSIONS.includes(incoming.schemaVersion)) return reject("unsupported-format");
  if (cache && checkRollbackGuard(cache, incoming).isRollback) return reject("rollback");
  if (cache?.contentDigest === incoming.contentDigest) return keep("same-release");
  return accept("new-release");
}

const operations = {
  "verify-bundle": verifyBundle,
  "verify-signature": verifySignature,
  update,
};

export function answerDistribution({ operation, input }) {
  return operations[operation](input);
}
