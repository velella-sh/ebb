/**
 * NuGet package ids the `dotnet-2` importer checks for deprecation.
 *
 * NuGet has no list of deprecated packages: a publisher marks a package, per version, with a deprecation
 * (reasons, a message, and sometimes an alternate package). The importer combines these seeds with the ranked selection
 * and reads each package's registration for affected ranges. Keep the list sorted.
 */
// These package names keep the older dotnet-2 rule-ID spelling.
export const NUGET_LEGACY_CANDIDATES: readonly string[] = [
  "Microsoft.Azure.DocumentDB",
  "Microsoft.Azure.ServiceBus",
  "Microsoft.Azure.Storage.Blob",
  "System.Data.SqlClient",
  "WindowsAzure.Storage",
];

export const NUGET_CANDIDATES: readonly string[] = [
  ...NUGET_LEGACY_CANDIDATES,
  "Microsoft.AspNetCore.Mvc",
  "Microsoft.IdentityModel.Clients.ActiveDirectory",
  "NEST",
  "xunit",
].sort();
