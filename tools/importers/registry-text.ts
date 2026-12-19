import { isoDate } from "./canonical.js";

const notes = {
  npm: "npm publishes the maintainer’s deprecation flag for these versions.",
  NuGet: "NuGet publishes the deprecation notice for these versions.",
  Packagist: "Packagist publishes the package abandonment flag.",
};

export function publisher(registry: keyof typeof notes) {
  return { reason: "sole-publisher" as const, note: notes[registry] };
}

export function noDeadline(source: string, now: Date) {
  return { reason: "vendor-gives-no-date" as const, source, checkedAt: isoDate(now) };
}

export function noSuccessor(source: string) {
  return { reason: "vendor-names-none" as const, source };
}

export function deprecatedTitle(name: string, majors?: string) {
  if (!majors) return `${name} is deprecated`;
  return majors.includes("–") ? `${name} majors ${majors} are deprecated` : `${name} major ${majors} is deprecated`;
}

export function nugetSummary(name: string, count: number, reasons: string, message?: string) {
  const versions = count === 1 ? "version" : "versions";
  const reason = reasons.includes(", ") ? "reasons" : "reason";
  const claim = `NuGet marks ${count} listed stable ${versions} of ${name} as deprecated (${reason}: ${reasons}).`;
  return message ? `${claim} The publisher's message: "${message}"` : claim;
}

export function packagistSummary(name: string, replacement: string | undefined, namesPackage: boolean) {
  const marked = `Packagist marks ${name} as abandoned`;
  if (replacement === undefined) return `${marked}.`;
  if (namesPackage) return `${marked}, and the author suggests using ${replacement} instead.`;
  return `${marked}, and the author points to ${replacement}.`;
}
