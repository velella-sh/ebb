import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { check, run, sha256 } from "../../tools/process/exec.ts";

const [mode, directory, identity] = process.argv.slice(2);
check(directory && identity, "Supply sign or verify, the asset directory and the certificate identity.");
check(mode === "sign" || mode === "verify", "Use sign or verify.");
process.chdir(directory);
const assets = readdirSync(".")
  .filter((name) => name.startsWith("cutoff-") && name.endsWith(".json"))
  .sort();
check(assets.length, "No cutoff JSON assets to sign or verify.");
const sums = assets.map((file) => `${sha256(file)}  ${file}\n`).join("");
if (mode === "sign") writeFileSync("SHA256SUMS", sums);
check(readFileSync("SHA256SUMS", "utf8") === sums, "SHA256SUMS does not match the complete selection of cutoff assets.");
for (const file of [...assets, "SHA256SUMS"]) {
  const bundle = ["--bundle", `${file}.sigstore.json`];
  if (mode === "sign") run("cosign", ["sign-blob", "--yes", ...bundle, file]);
  run("cosign", ["verify-blob", ...bundle, "--certificate-oidc-issuer", "https://token.actions.githubusercontent.com", "--certificate-identity", identity, file]);
}
