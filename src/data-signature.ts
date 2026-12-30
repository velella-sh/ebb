import { createHash, createPublicKey, type KeyObject, verify, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";

import { DATA_SIGNER } from "./data-bundle.js";
import { findPackageFileSync } from "./package-files.js";

export class DataSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataSignatureError";
  }
}

export interface SignerPolicy {
  /** OIDC issuer the signing certificate must carry. */
  issuer: string;
  /** Regular expression the certificate's identity (the signing workflow's ref) must match. */
  identityPattern: string;
}

export interface VerifiedSigner {
  identity: string;
  issuer: string;
}

export interface TrustedRootCertificateAuthority {
  certChain?: {
    certificates?: Array<{ rawBytes: string }>;
  };
  validFor?: { start?: string; end?: string };
}

export interface TrustedRoot {
  mediaType?: string;
  tlogs?: unknown[];
  certificateAuthorities?: TrustedRootCertificateAuthority[];
  ctlogs?: unknown[];
  timestampAuthorities?: unknown[];
}

export const TrustedRoot = {
  fromJSON(json: unknown): TrustedRoot {
    return json as TrustedRoot;
  },
};

let bundledRoot: TrustedRoot | undefined;
let customTrustedRoot: TrustedRoot | undefined;

/** The Sigstore public-good trusted root shipped with the package (`data/sigstore-trusted-root.json`). */
function bundledTrustedRoot(): TrustedRoot {
  bundledRoot ??= JSON.parse(
    readFileSync(findPackageFileSync("data/sigstore-trusted-root.json", import.meta.url), "utf8"),
  ) as TrustedRoot;
  return bundledRoot;
}

/**
 * Returns the currently active trusted root (refreshed custom root if set, otherwise the shipped default).
 */
export function getTrustedRoot(): TrustedRoot {
  return customTrustedRoot ?? bundledTrustedRoot();
}

/**
 * Safely refreshes the active trusted root.
 * Validates that the root structure contains valid certificate authorities and certificate chains
 * before accepting it.
 *
 * @param root - The new TrustedRoot object, JSON string, or UTF-8 bytes
 * @returns The validated and stored TrustedRoot
 * @throws {DataSignatureError} If the root structure or certificates are invalid
 */
export function refreshTrustedRoot(root: TrustedRoot | string | Uint8Array): TrustedRoot {
  let parsed: unknown;
  if (typeof root === "string") {
    try {
      parsed = JSON.parse(root);
    } catch {
      throw new DataSignatureError("Cannot refresh trusted root: invalid JSON string.");
    }
  } else if (root instanceof Uint8Array) {
    try {
      parsed = JSON.parse(Buffer.from(root).toString("utf8"));
    } catch {
      throw new DataSignatureError("Cannot refresh trusted root: invalid JSON bytes.");
    }
  } else {
    parsed = root;
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    !("certificateAuthorities" in parsed) ||
    !Array.isArray((parsed as TrustedRoot).certificateAuthorities) ||
    (parsed as TrustedRoot).certificateAuthorities!.length === 0
  ) {
    throw new DataSignatureError("Cannot refresh trusted root: missing or empty certificateAuthorities.");
  }

  const typedRoot = parsed as TrustedRoot;
  let hasValidCert = false;
  for (const ca of typedRoot.certificateAuthorities ?? []) {
    for (const certItem of ca.certChain?.certificates ?? []) {
      if (typeof certItem.rawBytes === "string" && certItem.rawBytes.length > 0) {
        try {
          new X509Certificate(Buffer.from(certItem.rawBytes, "base64"));
          hasValidCert = true;
          break;
        } catch {
          // ignore invalid candidate
        }
      }
    }
    if (hasValidCert) break;
  }

  if (!hasValidCert) {
    throw new DataSignatureError(
      "Cannot refresh trusted root: no valid X.509 certificate found in certificate authorities.",
    );
  }

  customTrustedRoot = typedRoot;
  return customTrustedRoot;
}

/**
 * Resets the active trusted root back to the shipped bundled root.
 */
export function resetTrustedRoot(): void {
  customTrustedRoot = undefined;
}

function extractIdentity(san: string | undefined): string {
  if (!san) return "";
  const commaIdx = san.indexOf(",");
  const first = commaIdx === -1 ? san : san.slice(0, commaIdx);
  const colonIdx = first.indexOf(":");
  return colonIdx === -1 ? first.trim() : first.slice(colonIdx + 1).trim();
}

function extractOidcIssuer(certDer: Buffer): string {
  // Sigstore Issuer OID: 1.3.6.1.4.1.57264.1.1
  const oid = Buffer.from([0x06, 0x0a, 0x2b, 0x06, 0x01, 0x04, 0x01, 0x83, 0xbf, 0x30, 0x01, 0x01]);
  const idx = certDer.indexOf(oid);
  if (idx === -1) return "";
  let pos = idx + oid.length;
  // If boolean critical flag is present (01 01 xx)
  if (certDer[pos] === 0x01 && certDer[pos + 1] === 0x01) {
    pos += 3;
  }
  // Octet string tag is 0x04
  if (certDer[pos] === 0x04) {
    let len = certDer[pos + 1] ?? 0;
    pos += 2;
    if (len & 0x80) {
      const numBytes = len & 0x7f;
      len = 0;
      for (let i = 0; i < numBytes; i++) {
        len = (len << 8) | (certDer[pos++] ?? 0);
      }
    }
    // If the octet string contains an ASN.1 UTF8String (0x0c) or PrintableString (0x13) or IA5String (0x16)
    if (certDer[pos] === 0x0c || certDer[pos] === 0x13 || certDer[pos] === 0x16) {
      const subLen = certDer[pos + 1] ?? 0;
      pos += 2;
      return certDer.subarray(pos, pos + subLen).toString("utf8");
    }
    return certDer.subarray(pos, pos + len).toString("utf8");
  }
  return "";
}

const BUNDLE_MEDIA_TYPES = [
  "application/vnd.dev.sigstore.bundle.v0.3+json",
  "application/vnd.dev.sigstore.bundle+json;version=0.3",
  "application/vnd.dev.sigstore.bundle+json;version=0.2",
  "application/vnd.dev.sigstore.bundle+json;version=0.1",
];
const CODE_SIGNING = "1.3.6.1.5.5.7.3.3";
/** A signed note: the log's origin, tree size, root hash and other lines, a blank line, then the signatures. */
const CHECKPOINT =
  /^([^\n]+\n\d{1,15}\n([A-Za-z0-9+/]{43}=)\n(?:[^\n]+\n)*)\n((?:\u2014 [!-~]+ [A-Za-z0-9+/]+={0,2}\n)+)$/;

interface LogEntry {
  logIndex?: string;
  logId?: { keyId?: string };
  kindVersion?: { kind?: string; version?: string };
  integratedTime?: string;
  inclusionPromise?: { signedEntryTimestamp?: string };
  inclusionProof?: {
    logIndex?: string;
    rootHash?: string;
    treeSize?: string;
    hashes?: string[];
    checkpoint?: { envelope?: string };
  };
  canonicalizedBody?: string;
}

interface TrustedLog {
  logId?: { keyId?: string };
  publicKey?: { rawBytes: string; validFor?: ValidFor };
}

type ValidFor = { start?: string; end?: string } | undefined;

const unverified = (reason: string) => new DataSignatureError(`The signature did not verify: ${reason}`);

/** Canonical base64 only, so that no two readers see different bytes in one signature file. */
function decodeBase64(value: unknown): Buffer | undefined {
  if (typeof value !== "string") return undefined;
  const bytes = Buffer.from(value, "base64");
  return bytes.toString("base64") === value ? bytes : undefined;
}

function covers(validFor: ValidFor, time: number): boolean {
  if (validFor == null) return true;
  const instant = (text: unknown) =>
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/i.test(String(text)) ? Date.parse(String(text)) : Number.NaN;
  return instant(validFor.start) <= time && (validFor.end == null || time <= instant(validFor.end));
}

function signedWith(key: KeyObject, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    return verify("sha256", message, key, signature);
  } catch {
    return false;
  }
}

/** The tree root an RFC 9162 (2.1.3.2) inclusion proof leads to, or undefined when it does not fit the tree. */
function inclusionRoot(body: Buffer, index: bigint, treeSize: bigint, hashes: Buffer[]): Buffer | undefined {
  const sha256 = (...parts: Buffer[]) => createHash("sha256").update(Buffer.concat(parts)).digest();
  let last = treeSize - 1n;
  if (index > last) return undefined;
  let hash = sha256(Buffer.of(0), body);
  for (const sibling of hashes) {
    if (last === 0n) return undefined;
    if (index % 2n === 1n || index === last) {
      hash = sha256(Buffer.of(1), sibling, hash);
      while (index % 2n === 0n && index !== 0n) {
        index /= 2n;
        last /= 2n;
      }
    } else {
      hash = sha256(Buffer.of(1), hash, sibling);
    }
    index /= 2n;
    last /= 2n;
  }
  return last === 0n ? hash : undefined;
}

/**
 * Checks that a trusted log signed this Rekor v1 entry and holds it, and that it records this signature. Returns the
 * time the log vouches for, in milliseconds.
 *
 * shortcut: Rekor v2 entries (hashedrekord 0.0.2) are refused. They carry no time, so they need RFC 3161 timestamp
 * verification; add it before data releases are signed through Rekor v2.
 */
function verifyLogEntry(
  entry: LogEntry | null,
  signed: { digest: Buffer; signature: Buffer; certificate: Buffer },
  trustedRoot: TrustedRoot,
): number {
  if (entry?.kindVersion?.kind !== "hashedrekord" || entry.kindVersion.version !== "0.0.1") {
    throw unverified("transparency log entry is not of a supported type");
  }
  const proof = entry.inclusionProof;
  const logId = decodeBase64(entry.logId?.keyId);
  const body = decodeBase64(entry.canonicalizedBody);
  const promise = decodeBase64(entry.inclusionPromise?.signedEntryTimestamp);
  const hashes = Array.isArray(proof?.hashes) ? proof.hashes.map(decodeBase64) : [undefined];
  const checkpoint = CHECKPOINT.exec(String(proof?.checkpoint?.envelope));
  const noteSignatures = checkpoint?.[3]!
    .trimEnd()
    .split("\n")
    .map((line) => decodeBase64(line.split(" ")[2]));
  const numbers = [entry.logIndex, entry.integratedTime, proof?.logIndex, proof?.treeSize];
  if (
    !body ||
    !promise ||
    !checkpoint ||
    [logId, decodeBase64(proof?.rootHash), ...hashes].some((hash) => hash?.length !== 32) ||
    noteSignatures!.some((bytes) => !bytes || bytes.length < 5) ||
    numbers.some((value) => typeof value !== "string" || !/^(?:0|[1-9]\d{0,14})$/.test(value))
  ) {
    throw unverified("transparency log entry is malformed");
  }

  const time = Number(entry.integratedTime) * 1000;
  const logs = (Array.isArray(trustedRoot.tlogs) ? trustedRoot.tlogs : []) as (TrustedLog | null)[];
  const log = logs.find((item) => item?.logId?.keyId === entry.logId!.keyId)?.publicKey;
  let key: KeyObject | undefined;
  try {
    key = createPublicKey({ key: Buffer.from(log!.rawBytes, "base64"), format: "der", type: "spki" });
  } catch {
    // An unknown log, or a root without its key.
  }
  if (!key || !covers(log!.validFor, time)) throw unverified("transparency log entry is not from a trusted log");

  // The log signs these fields as canonical JSON: sorted keys, no whitespace.
  const promised = JSON.stringify({
    body: entry.canonicalizedBody,
    integratedTime: Number(entry.integratedTime),
    logID: logId!.toString("hex"),
    logIndex: Number(entry.logIndex),
  });
  if (!signedWith(key, Buffer.from(promised), promise)) {
    throw unverified("transparency log entry is not signed by the log");
  }
  if (time > Date.now()) throw unverified("transparency log entry is from the future");

  const root = inclusionRoot(body, BigInt(proof!.logIndex!), BigInt(proof!.treeSize!), hashes as Buffer[]);
  const note = Buffer.from(checkpoint[1]!);
  if (
    root?.toString("base64") !== proof!.rootHash ||
    checkpoint[2] !== proof!.rootHash ||
    // A note signature starts with the first four bytes of the log's ID.
    !noteSignatures!.some(
      (bytes) => bytes!.subarray(0, 4).equals(logId!.subarray(0, 4)) && signedWith(key, note, bytes!.subarray(4)),
    )
  ) {
    throw unverified("transparency log inclusion proof is not valid");
  }

  let recorded = false;
  try {
    const { data, signature } = JSON.parse(body.toString("utf8")).spec;
    recorded =
      data.hash.algorithm === "sha256" &&
      data.hash.value === signed.digest.toString("hex") &&
      signature.content === signed.signature.toString("base64") &&
      new X509Certificate(Buffer.from(signature.publicKey.content, "base64")).raw.equals(signed.certificate);
  } catch {
    // Not a record of a certificate's signature.
  }
  if (!recorded) throw unverified("transparency log entry is for another signature");
  return time;
}

/** Checks that an authority trusted at `time` issued the code-signing certificate, and that it was valid then. */
function verifyCertificate(cert: X509Certificate, time: number, trustedRoot: TrustedRoot): void {
  const authorities = Array.isArray(trustedRoot.certificateAuthorities) ? trustedRoot.certificateAuthorities : [];
  const issued = authorities
    .filter((ca) => covers(ca?.validFor, time))
    .flatMap((ca) => ca?.certChain?.certificates ?? [])
    .some((item) => {
      try {
        const authority = new X509Certificate(Buffer.from(item.rawBytes, "base64"));
        return cert.checkIssued(authority) && cert.verify(authority.publicKey);
      } catch {
        return false;
      }
    });
  if (!issued || cert.ca || !cert.keyUsage?.includes(CODE_SIGNING)) {
    throw unverified("certificate was not signed by a trusted root CA");
  }
  if (time < Date.parse(cert.validFrom) || time > Date.parse(cert.validTo)) {
    throw unverified("certificate was not valid when the signature was logged");
  }
}

/**
 * Verifies, offline, that `artifact` was signed by the signer the policy names. Checks the signature itself; that every
 * transparency-log entry is signed by a log of the trusted root, included in it, and records this artifact, signature
 * and certificate; that the certificate and the authority that issued it were valid at the time the log recorded; and
 * the certificate identity and issuer. Anything else throws {@link DataSignatureError}; nothing is ever returned for a
 * bundle that did not verify.
 *
 * Not checked: the certificate's signed certificate timestamp (SCT), because the log entry already makes the
 * certificate public, and RFC 3161 timestamps, because the time comes from the log.
 */
export function verifyArtifactSignature(
  artifact: Uint8Array | string,
  signatureJson: string | Uint8Array,
  policy: SignerPolicy = DATA_SIGNER,
  trustedRoot: TrustedRoot = getTrustedRoot(),
): VerifiedSigner {
  const artifactBytes = typeof artifact === "string" ? Buffer.from(artifact, "utf8") : artifact;
  const signatureText = typeof signatureJson === "string" ? signatureJson : Buffer.from(signatureJson).toString("utf8");

  let parsed: {
    mediaType?: unknown;
    verificationMaterial?: {
      certificate?: { rawBytes?: string };
      tlogEntries?: unknown[];
    };
    messageSignature?: {
      messageDigest?: { algorithm?: string; digest?: string };
      signature?: string;
    };
  };
  try {
    parsed = JSON.parse(signatureText);
  } catch {
    throw new DataSignatureError("The signature file is not valid JSON.");
  }

  const certDer = decodeBase64(parsed?.verificationMaterial?.certificate?.rawBytes);
  const expectedDigest = decodeBase64(parsed?.messageSignature?.messageDigest?.digest);
  const signatureBuffer = decodeBase64(parsed?.messageSignature?.signature);
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    !BUNDLE_MEDIA_TYPES.includes(parsed.mediaType as string) ||
    !parsed.verificationMaterial ||
    !parsed.verificationMaterial.certificate ||
    !Array.isArray(parsed.verificationMaterial.tlogEntries) ||
    parsed.verificationMaterial.tlogEntries.length === 0 ||
    !parsed.messageSignature ||
    !parsed.messageSignature.messageDigest ||
    !certDer?.length ||
    !expectedDigest?.length ||
    !signatureBuffer?.length
  ) {
    throw new DataSignatureError("The signature file is not a Sigstore bundle: missing required bundle structure");
  }

  let cert: X509Certificate;
  let curve: string | undefined;
  try {
    cert = new X509Certificate(certDer);
    curve = cert.publicKey.asymmetricKeyDetails?.namedCurve;
  } catch (error) {
    throw new DataSignatureError(`The signature did not verify: invalid certificate: ${(error as Error).message}`);
  }

  // shortcut: P-256 keys only, which is what Cosign makes; allow others when a release is signed with one.
  if (curve !== "prime256v1") {
    throw unverified("certificate key is not P-256");
  }

  // Verify digest
  const actualDigest = createHash("sha256").update(artifactBytes).digest();
  if (!actualDigest.equals(expectedDigest)) {
    throw new DataSignatureError("The signature did not verify: digest mismatch");
  }

  // Verify signature
  try {
    const verified = verify("sha256", artifactBytes, cert.publicKey, signatureBuffer);
    if (!verified) {
      throw new DataSignatureError("The signature did not verify: cryptographic signature check failed");
    }
  } catch (error) {
    throw new DataSignatureError(`The signature did not verify: ${(error as Error).message}`);
  }

  // Verify the log entries, and the certificate at the time each one proves
  const signed = { digest: actualDigest, signature: signatureBuffer, certificate: certDer };
  for (const entry of parsed.verificationMaterial.tlogEntries as (LogEntry | null)[]) {
    verifyCertificate(cert, verifyLogEntry(entry, signed, trustedRoot), trustedRoot);
  }

  // Verify identity and issuer
  const identity = extractIdentity(cert.subjectAltName);
  const issuer = extractOidcIssuer(certDer);

  const pattern = new RegExp(policy.identityPattern);
  if (!pattern.test(identity)) {
    throw new DataSignatureError(
      `The signature did not verify: identity "${identity}" does not match policy pattern "${policy.identityPattern}"`,
    );
  }

  if (issuer !== policy.issuer) {
    throw new DataSignatureError(
      `The signature did not verify: issuer "${issuer}" does not match policy issuer "${policy.issuer}"`,
    );
  }

  return { identity, issuer };
}
