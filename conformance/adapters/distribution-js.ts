import { readFileSync } from "node:fs";
import { checkRollbackGuard, DATA_SIGNER, SUPPORTED_BUNDLE_SCHEMA_VERSIONS } from "@velella/ebb/data-bundle";
import { DataSignatureError, verifyArtifactSignature, verifyDataBundle } from "@velella/ebb/verify";

const fixtureFiles = new Set([
  "release-log.jsonl",
  "release-log-tampered.jsonl",
  "release-log.jsonl.sigstore.json",
  "trusted_root.json",
]);

function fixture(name: string): Buffer {
  if (!fixtureFiles.has(name)) throw new Error(`Unknown signed-distribution fixture: ${name}`);
  return readFileSync(new URL(`../fixtures/distribution/${name}`, import.meta.url));
}

interface Decision {
  decision: "accept" | "reject" | "keep";
  reason: string;
  ageDays?: number;
}

const accept = (reason: string): Decision => ({ decision: "accept", reason });
const reject = (reason: string): Decision => ({ decision: "reject", reason });
const keep = (reason: string): Decision => ({ decision: "keep", reason });

interface Cache {
  createdAt: string;
  contentDigest: string;
  [key: string]: unknown;
}

function verifyBundle({ bundle, readerVersion }: { bundle: unknown; readerVersion: string }): Decision {
  try {
    verifyDataBundle(Buffer.from(JSON.stringify(bundle)), "signature checked separately", {
      ebbVersion: readerVersion,
      verifySignature: () => ({ identity: "synthetic integrity fixture", issuer: "synthetic integrity fixture" }),
    } as Parameters<typeof verifyDataBundle>[2]);
    return accept("verified");
  } catch (error) {
    const message = (error as Error).message;
    if (message.startsWith("Unsupported bundle format")) return reject("unsupported-format");
    if (message.startsWith("The bundle needs Ebb")) return reject("minimum-version");
    if (/(listed but missing|present but not listed|bundle is incomplete)/i.test(message)) return reject("file-set");
    if (/has \d+ bytes, not \d+/u.test(message)) return reject("file-size");
    if (message.includes("does not match its digest")) return reject("file-digest");
    if (message.includes("content digest does not match")) return reject("content-digest");
    return reject("invalid-bundle");
  }
}

function verifySignature({
  artifact,
  signature,
  policy,
  trustedRoot,
}: {
  artifact: string;
  signature: string | null;
  policy: Record<string, unknown>;
  trustedRoot: string;
}): Decision {
  if (signature === null) return reject("missing-signature");
  try {
    verifyArtifactSignature(
      fixture(artifact),
      fixture(signature),
      { ...DATA_SIGNER, ...policy },
      JSON.parse(fixture(trustedRoot).toString("utf8")),
    );
    return accept("verified");
  } catch (error) {
    if (!(error instanceof DataSignatureError)) throw error;
    if (error.message.includes("does not match policy pattern")) return reject("wrong-identity");
    if (error.message.includes("does not match policy issuer")) return reject("wrong-issuer");
    return reject("invalid-signature");
  }
}

function update({
  cache,
  incoming,
  state,
  now,
}: {
  cache: Cache | null;
  incoming: Cache & { schemaVersion: "ebb.data-bundle.v1" | "ebb.data-bundle.v2" };
  state: string;
  now: string;
}): Decision {
  if (state === "offline") {
    if (!cache) return reject("cache-unavailable");
    const ageDays = Math.max(0, Math.floor((Date.parse(now) - Date.parse(cache.createdAt)) / 86_400_000));
    return { ...keep("offline-cache"), ageDays };
  }
  if (state === "interrupted") return cache ? keep("download-interrupted") : reject("download-interrupted");
  if (!SUPPORTED_BUNDLE_SCHEMA_VERSIONS.includes(incoming.schemaVersion)) return reject("unsupported-format");
  if (cache && checkRollbackGuard(cache as never, incoming as never).isRollback) return reject("rollback");
  if (cache?.contentDigest === incoming.contentDigest) return keep("same-release");
  return accept("new-release");
}

const operations: Record<string, (input: never) => Decision> = {
  "verify-bundle": verifyBundle,
  "verify-signature": verifySignature,
  update,
};

export function answerDistribution({ operation, input }: { operation: string; input: unknown }): Decision {
  const handler = operations[operation];
  if (!handler) throw new Error(`Unknown signed-distribution operation: ${operation}`);
  return handler(input as never);
}
