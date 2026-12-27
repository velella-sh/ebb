import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { defaultCacheDirectory } from "../../cache-paths.js";
import type { VerifiedSigner } from "../../verify.js";
import { writeCliError } from "../errors.js";
import type { CommandContext } from "../context.js";

export async function runVerify({
  positionals,
  values,
  io,
  json,
  format,
  inputError,
}: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format" | "inputError">): Promise<number> {
  const { BUNDLE_FILE } = await import("../../data-source.js");
  const { verify, verifyArtifactSignature } = await import("../../verify.js");
  let fileArg = positionals[1];
  if (!fileArg) {
    const activeBundle = join(defaultCacheDirectory(), "current", BUNDLE_FILE);
    if (existsSync(activeBundle)) {
      fileArg = activeBundle;
    } else {
      return inputError(
        "package-file-not-found",
        "Missing file argument.",
        "Usage: ebb verify <file> [--signature <sig-file>]",
      );
    }
  }

  const filePath = resolve(fileArg);
  const signatureArg = typeof values.signature === "string" ? values.signature : undefined;
  const {
    DATA_DELTA_SCHEMA_VERSION,
    DataDeltaError,
    checkDeltaTargetSignature,
    deltaBaseMatches,
    LARGE_DELTA_MEMORY_BYTES,
    parseDataDelta,
    reconstructDataDelta,
  } = await import("../../data-update/delta.js");

  let fileBytes: Buffer;
  try {
    fileBytes = readFileSync(filePath);
  } catch {
    return inputError(
      "package-file-not-found",
      `Bundle file not found: ${filePath}`,
      "Pass a readable file or provide input on stdin.",
    );
  }

  let deltaPreview: ReturnType<typeof parseDataDelta> | undefined;
  try {
    const candidate = JSON.parse(fileBytes.toString("utf8")) as {
      schemaVersion?: unknown;
      manifest?: { schemaVersion?: unknown };
    } | null;
    if (
      candidate?.schemaVersion === DATA_DELTA_SCHEMA_VERSION ||
      candidate?.manifest?.schemaVersion === DATA_DELTA_SCHEMA_VERSION
    )
      deltaPreview = parseDataDelta(fileBytes, LARGE_DELTA_MEMORY_BYTES);
  } catch (err) {
    if (err instanceof Error && err.name === "DataDeltaError") {
      return writeCliError(json ? io.stdout : io.stderr, err, {
        json,
        exit: 2,
        context: `Verification failed for ${fileArg}`,
        remedy: "Check the delta manifest and its base identity.",
        legacyFields: { file: fileArg },
      });
    }
  }
  const sigPath = signatureArg
    ? resolve(signatureArg)
    : deltaPreview
      ? join(dirname(filePath), deltaPreview.manifest.target.signature.name)
      : `${filePath}.sigstore.json`;

  let signatureJson: string;
  try {
    signatureJson = readFileSync(sigPath, "utf8");
  } catch {
    return inputError(
      "package-file-not-found",
      `Signature file not found: ${sigPath}`,
      "Pass a readable file or provide input on stdin.",
    );
  }

  try {
    if (deltaPreview) {
      const delta = deltaPreview;
      const { verifyDataBundle } = await import("../../verify.js");
      let baseBytes: Buffer | undefined;
      const baseArg = typeof values.base === "string" ? values.base : undefined;
      if (baseArg) {
        baseBytes = readFileSync(resolve(baseArg));
      } else {
        const defaultBase = join(defaultCacheDirectory(), "current", BUNDLE_FILE);
        if (existsSync(defaultBase)) {
          const candidate = readFileSync(defaultBase);
          if (deltaBaseMatches(delta, candidate)) baseBytes = candidate;
        }
      }
      if (!baseBytes) throw new DataDeltaError("Verify a delta with --base <bundle> or an active cached base.");
      if (!deltaBaseMatches(delta, baseBytes))
        throw new DataDeltaError("The base bundle does not match the delta base identity.");
      const targetBytes = reconstructDataDelta(delta, baseBytes, LARGE_DELTA_MEMORY_BYTES);
      checkDeltaTargetSignature(delta, Buffer.from(signatureJson));
      const target = verifyDataBundle(targetBytes, signatureJson);
      const manifest = target.bundle.manifest;
      if (format === "json") {
        io.stdout.write(
          `${JSON.stringify(
            {
              ok: true,
              file: fileArg,
              status: "valid",
              type: "delta",
              version: manifest.version,
              baseVersion: delta.manifest.base.version,
              schemaVersion: manifest.schemaVersion,
              sequence: manifest.sequence,
              ecosystem: manifest.ecosystem ?? null,
              contentDigest: manifest.contentDigest,
              files: manifest.files.length,
              signer: { identity: target.signer.identity, issuer: target.signer.issuer },
            },
            null,
            2,
          )}\n`,
        );
      } else {
        io.stdout.write(
          `Verified: ${fileArg}\nStatus: valid\nType: delta\nSigner: ${target.signer.identity}\nIssuer: ${target.signer.issuer}\nVersion: ${manifest.version} (${manifest.schemaVersion})\nBase: ${delta.manifest.base.version}\nSequence: ${manifest.sequence}\nDigest: ${manifest.contentDigest}\nFiles: ${manifest.files.length}\n`,
        );
      }
      return 0;
    }

    let isBundle = true;
    let verifiedBundle: ReturnType<typeof verify> | undefined;
    let verifiedSigner: VerifiedSigner;

    try {
      verifiedBundle = verify(fileBytes, signatureJson);
      verifiedSigner = verifiedBundle.signer;
    } catch (bundleErr) {
      const msg = bundleErr instanceof Error ? bundleErr.message : String(bundleErr);
      if (
        msg.includes("not valid JSON") ||
        msg.includes("must have a manifest") ||
        msg.includes("Unsupported bundle format")
      ) {
        isBundle = false;
        verifiedSigner = verifyArtifactSignature(fileBytes, signatureJson);
      } else {
        throw bundleErr;
      }
    }

    if (format === "json") {
      const out =
        isBundle && verifiedBundle
          ? {
              ok: true,
              file: fileArg,
              status: "valid",
              version: verifiedBundle.bundle.manifest.version,
              schemaVersion: verifiedBundle.bundle.manifest.schemaVersion,
              sequence: verifiedBundle.bundle.manifest.sequence,
              ecosystem: verifiedBundle.bundle.manifest.ecosystem ?? null,
              contentDigest: verifiedBundle.bundle.manifest.contentDigest,
              files: verifiedBundle.bundle.manifest.files.length,
              signer: {
                identity: verifiedSigner.identity,
                issuer: verifiedSigner.issuer,
              },
            }
          : {
              ok: true,
              file: fileArg,
              status: "valid",
              type: "artifact",
              signer: {
                identity: verifiedSigner.identity,
                issuer: verifiedSigner.issuer,
              },
            };
      io.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    } else {
      let text = `Verified: ${fileArg}\nStatus: valid\nSigner: ${verifiedSigner.identity}\nIssuer: ${verifiedSigner.issuer}\n`;
      if (isBundle && verifiedBundle) {
        text += `Version: ${verifiedBundle.bundle.manifest.version} (${verifiedBundle.bundle.manifest.schemaVersion})\n`;
        text += `Sequence: ${verifiedBundle.bundle.manifest.sequence}\n`;
        if (verifiedBundle.bundle.manifest.ecosystem) {
          text += `Ecosystem: ${verifiedBundle.bundle.manifest.ecosystem}\n`;
        }
        text += `Digest: ${verifiedBundle.bundle.manifest.contentDigest}\n`;
        text += `Files: ${verifiedBundle.bundle.manifest.files.length}\n`;
      }
      io.stdout.write(text);
    }
    return 0;
  } catch (err) {
    return writeCliError(json ? io.stdout : io.stderr, err, {
      json,
      exit: 2,
      context: `Verification failed for ${fileArg}`,
      remedy: "Check that the signature matches the input file and comes from the expected signer.",
      legacyFields: { file: fileArg },
    });
  }
}
