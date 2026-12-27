/** Terms, targets and request limits of every registry crawl source. docs/registry-crawl.md explains each entry. */
export const CRAWL_USER_AGENT = "ebb-importer (+https://github.com/velella-sh/ebb)";

export const crawlSources = {
  npm: {
    target: 61_000,
    metadata: "https://registry.npmjs.org/",
    terms: "https://docs.npmjs.com/policies/open-source-terms",
    ranking: "download-counts package (MIT)",
    requestsPerSecond: 5,
    concurrency: 8,
  },
  pypi: {
    target: 15_000,
    metadata: "https://pypi.org/pypi/",
    terms: "https://policies.python.org/pypi.org/Terms-of-Service/",
    ranking: "top-pypi-packages release archived on Zenodo (CC BY 4.0)",
    requestsPerSecond: 10,
    concurrency: 10,
  },
  rubygems: {
    target: 8_000,
    metadata: "https://rubygems.org/pages/data",
    terms: "https://rubygems.org/policies/terms-of-service",
    ranking: "gem_downloads table of the weekly dump",
    requestsPerSecond: 1,
    concurrency: 1,
  },
  crates: {
    target: 7_000,
    metadata: "https://static.crates.io/db-dump.tar.gz",
    terms: "https://crates.io/data-access",
    ranking: "crate_downloads table of the daily dump",
    requestsPerSecond: 1,
    concurrency: 1,
  },
  packagist: {
    target: 5_000,
    metadata: "https://repo.packagist.org/p2/",
    terms: "https://packagist.org/apidoc",
    ranking: "explore/popular.json",
    requestsPerSecond: 10,
    concurrency: 8,
  },
  nuget: {
    target: 4_000,
    metadata: "https://api.nuget.org/v3/",
    terms: "https://www.nuget.org/policies/Terms",
    ranking: "V3 search totalDownloads",
    requestsPerSecond: 10,
    concurrency: 4,
  },
} as const;

export type CrawlRegistry = keyof typeof crawlSources;
export const crawlRegistries = Object.keys(crawlSources) as CrawlRegistry[];
export const COHORT_PATH = "metrics/coverage/top-packages.json.gz";
