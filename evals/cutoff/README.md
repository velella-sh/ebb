# Cutoff question set

The question set uses Ebb's signed [2026.11.11 release](https://github.com/velella-sh/ebb/releases/tag/data-v2026.11.11) and a reference date of 11 November 2026 UTC. Each option has a concrete package or release version, a lifecycle label and the matching signed rule IDs. The evidence map records each ID's event, date when known and original source URLs.

The questions ask for a deployment or dependency decision. Each prompt supplies one or two options and an abstention. The question set contains 150 questions, 157 options and 133 distinct cited rules across 20 ecosystems. Seven questions compare two choices. These counts describe the corpus. They are independent of any model's answers.

| Ecosystem | Questions |
| --- | ---: |
| Android | 7 |
| CI images | 5 |
| Container | 21 |
| Dart | 3 |
| Database | 21 |
| Deno and Bun | 3 |
| .NET | 6 |
| Elixir and Erlang | 4 |
| GitHub Actions | 16 |
| Go | 6 |
| Java | 6 |
| Kubernetes | 10 |
| Node.js | 8 |
| npm | 7 |
| PHP | 5 |
| Python | 6 |
| Ruby | 6 |
| Rust | 2 |
| Shell | 5 |
| Swift and Apple developer tools | 3 |

The key contains 128 end-of-life options, 8 deprecated options and 21 fine options. End-of-life includes matching unsupported or removed events under the stated scope. Fine requires recorded, dated support-ending evidence after the reference day. Ongoing support, patch availability and general suitability can change independently of this lifecycle label.

The key is derived with Ebb's scoped `check()` on matching signed rules for each ecosystem. Package-level npm and PyPI rules can include usage guidance. Runtime, image and toolchain prompts use rule matches without usage selectors. Android and Apple questions specify the relevant store submission scope where the evidence requires it. Draw conclusions about the named choices and deployment scopes.

## Reproduce the offline replay

```bash
npm ci
npm run build
node dist/evals/cutoff/run.js
node dist/evals/cutoff/run.js --prompts
```

The first command after the build scores the 20 labelled synthetic response fixtures and prints the raw input, selected option or abstention, and expected judgement for each row. The second prints both neutral prompt arms in order. Only the with-Ebb arm adds the pinned lifecycle events, dates and original URLs. Outputs use a fixed order and contain no run timestamp.

To rederive all 150 answer keys from authenticated release files, use the pinned SHA-256 already stored in the question-set header and the published 0.2.0 reader for the historical format. The current signature checks still verify both the bundle and its signed release log.

```bash
release_dir=$(mktemp -d)
verifier_dir=$(mktemp -d)
gh release download data-v2026.11.11 --repo velella-sh/ebb --dir "$release_dir" \
  --pattern 'ebb-data-2026.11.11.json*' --pattern 'release-log.jsonl*'
npm install --prefix "$verifier_dir" --no-audit --no-fund @velella/ebb@0.2.0
node dist/evals/cutoff/run.js \
  --bundle "$release_dir/ebb-data-2026.11.11.json" \
  --signature "$release_dir/ebb-data-2026.11.11.json.sigstore.json" \
  --historical-verifier "$verifier_dir/node_modules/@velella/ebb"
```

A comparison of measured model answers requires recorded raw outputs from matched model runs. The scorer audit against those outputs is tracked separately. See [#698](https://github.com/velella-sh/ebb/issues/698) and [#743](https://github.com/velella-sh/ebb/issues/743).

## Build the comparison offline

```bash
node dist/tools/cutoff-report.js --preview --out cutoff-preview
```

This produces a clearly labelled synthetic Markdown preview, a 1200×630 SVG and an audit sample. The manually dispatched **Cutoff report preview** workflow runs the same command and uploads its files as a GitHub Actions artifact.

For a measured run, provide one JSON file per pinned model. The JSON uses `schemaVersion: "ebb.cutoff.recorded.v1"` and `origin: "provider-api"`. Each file contains `provider`, `model`, `date` (UTC day), `cutoff` (provider-stated training or knowledge cutoff, `YYYY-MM` or `YYYY-MM-DD`), `cutoffSource` (the provider documentation URL), `settings` (`temperature` and `maxOutputTokens`), `questionSetSha256`, and an `answers` array. The digest is SHA-256 of `JSON.stringify()` applied to the parsed question set. Each answer has `questionId`, `arm` (`baseline` or `with-ebb`), `prompt` (the full text from `run.js --prompts`) and `raw` (the unchanged reply text). Transport or quota errors must be resolved separately, since the renderer requires one response per question and arm. Preserve refusals and unusual replies for scoring. Never repeat a request based on the content of its response.

```bash
node dist/tools/cutoff-report.js --recorded recordings/cutoff-raw-*.json \
  --raw-url https://github.com/velella-sh/ebb/releases/tag/cutoff-YYYY-MM-DD \
  --out cutoff-output
```

The report lists each outcome's count and Wilson interval for overall and per-ecosystem paired-arm rates. Its headline and SVG show the first model in model-ID order. Both audit JSON files include the question-set digest. The preview records `synthetic-fixture` as its source and the recorded-answer audit uses `provider-api`. For the manual audit, `cutoff-audit.json` selects up to 20 replies without replacement by sorting the SHA-256 digest of `ebb-cutoff-audit-v1`, a NUL separator and the provider/model/question/arm ID. Compare each raw reply independently with the question and its signed answer key. Report the disagreement count over audited replies in [#743](https://github.com/velella-sh/ebb/issues/743), along with the seed and row IDs so the sample can be reproduced.

## Plan for collecting and publishing real replies

The proposed first run uses two pinned model snapshots, 150 questions and two arms, for 300 calls per model and 600 total. Use one independent user message per call, temperature 0, an output limit of 32 tokens, and omit tools and additional system instructions. Select model access and authorize the spend before running. Provide credentials through the trusted runner's environment (`OPENAI_API_KEY` and `ANTHROPIC_API_KEY`).

| Provider | API and snapshot | Cutoff label | Text rates per million tokens |
| --- | --- | --- | --- |
| OpenAI | Chat Completions, `gpt-4.1-mini-2025-04-14`, `max_completion_tokens: 32` | 2024-06-01 knowledge cutoff | $0.40 input, $1.60 output. [OpenAI model documentation](https://developers.openai.com/api/docs/models/gpt-4.1-mini) |
| Anthropic | Messages API `2023-06-01`, `claude-haiku-4-5-20251001`, `max_tokens: 32` | 2025-07 training data cutoff | $1 input, $5 output. [Anthropic model documentation](https://platform.claude.com/docs/en/models/haiku-4-5/overview) |

At a planning allowance of 2,000 input tokens and 32 output tokens per call, the total is about $0.90 before taxes. This is a token-based estimate. Confirm snapshot availability and pricing before dispatch. OpenAI lists the proposed snapshot for shutdown on 14 January 2027. [OpenAI deprecation schedule](https://developers.openai.com/api/docs/deprecations)

Record the OpenAI run with `OPENAI_API_KEY` exported in your own shell. The first command is a smoke run: it sends the first N questions in both arms, prints each raw reply and writes nothing. The second records all 300 calls. It sends one user message per call, makes no retries, stops at the first API error and refuses to overwrite an existing file.

```bash
node dist/evals/cutoff/record.js --limit 5
node dist/evals/cutoff/record.js --out recordings/cutoff-raw-openai-gpt-4.1-mini-2025-04-14.json
```

The manual **Cutoff report record** workflow does the same run on a GitHub runner. It needs the repository secret `OPENAI_API_KEY`, which a repository admin must add. It never runs on push. Give it a `cutoff-YYYY-MM-DD` tag. It records, scores, builds the report, card and audit sample, and uploads them as a candidate artifact. With `publish` set it also creates a draft release with the raw files and `SHA256SUMS`, and refuses to touch an existing release. A maintainer completes the audit before publishing the draft.

After an authorized run, verify the question set and both arms and complete the manual scorer audit. A maintainer can then attach the checked `cutoff-raw-*.json` files and `cutoff-questions.json` (a copy of the exact source question set) to the approved release and publish the generated Markdown and SVG to `docs/cutoff-report.md` and `docs/assets/cutoff-card.svg`. Mizzen uses the report's headline rates to generate the PNG for link previews. Check the deployed page, SVG download and PNG link preview before closing [#822](https://github.com/velella-sh/ebb/issues/822). Live recording and release publication are tracked in [#698](https://github.com/velella-sh/ebb/issues/698) and [#807](https://github.com/velella-sh/ebb/issues/807).

## Audit of the 4 December 2026 run

The SHA-256-verified recording and question-set files linked from the
[cutoff-2026-12-04 release](https://github.com/velella-sh/ebb/releases/tag/cutoff-2026-12-04)
account for all 300 recorded replies. Of the 273 replies scored unclear, 272
were the exact text `PASS` (136 per arm). The remaining reply was `PICK B`
for the single-choice `swift-003` with-Ebb prompt. The archive stores response
text and has no provider finish reason. No archived reply shows a refusal or
a visibly truncated response. Keep the 32-token limit, response instruction
and scorer for the first monthly method. A longer limit or broader parser
would leave the dominant source of unclear replies, explicit passes, intact.

The first monthly method is frozen in `evals/cutoff/method.json`. Its control
question file is byte-identical to the question-set asset in the December
release. Generate the first-of-month question set from a named signed data
release and its signed release log:

```sh
node dist/evals/cutoff/month-questions.js --as-of YYYY-MM-01 \
  --bundle path/to/ebb-data-YYYY.MM.DD.json \
  --signature path/to/ebb-data-YYYY.MM.DD.json.sigstore.json \
  --version YYYY.MM.DD --sha256 <hex-digest> --out month-questions.json
```

The generated monthly set keeps the frozen choices and refreshes the answer
key and evidence at the new UTC reference day. Each choice still needs
supporting evidence. If any choice lacks evidence, the whole question is
omitted from that month. The report records the resulting denominator for
each set and retains the frozen control questions for comparison.

## Render a monthly report offline

With the generated monthly questions, frozen control questions and local
recording files, pass a JSON file with `monthly` and `control` entries.
Each entry has a `questions` path and a `recordings` array of paths. The
report requires the same model snapshots for both sets and the method ID
and digest in every recording.

```sh
node dist/tools/cutoff-report.js --monthly-input paths.json \
  --raw-url "https://github.com/velella-sh/ebb/releases/tag/$tag" \
  --out cutoff-output
```

This writes the history JSON, updated index, monthly page and card to the
output directory. It only reads local recordings and includes each raw
file’s SHA-256 digest in the report. The synthetic preview workflow exercises
the signer without recording replies, spending credits, or creating a
release.
