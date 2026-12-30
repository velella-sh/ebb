// Writes log-cases.json: Sigstore bundles made with throwaway keys, for faults no real signature shows (a genuine log
// entry outside the certificate's validity, for example). Run from the repository root:
//   node tests/fixtures/sigstore/log-cases.mjs
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { writeFileSync } from "node:fs";

const sha256 = (...parts) => createHash("sha256").update(Buffer.concat(parts)).digest();
const base64 = (bytes) => Buffer.from(bytes).toString("base64");
const seconds = (iso) => Date.parse(iso) / 1000;

function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  const size =
    body.length < 128
      ? [body.length]
      : body.length < 256
        ? [0x81, body.length]
        : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
}
function oid(text) {
  const [first, second, ...rest] = text.split(".").map(Number);
  const bytes = [first * 40 + second];
  for (const arc of rest) {
    const digits = [arc & 127];
    for (let left = arc >> 7; left > 0; left >>= 7) digits.unshift((left & 127) | 128);
    bytes.push(...digits);
  }
  return der(0x06, Buffer.from(bytes));
}
const name = (text) => der(0x30, der(0x31, der(0x30, oid("2.5.4.3"), der(0x0c, Buffer.from(text)))));
const time = (iso) => {
  const digits = iso.replace(/[-:T]/g, "");
  return Number(iso.slice(0, 4)) < 2050 ? der(0x17, Buffer.from(digits.slice(2))) : der(0x18, Buffer.from(digits));
};
const extension = (id, value, critical = false) =>
  der(0x30, oid(id), ...(critical ? [der(0x01, Buffer.from([255]))] : []), der(0x04, value));
const ecdsaSha256 = der(0x30, oid("1.2.840.10045.4.3.2"));
const spki = (key) => key.publicKey.export({ type: "spki", format: "der" });
const ec = (namedCurve = "P-256") => generateKeyPairSync("ec", { namedCurve });

const IDENTITY = "https://example.com/release.yml@refs/heads/main";
const ISSUER = "https://issuer.example.com";
const authority = { name: "test authority", key: ec() };

function certificate(options = {}) {
  const {
    key = signer,
    from = "2026-01-01T00:00:00Z",
    to = "2026-01-01T00:10:00Z",
    ca = false,
    usage = true,
  } = options;
  const { subject = "", signedBy = authority } = options;
  const extensions = [
    ...(ca ? [extension("2.5.29.19", der(0x30, der(0x01, Buffer.from([255]))), true)] : []),
    ...(usage ? [extension("2.5.29.37", der(0x30, oid("1.3.6.1.5.5.7.3.3")))] : []),
    extension("2.5.29.17", der(0x30, der(0x86, Buffer.from(IDENTITY))), true),
    extension("1.3.6.1.4.1.57264.1.1", Buffer.from(ISSUER)),
  ];
  const body = der(
    0x30,
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1])),
    ecdsaSha256,
    name(signedBy.name),
    der(0x30, time(from), time(to)),
    subject ? name(subject) : der(0x30),
    spki(key),
    der(0xa3, der(0x30, ...extensions)),
  );
  return der(0x30, body, ecdsaSha256, der(0x03, Buffer.from([0]), sign("sha256", body, signedBy.key.privateKey)));
}

const signer = ec();
const log = ec();
const stranger = ec();
const logId = (key) => sha256(spki(key));
const authorityCertificate = certificate({
  key: authority.key,
  ca: true,
  subject: authority.name,
  from: "2025-01-01T00:00:00Z",
  to: "2035-01-01T00:00:00Z",
});

/** Every node of an RFC 6962 tree over `leaves`, and the proof for one leaf. */
function tree(leaves, index) {
  if (leaves.length === 1) return { root: leaves[0], proof: [] };
  let split = 1;
  while (split * 2 < leaves.length) split *= 2;
  const left = tree(leaves.slice(0, split), index);
  const right = tree(leaves.slice(split), index - split);
  return {
    root: sha256(Buffer.from([1]), left.root, right.root),
    proof: index < split ? [...left.proof, right.root] : [...right.proof, left.root],
  };
}

function entry({ artifact, signature, cert, at, position = 2, logKey = log }) {
  const pem = `-----BEGIN CERTIFICATE-----\n${base64(cert).replace(/.{64}(?=.)/g, "$&\n")}\n-----END CERTIFICATE-----\n`;
  const body = Buffer.from(
    JSON.stringify({
      apiVersion: "0.0.1",
      kind: "hashedrekord",
      spec: {
        data: { hash: { algorithm: "sha256", value: sha256(artifact).toString("hex") } },
        signature: { content: base64(signature), publicKey: { content: base64(pem) } },
      },
    }),
  );
  const leaves = Array.from({ length: 5 }, (_, i) =>
    sha256(Buffer.from([0]), i === position ? body : Buffer.from([i])),
  );
  const { root, proof } = tree(leaves, position);
  const note = `log.example.com - 1\n${leaves.length}\n${base64(root)}\n`;
  const noteSignature = base64(
    Buffer.concat([logId(logKey).subarray(0, 4), sign("sha256", Buffer.from(note), logKey.privateKey)]),
  );
  const logIndex = 1000 + position;
  const promise = JSON.stringify({
    body: base64(body),
    integratedTime: at,
    logID: logId(logKey).toString("hex"),
    logIndex,
  });
  return {
    logIndex: String(logIndex),
    logId: { keyId: base64(logId(logKey)) },
    kindVersion: { kind: "hashedrekord", version: "0.0.1" },
    integratedTime: String(at),
    inclusionPromise: { signedEntryTimestamp: base64(sign("sha256", Buffer.from(promise), logKey.privateKey)) },
    inclusionProof: {
      logIndex: String(position),
      rootHash: base64(root),
      treeSize: String(leaves.length),
      hashes: proof.map(base64),
      checkpoint: { envelope: `${note}\n— log.example.com ${noteSignature}\n` },
    },
    canonicalizedBody: base64(body),
  };
}

const ARTIFACT = Buffer.from("the signed artifact\n");
const SIGNED_AT = seconds("2026-01-01T00:05:00Z");

function bundle({ artifact = ARTIFACT, key = signer, cert = certificate({ key }), at = SIGNED_AT, ...rest } = {}) {
  const signature = sign("sha256", artifact, key.privateKey);
  return {
    mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
    verificationMaterial: {
      certificate: { rawBytes: base64(cert) },
      tlogEntries: [entry({ artifact, signature, cert, at, ...rest })],
    },
    messageSignature: {
      messageDigest: { algorithm: "SHA2_256", digest: base64(sha256(artifact)) },
      signature: base64(signature),
    },
  };
}

const trustedRoot = ({ ca = {}, tlog = {} } = {}) => ({
  tlogs: [
    {
      publicKey: { rawBytes: base64(spki(log)), validFor: { start: "2025-01-01T00:00:00Z" }, ...tlog },
      logId: { keyId: base64(logId(log)) },
    },
  ],
  certificateAuthorities: [
    {
      certChain: { certificates: [{ rawBytes: base64(authorityCertificate) }] },
      validFor: { start: "2025-01-01T00:00:00Z" },
      ...ca,
    },
  ],
});

/** A copy with one part changed. */
const changed = (value, edit) => {
  const copy = structuredClone(value);
  edit(copy, copy.verificationMaterial?.tlogEntries[0]);
  return copy;
};
/** The same base64 text with its last byte flipped. */
const flipped = (text) => {
  const bytes = Buffer.from(text, "base64");
  bytes[bytes.length - 1] ^= 1;
  return base64(bytes);
};

const valid = bundle();
const entryOf = (value) => value.verificationMaterial.tlogEntries[0];
const withEntry = (replacement) => changed(valid, (b) => (b.verificationMaterial.tlogEntries = [replacement]));
const validCert = Buffer.from(valid.verificationMaterial.certificate.rawBytes, "base64");
const validSignature = Buffer.from(valid.messageSignature.signature, "base64");

const ANOTHER = "transparency log entry is for another signature";
const UNSIGNED = "transparency log entry is not signed by the log";
const UNKNOWN = "transparency log entry is not from a trusted log";
const PROOF = "transparency log inclusion proof is not valid";
const MALFORMED = "transparency log entry is malformed";
const TYPE = "transparency log entry is not of a supported type";
const EXPIRED = "certificate was not valid when the signature was logged";
const CHAIN = "certificate was not signed by a trusted root CA";
const FUTURE = "transparency log entry is from the future";
const KEY = "certificate key is not P-256";
const FOREIGN = "The signature file is not a Sigstore bundle: missing required bundle structure";

const cases = {
  valid: [valid],
  "valid, last leaf of the tree": [bundle({ position: 4 })],
  "valid, an RFC 3161 timestamp is not read": [
    changed(valid, (b) => {
      b.verificationMaterial.timestampVerificationData = { rfc3161Timestamps: [{ signedTimestamp: "AAAA" }] };
    }),
  ],
  "entry of another artifact": [withEntry(entryOf(bundle({ artifact: Buffer.from("another\n") }))), ANOTHER],
  "entry of another signature over the artifact": [withEntry(entryOf(bundle({ cert: validCert }))), ANOTHER],
  "entry of another certificate": [
    withEntry(entry({ artifact: ARTIFACT, signature: validSignature, cert: certificate(), at: SIGNED_AT })),
    ANOTHER,
  ],
  "entry body altered": [changed(valid, (_, e) => (e.canonicalizedBody = flipped(e.canonicalizedBody))), UNSIGNED],
  "entry time altered": [changed(valid, (_, e) => (e.integratedTime = String(SIGNED_AT + 1))), UNSIGNED],
  "entry index altered": [changed(valid, (_, e) => (e.logIndex = "7")), UNSIGNED],
  "entry promise altered": [
    changed(valid, (_, { inclusionPromise: p }) => (p.signedEntryTimestamp = flipped(p.signedEntryTimestamp))),
    UNSIGNED,
  ],
  "entry signed by an untrusted log": [bundle({ logKey: stranger }), UNKNOWN],
  "entry claims a trusted log it is not from": [
    changed(bundle({ logKey: stranger }), (_, e) => (e.logId = entryOf(valid).logId)),
    UNSIGNED,
  ],
  "second entry forged": [
    changed(valid, (b, e) => {
      b.verificationMaterial.tlogEntries.push({ ...e, integratedTime: String(SIGNED_AT + 1) });
    }),
    UNSIGNED,
  ],
  "no entry": [changed(valid, (b) => (b.verificationMaterial.tlogEntries = [])), FOREIGN],
  "empty entry": [withEntry({}), TYPE],
  "null entry": [withEntry(null), TYPE],
  "no inclusion promise": [changed(valid, (_, e) => delete e.inclusionPromise), MALFORMED],
  "no inclusion proof": [changed(valid, (_, e) => delete e.inclusionProof), MALFORMED],
  "no checkpoint": [changed(valid, (_, e) => delete e.inclusionProof.checkpoint), MALFORMED],
  "entry of a later log version": [changed(valid, (_, e) => (e.kindVersion.version = "0.0.2")), TYPE],
  "entry of another kind": [changed(valid, (_, e) => (e.kindVersion.kind = "dsse")), TYPE],
  "proof hash altered": [changed(valid, (_, { inclusionProof: p }) => (p.hashes[0] = flipped(p.hashes[0]))), PROOF],
  "proof hash missing": [changed(valid, (_, { inclusionProof: p }) => p.hashes.pop()), PROOF],
  "proof hash added": [changed(valid, (_, { inclusionProof: p }) => p.hashes.push(p.hashes[0])), PROOF],
  "proof for another leaf": [changed(valid, (_, { inclusionProof: p }) => (p.logIndex = "3")), PROOF],
  "proof index outside the tree": [changed(valid, (_, { inclusionProof: p }) => (p.logIndex = "5")), PROOF],
  "proof root differs from the checkpoint": [
    changed(valid, (_, { inclusionProof: p }) => (p.rootHash = flipped(p.rootHash))),
    PROOF,
  ],
  "checkpoint altered": [
    changed(valid, (_, { inclusionProof: p }) => {
      p.checkpoint.envelope = p.checkpoint.envelope.replace("log.example.com - 1", "log.example.com - 2");
    }),
    PROOF,
  ],
  "checkpoint not a signed note": [
    changed(valid, (_, { inclusionProof: p }) => (p.checkpoint.envelope = "nothing")),
    MALFORMED,
  ],
  "logged after the certificate expired": [bundle({ at: seconds("2026-01-01T00:10:01Z") }), EXPIRED],
  "logged before the certificate was valid": [bundle({ at: seconds("2025-12-31T23:59:59Z") }), EXPIRED],
  "logged in the last second of the certificate": [bundle({ at: seconds("2026-01-01T00:10:00Z") })],
  "logged in the future": [
    bundle({ cert: certificate({ to: "2999-01-01T00:00:00Z" }), at: seconds("2998-01-01T00:00:00Z") }),
    FUTURE,
  ],
  "authority retired before the signature": [
    valid,
    CHAIN,
    trustedRoot({ ca: { validFor: { start: "2025-01-01T00:00:00Z", end: "2025-12-31T23:59:59.999Z" } } }),
  ],
  "authority not yet valid at the signature": [
    valid,
    CHAIN,
    trustedRoot({ ca: { validFor: { start: "2026-01-02T00:00:00Z" } } }),
  ],
  "authority retired after the signature": [
    valid,
    undefined,
    trustedRoot({ ca: { validFor: { start: "2025-01-01T00:00:00Z", end: "2026-01-02T00:00:00Z" } } }),
  ],
  "authority with an unreadable validity": [
    valid,
    CHAIN,
    trustedRoot({ ca: { validFor: { end: "2030-01-01T00:00:00Z" } } }),
  ],
  "log key retired before the signature": [
    valid,
    UNKNOWN,
    trustedRoot({ tlog: { validFor: { start: "2025-01-01T00:00:00Z", end: "2025-12-31T00:00:00Z" } } }),
  ],
  "log key replaced": [valid, UNSIGNED, trustedRoot({ tlog: { rawBytes: base64(spki(stranger)) } })],
  "root without logs": [valid, UNKNOWN, changed(trustedRoot(), (r) => delete r.tlogs)],
  "root without authorities": [valid, CHAIN, changed(trustedRoot(), (r) => (r.certificateAuthorities = []))],
  "root with unusable items beside good ones": [
    valid,
    undefined,
    changed(trustedRoot(), (r) => {
      r.tlogs.unshift({}, { logId: { keyId: "AAAA" }, publicKey: { rawBytes: "AAAA" } });
      r.certificateAuthorities.unshift({}, { certChain: { certificates: [{ rawBytes: "" }, { rawBytes: "no" }] } });
    }),
  ],
  "certificate signed by a namesake of the authority": [
    bundle({ cert: certificate({ signedBy: { name: authority.name, key: stranger } }) }),
    CHAIN,
  ],
  "certificate not for code signing": [bundle({ cert: certificate({ usage: false }) }), CHAIN],
  "certificate of an authority": [bundle({ cert: certificate({ ca: true }) }), CHAIN],
  "P-384 key": [bundle({ key: ec("P-384") }), KEY],
  "signature altered": [
    changed(valid, (b) => (b.messageSignature.signature = flipped(b.messageSignature.signature))),
    "The signature did not verify: cryptographic signature check failed",
  ],
  "unknown media type": [changed(valid, (b) => (b.mediaType = "application/json")), FOREIGN],
  "base64 with a line break": [changed(valid, (_, e) => (e.canonicalizedBody += "\n")), MALFORMED],
  "time as a number": [changed(valid, (_, e) => (e.integratedTime = SIGNED_AT)), MALFORMED],
};

const file = {
  artifact: ARTIFACT.toString(),
  policy: { issuer: ISSUER, identityPattern: `^${IDENTITY.replaceAll(".", "\\.")}$` },
  trustedRoot: trustedRoot(),
  cases: Object.entries(cases).map(([id, [signature, refused, root]]) => ({
    id,
    refused: refused && (refused === FOREIGN ? refused : `The signature did not verify: ${refused}`),
    trustedRoot: root,
    bundle: signature,
  })),
};
// One case per line.
const lines = file.cases.map((item) => JSON.stringify(item)).join(",\n");
const text = JSON.stringify({ ...file, cases: [] }).replace(/\[\]\}$/, () => `[\n${lines}\n]}\n`);
writeFileSync(new URL("log-cases.json", import.meta.url), text);
