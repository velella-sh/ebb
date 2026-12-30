import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

import { DATA_SIGNER } from "../src/data-bundle.js";
import {
  DataSignatureError,
  getTrustedRoot,
  refreshTrustedRoot,
  resetTrustedRoot,
  TrustedRoot,
  verifyArtifactSignature,
} from "../src/data-signature.js";

// Compiled to dist/tests/, two levels below the package root.
const packageRoot = join(import.meta.dirname, "..", "..");

const artifact = await readFile(join(packageRoot, "tests/fixtures/sigstore/cosign_checksums.txt"));
const signature = await readFile(
  join(packageRoot, "tests/fixtures/sigstore/cosign_checksums.txt.sigstore.json"),
  "utf8",
);

// The fixture is signed by cosign's own release identity, so it stands in for "a real, valid signature".
const cosign = {
  issuer: "https://accounts.google.com",
  identityPattern: "^keyless@projectsigstore\\.iam\\.gserviceaccount\\.com$",
};

const refuses = (run: () => unknown, pattern: RegExp) =>
  assert.throws(run, (error: unknown) => error instanceof DataSignatureError && pattern.test(error.message));

test("a genuine keyless signature verifies offline against the bundled trusted root", () => {
  const signer = verifyArtifactSignature(artifact, signature, cosign);
  assert.equal(signer.identity, "keyless@projectsigstore.iam.gserviceaccount.com");
  assert.equal(signer.issuer, "https://accounts.google.com");
});

test("a valid signature from anyone but Ebb's release workflow is refused", () => {
  refuses(() => verifyArtifactSignature(artifact, signature), /did not verify/);
  refuses(
    () => verifyArtifactSignature(artifact, signature, { ...cosign, issuer: DATA_SIGNER.issuer }),
    /did not verify/,
  );
  refuses(
    () => verifyArtifactSignature(artifact, signature, { ...cosign, identityPattern: "^someone-else@example\\.com$" }),
    /did not verify/,
  );
});

test("changing a single byte of the artifact fails closed", () => {
  for (const tampered of [
    Buffer.concat([artifact, Buffer.from("\n")]),
    Buffer.from(artifact.subarray(0, artifact.length - 1)),
    Buffer.from(artifact.toString("utf8").replace("cosign", "cosigm")),
    Buffer.alloc(0),
  ]) {
    refuses(() => verifyArtifactSignature(tampered, signature, cosign), /did not verify/);
  }
});

test("a damaged or foreign signature file is refused with a clear reason", () => {
  refuses(() => verifyArtifactSignature(artifact, "not json", cosign), /not valid JSON/);
  refuses(() => verifyArtifactSignature(artifact, "", cosign), /not valid JSON/);
  refuses(() => verifyArtifactSignature(artifact, "{}", cosign), /not a Sigstore bundle/);
  refuses(() => verifyArtifactSignature(artifact, "[]", cosign), /not a Sigstore bundle/);
  const bundle = JSON.parse(signature) as { verificationMaterial: { tlogEntries?: unknown[] } };
  delete bundle.verificationMaterial.tlogEntries;
  refuses(
    () => verifyArtifactSignature(artifact, JSON.stringify(bundle), cosign),
    /not a Sigstore bundle|did not verify/,
  );
  const wrongDigest = JSON.parse(signature) as { messageSignature: { signature: string } };
  wrongDigest.messageSignature.signature = Buffer.from("forged").toString("base64");
  refuses(() => verifyArtifactSignature(artifact, JSON.stringify(wrongDigest), cosign), /did not verify/);
});

interface LogCases {
  artifact: string;
  policy: typeof cosign;
  trustedRoot: TrustedRoot;
  cases: { id: string; refused?: string; trustedRoot?: TrustedRoot; bundle: unknown }[];
}
const fixture = async (path: string) => JSON.parse(await readFile(join(packageRoot, path), "utf8"));
const outcome = (run: () => unknown) => {
  try {
    run();
    return "accepted";
  } catch (error) {
    assert.ok(error instanceof DataSignatureError, String(error));
    return error.message;
  }
};

// crates/ebb/tests/e2_vectors.rs replays the same file, so both implementations give the same answers.
test("the log entry must be authentic, belong to this signature and fall inside the certificate's validity", async () => {
  const { artifact, policy, trustedRoot, cases } = (await fixture(
    "tests/fixtures/sigstore/log-cases.json",
  )) as LogCases;
  assert.ok(cases.length > 40);
  assert.deepEqual(
    cases.map((item) => [
      item.id,
      outcome(() =>
        verifyArtifactSignature(artifact, JSON.stringify(item.bundle), policy, item.trustedRoot ?? trustedRoot),
      ),
    ]),
    cases.map((item) => [item.id, item.refused ?? "accepted"]),
  );
});

test("a published signature carrying another release file's genuine log entry is refused", async () => {
  const log = await readFile(join(packageRoot, "conformance/fixtures/distribution/release-log.jsonl"));
  const bundle = await fixture("conformance/fixtures/distribution/release-log.jsonl.sigstore.json");
  assert.equal(verifyArtifactSignature(log, JSON.stringify(bundle)).issuer, DATA_SIGNER.issuer);
  const data = await fixture("tests/fixtures/published-bundles/ebb-data-2026.12.04.json.sigstore.json");
  bundle.verificationMaterial.tlogEntries = data.verificationMaterial.tlogEntries;
  refuses(() => verifyArtifactSignature(log, JSON.stringify(bundle)), /log entry is for another signature/);
});

test("a trusted root that knows none of the signing authorities refuses everything", () => {
  const empty = TrustedRoot.fromJSON({
    mediaType: "application/vnd.dev.sigstore.trustedroot+json;version=0.1",
    tlogs: [],
    certificateAuthorities: [],
    ctlogs: [],
    timestampAuthorities: [],
  });
  refuses(() => verifyArtifactSignature(artifact, signature, cosign, empty), /did not verify/);
});

test("the bundled trusted root is the file whose hash is documented", async () => {
  const root = await readFile(join(packageRoot, "data/sigstore-trusted-root.json"));
  const readme = await readFile(join(packageRoot, "data/README.md"), "utf8");
  assert.ok(
    readme.includes(createHash("sha256").update(root).digest("hex")),
    "data/README.md must record the trusted root's SHA-256",
  );
  const parsed = JSON.parse(root.toString("utf8")) as {
    tlogs: unknown[];
    certificateAuthorities: unknown[];
    ctlogs: unknown[];
  };
  assert.ok(parsed.tlogs.length > 0 && parsed.certificateAuthorities.length > 0 && parsed.ctlogs.length > 0);
});

test("refreshing the trusted root preserves the last valid root after a rejected update", async (t) => {
  const bundled = getTrustedRoot();
  t.after(resetTrustedRoot);
  const rootBytes = await readFile(join(packageRoot, "data/sigstore-trusted-root.json"));
  const { tlogs, certificateAuthorities: authorities } = JSON.parse(rootBytes.toString("utf8"));
  const root = {
    tlogs,
    certificateAuthorities: [
      {},
      { certChain: { certificates: [{ rawBytes: "" }, { rawBytes: "not-a-certificate" }] } },
      ...authorities,
    ],
  };
  assert.deepEqual(refreshTrustedRoot(JSON.stringify(root)), root);
  assert.deepEqual(refreshTrustedRoot(rootBytes), bundled);
  const active = refreshTrustedRoot(root);
  assert.equal(getTrustedRoot(), active);
  assert.equal(verifyArtifactSignature(artifact, signature, cosign).issuer, cosign.issuer);

  refuses(() => refreshTrustedRoot("{"), /invalid JSON string/u);
  refuses(() => refreshTrustedRoot(Buffer.from("{")), /invalid JSON bytes/u);
  refuses(() => refreshTrustedRoot({ certificateAuthorities: [] }), /missing or empty certificateAuthorities/u);
  refuses(
    () => refreshTrustedRoot({ certificateAuthorities: root.certificateAuthorities.slice(0, 2) }),
    /no valid X\.509/u,
  );
  assert.equal(getTrustedRoot(), active);
  resetTrustedRoot();
  assert.equal(getTrustedRoot(), bundled);
});
