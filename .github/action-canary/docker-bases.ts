import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// The directory cataloger covers package manifests and Action workflows, so
// attach the official images declared by the two pinned source Dockerfiles.
export interface ContainerComponent {
  type: "container";
  name: string;
  version: string;
  purl: string;
  "bom-ref": string;
}

export function dockerBases(dockerfile: string): ContainerComponent[] {
  const args = new Map<string, string>();
  const packages = new Map<string, ContainerComponent>();
  const expand = (value: string): string =>
    value.replace(/\$\{(\w+)\}|\$(\w+)/gu, (token, braced?: string, bare?: string) => args.get(braced || bare || "") ?? token);
  for (const line of dockerfile.split("\n")) {
    const arg = /^ARG\s+(\w+)=([^\s#]+)/iu.exec(line);
    if (arg?.[1] && arg[2]) args.set(arg[1], expand(arg[2]));
    const from = /^FROM\s+(?:--platform=\S+\s+)?(\S+)/iu.exec(line);
    if (!from?.[1]) continue;
    const image = /^(?:(?:docker\.io\/)?library\/)?(alpine|debian|golang|node|python|ubuntu):([\w.-]+)(?:@sha256:[a-f0-9]+)?$/u.exec(expand(from[1]));
    if (!image?.[1] || !image[2]) continue;
    const [, name, version] = image;
    const purl = `pkg:docker/library/${name}@${version}`;
    packages.set(purl, { type: "container", name, version, purl, "bom-ref": purl });
  }
  return [...packages.values()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , dockerfilePath, sbomPath] = process.argv;
  if (!dockerfilePath || !sbomPath) throw new Error("Usage: docker-bases.ts <Dockerfile> <sbom.json>");
  const sbom = JSON.parse(readFileSync(sbomPath, "utf8")) as { components?: unknown[] };
  const components = dockerBases(readFileSync(dockerfilePath, "utf8"));
  if (components.length === 0) throw new Error("The pinned Dockerfile did not declare a versioned official base image");
  sbom.components = [...(sbom.components ?? []), ...components];
  writeFileSync(sbomPath, JSON.stringify(sbom));
}
