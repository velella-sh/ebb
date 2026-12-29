# Site build and deploy performance

Measured on 2026-12-29 for milestone "Site Performance" (#3382, #3383, #3384, #3385).

## Baseline

Run 52525426167 (commit `6479d8b87`, before Mizzen 0.2.15 and Lateen 0.2.10):

| Step | Seconds |
| :--- | ---: |
| Build and check the site | 1963 |
| upload-pages-artifact | 41 |
| deploy-pages | 101 |
| Deploy job: `npm ci` | 7 |
| Deploy job: `npm run build` | 16 |
| Deploy job: all post-deploy checks | 4 |

## Published artifact by output

Artifact of the same run, 704 MB as uploaded. MB columns are raw and zlib level 6.

| Output | Files | Raw MB | Compressed MB | Decision |
| :--- | ---: | ---: | ---: | :--- |
| HTML pages | 19369 | 770 | 142 | Required. |
| Social cards | 14472 | 596 | 531 | Record pages now share `docs/brand/social.png`. |
| Static API | 15210 | 144 | 19 | Required: published API. |
| Other | 807 | 97 | 9 | Not a per-page output. |
| Data and schemas | 60 | 52 | 3 | Required: published downloads. |
| `index.json` (page-json) | 14470 | 35 | 10 | Required: documented in `docs/site-data.md`. |
| `index.md` (twins) | 14470 | 9 | 3 | Required: what agents and "copy as Markdown" read. |
| `agent.json` (page-agent) | 13917 | 7 | 4 | Kept: 4 MB, and the generated `AGENTS.md` points agents to it. |
| Pagefind | 11248 | 6 | 6 | Required: site search. |
| Other assets | 88 | 4 | 1 | Required. |

## Decisions

- **Social cards.** Only docs pages draw their own card. Each record template sets `social: false` and `image:`, so
  link previews keep an image.
- **Mizzen flags.** `--no-cache`, because the runner is thrown away. `--workers auto` stays: it is the runner's CPU
  count. `--diagnose` on the one existing build uploads `site-build-profile`, daily and on every deploy.
- **Superseded builds.** No extra tip gate. With `cancel-in-progress: false`, GitHub keeps one running and one pending
  run per group, and a newer push replaces the pending one before it starts. Cancelling the running one could starve
  the site during a batch of merges. A check against main's head could skip a deploy, since a newer commit may not
  match the workflow's paths.
- **Deploy job.** It downloads `dist/` and the generated registry files from the build job instead of compiling again.
  The checks run one after another: together they take about 4 seconds.
- **Caches.** npm downloads through `setup-node`, Playwright browsers through `actions/cache`. `--with-deps` still
  installs apt packages.
- **`npm run build`.** A cold local run is about 31 seconds, and `tsc -b` is 30 of them. The other four steps take
  under 2 seconds together, so running them in parallel gains nothing. A `tsbuildinfo` cache would have to restore
  `dist/` too and risks stale output, so it is not used.

## After the change

Not measured before merge: the site build needs the signed release, which only CI prepares. Read the step times and
the artifact size from the first `deploy-site` run on `main`, and cache hits from the second.
