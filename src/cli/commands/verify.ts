import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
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
  const sigPath = signatureArg ? resolve(signatureArg) : `${filePath}.sigstore.json`;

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
              sequence: verifiedBundle.bundle.manifest.sequence ?? null,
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
        if (verifiedBundle.bundle.manifest.sequence) {
          text += `Sequence: ${verifiedBundle.bundle.manifest.sequence}\n`;
        }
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
