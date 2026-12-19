// Relocation finder for dead sources (sub-issue 5).
// Handles HTTP redirects, renamed GitHub repositories, moved markdown files, and candidate validation.

import { containsDate } from "../sources/source-date.js";
import { normalizeGitHubBlobUrl, fetchGitHubFileViaApi } from "../sources/check-sources.js";

export interface RelocateResult {
  relocated: boolean;
  newUrl?: string | undefined;
  method?: "http-redirect" | "github-repo-redirect" | "github-moved-file" | undefined;
  dateFound: boolean;
  reason?: string | undefined;
}

export interface RelocateOptions {
  fetchFn?: typeof fetch | undefined;
  token?: string | undefined;
  deadline?: string | undefined;
}

/** Tries to find relocated source via HTTP redirects or GitHub repo redirects */
export async function findRelocatedSource(oldUrl: string, options: RelocateOptions = {}): Promise<RelocateResult> {
  const fetchFn = options.fetchFn ?? fetch;

  // 1. Check HTTP Redirect
  try {
    const headRes = await fetchFn(oldUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        "user-agent": "ebb-source-heal (+https://github.com/velella-sh/ebb)",
      },
    });

    const finalUrl = headRes.url;
    if (headRes.ok && finalUrl && finalUrl !== oldUrl) {
      let bodyText = "";
      try {
        bodyText = await headRes.text();
      } catch {
        // ignore
      }
      const hasDate = options.deadline ? containsDate(bodyText, options.deadline) : true;
      if (hasDate) {
        return {
          relocated: true,
          newUrl: finalUrl,
          method: "http-redirect",
          dateFound: true,
        };
      }
    }
  } catch {
    // continue to next strategy
  }

  // 2. Check GitHub Repository / File relocation
  const raw = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/u.exec(oldUrl);
  const blobUrl = raw ? `https://github.com/${raw[1]}/blob/${raw[2]}/${raw[3]}` : oldUrl;
  const parsed = normalizeGitHubBlobUrl(blobUrl);
  if (parsed) {
    const { owner, repo, ref, path } = parsed;
    // Check if repo was renamed via GitHub Repo API
    const repoApiUrl = `https://api.github.com/repos/${owner}/${repo}`;
    try {
      const headers: Record<string, string> = {
        "user-agent": "ebb-source-heal",
        accept: "application/vnd.github.v3+json",
      };
      if (options.token) headers.authorization = `Bearer ${options.token}`;

      const repoRes = await fetchFn(repoApiUrl, { headers });
      if (repoRes.ok) {
        const repoData = (await repoRes.json()) as { full_name?: string; default_branch?: string };
        const repository = repoData.full_name ?? `${owner}/${repo}`;
        const moved = repository.toLowerCase() !== `${owner}/${repo}`.toLowerCase();
        let candidateRef = ref;
        if (repoData.default_branch && encodeURIComponent(repoData.default_branch) !== ref) {
          const current = await fetchGitHubFileViaApi(
            `https://github.com/${repository}/blob/${ref}/${path}`,
            options.token,
            fetchFn,
          );
          if (current?.status === 404) candidateRef = encodeURIComponent(repoData.default_branch);
        }
        if (moved || candidateRef !== ref) {
          const candidateBlob = `https://github.com/${repository}/blob/${candidateRef}/${path}`;
          const fileObs = await fetchGitHubFileViaApi(candidateBlob, options.token, fetchFn);
          if (fileObs?.status === 200 && fileObs.contentSnippet) {
            const hasDate = options.deadline ? containsDate(fileObs.contentSnippet, options.deadline) : true;
            if (hasDate) {
              return {
                relocated: true,
                newUrl: raw ? `https://raw.githubusercontent.com/${repository}/${candidateRef}/${path}` : candidateBlob,
                method: moved ? "github-repo-redirect" : "github-moved-file",
                dateFound: true,
              };
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    relocated: false,
    dateFound: false,
    reason: "No valid relocated candidate found",
  };
}
