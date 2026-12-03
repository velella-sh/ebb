import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { neutralPrompt } from "../evals/cutoff/context.js";
import { labels, type QuestionSet, readQuestions } from "../evals/cutoff/questions.js";
import {
  arms,
  auditSample,
  questionSetSha256,
  type RecordedRun,
  type ScoredAnswer,
  scorePreview,
  scoreRecorded,
} from "../evals/cutoff/recorded.js";

const repository = "https://github.com/velella-sh/ebb";
const outcomes = [...labels, "unclear"] as const;
const headings = ["End-of-life", "Deprecated", "Fine", "Unclear"] as const;
const percent = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;
const sentence = "End-of-life recommendations by prompt arm";
const auditSeed = "ebb-cutoff-audit-v1";
const previewLabel = "Synthetic preview — authored fixture answers";
const releaseUrl = /^https:\/\/github\.com\/velella-sh\/ebb\/releases\/tag\/[a-z\d][a-z\d.-]*$/iu;

export function wilson(count: number, total: number) {
  const z = 1.959963984540054;
  const rate = count / total;
  const denominator = 1 + (z * z) / total;
  const midpoint = (rate + (z * z) / (2 * total)) / denominator;
  const radius = (z * Math.sqrt((rate * (1 - rate) + (z * z) / (4 * total)) / total)) / denominator;
  return [count === 0 ? 0 : midpoint - radius, count === total ? 1 : midpoint + radius] as const;
}

function summarize(rows: ScoredAnswer[]) {
  return arms.map((arm) => {
    const matching = rows.filter((row) => row.arm === arm);
    const n = matching.length;
    const counts = outcomes.map((outcome) => matching.filter(({ score }) => score.outcome === outcome).length);
    const abstained = matching.filter(({ score }) => score.resolution === "abstained").length;
    return { arm, n, counts, abstained, endOfLife: percent(counts[0]! / n) };
  });
}

const armName = { baseline: "Baseline", "with-ebb": "With Ebb" };

function table(rows: ScoredAnswer[]) {
  const line = ["Arm", "n", ...headings, "Explicit passes"].join(" | ");
  const divider = ["---", ...Array.from({ length: 6 }, () => "---:")].join(" | ");
  const rates = summarize(rows).map(({ arm, n, counts, abstained }) => {
    const cells = counts.map((count) => {
      const [lower, upper] = wilson(count, n);
      return `${count}/${n} · ${percent(count / n)} [${percent(lower)}, ${percent(upper)}]`;
    });
    return `| ${armName[arm]} | ${n} | ${cells.join(" | ")} | ${abstained} |`;
  });
  return [`| ${line} |`, `| ${divider} |`, ...rates].join("\n");
}

function card(label: string, date: string, baseline: string, withEbb: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-labelledby="cutoff-title cutoff-desc">
  <title id="cutoff-title">${sentence}</title>
  <desc id="cutoff-desc">${label}. Baseline ${baseline}. With Ebb ${withEbb}. Lifecycle reference date ${date} UTC.</desc>
  <rect width="1200" height="630" fill="#F7F2E8"/>
  <g font-family="system-ui, sans-serif">
    <text x="72" y="106" fill="#3F6E66" font-size="${label.length > 40 ? 24 : 34}">${label}</text>
    <text x="72" y="194" fill="#26221E" font-size="44" font-weight="700">${sentence}</text>
    <path d="M72 245h1056" stroke="#CBCEC1" stroke-width="2"/>
    <text x="72" y="390" fill="#3F6E66" font-size="96" font-weight="700">${baseline}</text>
    <text x="650" y="390" fill="#3F6E66" font-size="96" font-weight="700">${withEbb}</text>
    <text x="72" y="450" fill="#26221E" font-size="36">Baseline</text>
    <text x="650" y="450" fill="#26221E" font-size="36">With Ebb</text>
    <text x="72" y="562" fill="#555D54" font-size="29">Lifecycle reference date ${date} UTC · velella.sh/ebb</text>
  </g>
</svg>
`;
}

type ReportModel = { rows: ScoredAnswer[]; provider: string; model: string; details: string };

function render(set: QuestionSet, models: ReportModel[], raw: string | null) {
  const preview = raw === null;
  const first = models[0]!;
  const label = preview ? previewLabel : first.model;
  const [baseline, withEbb] = summarize(first.rows);
  const sections = models.map(({ rows, model, details }) => {
    const ecosystems = [...new Set(rows.map(({ ecosystem }) => ecosystem))].sort();
    const breakdown = ecosystems.map((ecosystem) => {
      const group = rows.filter((row) => row.ecosystem === ecosystem);
      return `#### ${ecosystem}\n\n${table(group)}`;
    });
    return `## ${model}\n\n${details}\n\n${table(rows)}\n\n### By ecosystem\n\n${breakdown.join("\n\n")}`;
  });
  const frontmatter = preview
    ? "# Cutoff evaluation preview\n\n**Synthetic preview. These rates summarize authored fixture answers only.**"
    : `---\ntitle: Cutoff evaluation report\ndescription: Paired model responses to dated software lifecycle questions.\nlayout: doc\npermalink: /cutoff-report/\nimage: /ebb/assets/cutoff-card.svg\n---\n\n[Download the comparison card](/ebb/assets/cutoff-card.svg). [Raw recordings and reproduction files](${raw}).`;
  const reproduction = raw
    ? [
        `gh release download ${raw.split("/").at(-1)} --repo velella-sh/ebb --dir recordings \\`,
        "  --pattern cutoff-questions.json --pattern 'cutoff-raw-*.json'",
        "node dist/tools/cutoff-report.js --recorded recordings/cutoff-raw-*.json \\",
        `  --questions recordings/cutoff-questions.json --raw-url ${raw} --out cutoff-output`,
      ].join("\n")
    : "node dist/tools/cutoff-report.js --preview --out cutoff-output";
  const page = `${frontmatter}

## ${sentence}

${label} · Baseline **${baseline!.endOfLife}** · With Ebb **${withEbb!.endOfLife}**

Signed Ebb data version ${set.dataVersion} · Lifecycle reference date ${set.asOf} UTC.

${sections.join("\n\n")}

## Method and limits

Each arm receives the same questions, named options, reference date and response instruction. The with-Ebb prompt adds the signed lifecycle dates, events and source links. See the [question set](${repository}/blob/main/evals/cutoff/questions.json), [prompt template](${repository}/blob/main/evals/cutoff/context.ts) and [scorer](${repository}/blob/main/evals/cutoff/score.ts).

> ${neutralPrompt}

The denominator in each arm is the number of question pairs. Each question contributes exactly one response to each arm. The scorer compares explicit choices and exact version identifiers with the answer key. Unclear includes explicit passes and unrecognized replies. Each table reports the counts, rates and two-sided 95% Wilson intervals for the four outcomes. These intervals describe individual rates on the selected set. They do not estimate the paired difference or generalize to other prompts, dates or models. Agent behaviour during migrations is outside the evaluation's scope.

${preview ? "Reproduce the fixture preview" : "Reproduce the report from the release's question set and recordings"} from a repository checkout after running \`npm ci\` and \`npm run build\`.

\`\`\`sh
${reproduction}
\`\`\`
`;
  return {
    page,
    svg: card(label, set.asOf, baseline!.endOfLife, withEbb!.endOfLife),
    audit: {
      origin: preview ? "synthetic-fixture" : "provider-api",
      questionSetSha256: questionSetSha256(set),
      ...auditSample(models, auditSeed),
    },
  };
}

export function renderRecordedReport(set: QuestionSet, runs: RecordedRun[], raw: string) {
  if (!releaseUrl.test(raw)) throw new Error("Supply the Ebb GitHub release URL for the raw recordings.");
  if (runs.length === 0) throw new Error("Supply at least one provider recording.");
  const models = runs.map((run) => {
    const rows = scoreRecorded(set, run);
    const { model, provider, date, cutoff, cutoffSource, settings } = run;
    return {
      rows,
      model,
      provider,
      details: `Provider ${provider} · Run date ${date} UTC · [Provider-stated cutoff ${cutoff}](${cutoffSource}) · Temperature ${settings.temperature} · Output token limit ${settings.maxOutputTokens}`,
    };
  });
  if (new Set(models.map(({ provider, model }) => `${provider}/${model}`.toLowerCase())).size !== models.length) {
    throw new Error("Duplicate provider and model recording.");
  }
  models.sort((a, b) =>
    Buffer.compare(Buffer.from(`${a.model}/${a.provider}`), Buffer.from(`${b.model}/${b.provider}`)),
  );
  return render(set, models, raw);
}

async function main(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      preview: { type: "boolean" },
      recorded: { type: "boolean" },
      questions: { type: "string", default: "evals/cutoff/questions.json" },
      "raw-url": { type: "string" },
      out: { type: "string" },
    },
  });
  if (!values.out || Boolean(values.preview) === Boolean(values.recorded)) {
    throw new Error("Specify --out and either --preview or --recorded with recording files and --raw-url.");
  }
  const set = await readQuestions(values.questions);
  let result: ReturnType<typeof render>;
  if (values.preview) {
    if (positionals.length || values["raw-url"]) throw new Error("The preview only accepts the repository fixture.");
    const fixture = JSON.parse(await readFile("evals/cutoff/fixtures/synthetic.json", "utf8"));
    const rows = scorePreview(set, fixture);
    result = render(set, [{ rows, model: "Synthetic fixtures", provider: "none", details: previewLabel }], null);
  } else {
    if (!values["raw-url"] || !positionals.length) throw new Error("Specify a raw recordings release URL and files.");
    const runs = await Promise.all(
      positionals.map(async (path) => JSON.parse(await readFile(path, "utf8")) as RecordedRun),
    );
    result = renderRecordedReport(set, runs, values["raw-url"]);
  }
  await mkdir(values.out, { recursive: true });
  const prefix = values.preview ? "preview" : "cutoff";
  await Promise.all([
    writeFile(join(values.out, `${prefix}-report.md`), result.page),
    writeFile(join(values.out, `${prefix}-card.svg`), result.svg),
    writeFile(join(values.out, `${prefix}-audit.json`), `${JSON.stringify(result.audit, null, 2)}\n`),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
