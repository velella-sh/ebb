import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// The directory cataloger covers package manifests and Action workflows, so
// attach the official images declared by the two pinned source Dockerfiles.
export function dockerBases(dockerfile) {
  const args = new Map();
  const packages = new Map();
  const expand = (value) => value.replace(/\$\{(\w+)\}|\$(\w+)/gu, (token, braced, bare) => args.get(braced || bare) ?? token);
  for (const line of dockerfile.split("\n")) {
    const arg = /^ARG\s+(\w+)=([^\s#]+)/iu.exec(line);
    if (arg) args.set(arg[1], expand(arg[2]));
    const from = /^FROM\s+(?:--platform=\S+\s+)?(\S+)/iu.exec(line);
    if (!from) continue;
    const image = /^(?:(?:docker\.io\/)?library\/)?(alpine|debian|golang|node|python|ubuntu):([\w.-]+)(?:@sha256:[a-f0-9]+)?$/u.exec(expand(from[1]));
    if (!image) continue;
    const [, name, version] = image;
    const purl = `pkg:docker/library/${name}@${version}`;
    packages.set(purl, { type: "container", name, version, purl, "bom-ref": purl });
  }
  return [...packages.values()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , dockerfilePath, sbomPath] = process.argv;
  const sbom = JSON.parse(readFileSync(sbomPath, "utf8"));
  const components = dockerBases(readFileSync(dockerfilePath, "utf8"));
  if (components.length === 0) throw new Error("The pinned Dockerfile did not declare a versioned official base image");
  sbom.components = [...(sbom.components ?? []), ...components];
  writeFileSync(sbomPath, JSON.stringify(sbom));
}
