# Signed distribution fixtures

[`capture.json`](capture.json) records each immutable download, its SHA-256, and the single-byte change made to the signed release log. Neither Sigstore bundle has been edited. The trusted root comes from a pinned [Sigstore public-good trust root](https://github.com/sigstore/root-signing/blob/c9bda74ad2221f938f7d2e0295ca3aad2da710a8/targets/trusted_root.json). The original signed log is from [data-v2026.12.04](https://github.com/velella-sh/ebb/releases/tag/data-v2026.12.04).

The [v0.2.1 npm attestation](https://github.com/velella-sh/ebb/releases/tag/v0.2.1) is a GitHub DSSE envelope. GitHub CLI verifies it with the same pinned root against the actual npm tarball, whose SHA-256 is `cf34ee5d1e856300477b4dcb9c3853f776fa21fb25bfd1a1bc4c24248865ef8b`. Its signing identity belongs to `release.yml`. The JavaScript blob signature vector tests that workflow policy against the intact Cosign-signed release log. This exercises identity rejection after verifying a valid blob signature. The fixture set stores the npm attestation without the npm tarball.

Recreate the downloaded and tampered files from the repository root with Node 22. Recreate the message vectors separately. Their expected digests are computed with `node:crypto`, not with Ebb's verifier.

```bash
node --experimental-strip-types tools/conformance/capture-distribution.ts
node --experimental-strip-types tools/conformance/distribution-vectors.ts
```
