import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  type CutoffMethod,
  methodSha256,
  readMethod,
  sha256,
  verifyRecordedMethod,
} from "../../evals/cutoff/method.js";
import { neutralPrompt } from "../../evals/cutoff/context.js";
import { labels, type QuestionSet, readQuestions } from "../../evals/cutoff/questions.js";
import {
  arms,
  auditSample,
  questionSetSha256,
  type RecordedRun,
  type ScoredAnswer,
  scorePreview,
  scoreRecorded,
} from "../../evals/cutoff/recorded.js";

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

function card(label: string, date: string, baseline: string, withEbb: string, change?: string) {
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
    ${change ? `<text x="72" y="510" fill="#555D54" font-size="24">${change}</text>\n    ` : ""}<text x="72" y="562" fill="#555D54" font-size="29">Lifecycle reference date ${date} UTC · velella.sh/ebb</text>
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
    : `---\ntitle: Cutoff evaluation report\ndescription: ${label} · Baseline ${baseline!.endOfLife} · With Ebb ${withEbb!.endOfLife}\nlayout: doc\npermalink: /cutoff-report/\n---\n\n[Download the comparison card](https://velella.sh/ebb/assets/cutoff-card.svg). [Raw recordings and reproduction files](${raw}).`;
  const reproduction = raw
    ? [
        `gh release download ${raw.split("/").at(-1)} --repo velella-sh/ebb --dir recordings \\`,
        "  --pattern cutoff-questions.json --pattern 'cutoff-raw-*.json'",
        "node dist/tools/bench/cutoff-report.js --recorded recordings/cutoff-raw-*.json \\",
        `  --questions recordings/cutoff-questions.json --raw-url ${raw} --out cutoff-output`,
      ].join("\n")
    : "node dist/tools/bench/cutoff-report.js --preview --out cutoff-output";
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
  const first = runs[0]!;
  if (runs.some((run) => run.methodId !== first.methodId || run.methodSha256 !== first.methodSha256)) {
    throw new Error("Cannot combine recordings from different cutoff methods.");
  }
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

interface MonthlyRecording {
  run: RecordedRun;
  asset: string;
  sha256: string;
}

type Rates = ReturnType<typeof summarizeMonthly>;
type SetName = "monthly" | "control";
export interface CutoffMonth {
  month: string;
  date: string;
  method: { id: string; sha256: string };
  data: Record<SetName, { version: string; sha256: string; questions: number }>;
  models: Array<{
    model: string;
    provider: string;
    sets: Record<SetName, { rates: Rates; url: string; sha256: string }>;
  }>;
}

function summarizeMonthly(rows: ScoredAnswer[]) {
  return summarize(rows).map(({ arm, n, counts, abstained }) => ({
    arm,
    n,
    rates: Object.fromEntries(
      outcomes.map((outcome, i) => {
        const count = counts[i]!;
        return [outcome, { count, rate: count / n, interval: wilson(count, n) }];
      }),
    ),
    abstained,
  }));
}

export function measureCutoffMonth(
  method: CutoffMethod,
  sets: Record<SetName, { questions: QuestionSet; recordings: MonthlyRecording[] }>,
  release: string,
): CutoffMonth {
  if (!/^https:\/\/github\.com\/velella-sh\/ebb\/releases\/tag\/cutoff-\d{4}-\d{2}-\d{2}$/u.test(release)) {
    throw new Error("Supply the Ebb cutoff release URL.");
  }
  const names = ["monthly", "control"] as const;
  const date = sets.monthly.questions.asOf;
  if (!date.endsWith("-01")) throw new Error("A cutoff month must refer to the first UTC day.");
  const bySet = names.map((name) => {
    const { questions, recordings } = sets[name];
    const models = new Map<string, { run: RecordedRun; result: CutoffMonth["models"][number]["sets"][SetName] }>();
    for (const { run, asset, sha256 } of recordings) {
      verifyRecordedMethod(method, run);
      if (!/^cutoff-raw-[a-z0-9.-]+\.json$/u.test(asset) || !/^[a-f0-9]{64}$/u.test(sha256)) {
        throw new Error("Invalid cutoff recording asset name or SHA-256.");
      }
      const key = `${run.provider}/${run.model}`;
      if (models.has(key)) throw new Error(`Duplicate ${name} recording for ${key}.`);
      models.set(key, {
        run,
        result: {
          rates: summarizeMonthly(scoreRecorded(questions, run)),
          url: `${release.replace("/tag/", "/download/")}/${asset}`,
          sha256,
        },
      });
    }
    return models;
  });
  const monthly = bySet[0]!;
  const control = bySet[1]!;
  if (monthly.size === 0 || monthly.size !== control.size || [...monthly.keys()].some((key) => !control.has(key))) {
    throw new Error("The monthly and control sets must have recordings for the same models.");
  }
  return {
    month: date.slice(0, 7),
    date,
    method: { id: method.id, sha256: methodSha256(method) },
    data: {
      monthly: {
        version: sets.monthly.questions.dataVersion,
        sha256: sets.monthly.questions.sha256,
        questions: sets.monthly.questions.questions.length,
      },
      control: {
        version: sets.control.questions.dataVersion,
        sha256: sets.control.questions.sha256,
        questions: sets.control.questions.questions.length,
      },
    },
    models: [...monthly.keys()].sort().map((key) => {
      const { run, result } = monthly.get(key)!;
      return { model: run.model, provider: run.provider, sets: { monthly: result, control: control.get(key)!.result } };
    }),
  };
}

function endOfLifeRate(arm: Rates[number]): number {
  return arm.rates["end-of-life"]!.rate;
}

export function renderCutoffHistory(history: CutoffMonth[]) {
  const sorted = [...history].sort((a, b) => a.month.localeCompare(b.month, "en"));
  const seen = new Set<string>();
  const methodDigests = new Map<string, string>();
  for (const { month, method } of sorted) {
    if (!/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(month) || seen.has(month))
      throw new Error(`Invalid or duplicate cutoff month ${month}.`);
    const digest = methodDigests.get(method.id);
    if (digest && digest !== method.sha256) throw new Error(`Cutoff method ${method.id} changed without a new ID.`);
    seen.add(month);
    methodDigests.set(method.id, method.sha256);
  }
  const latest = sorted.at(-1);
  if (!latest) return undefined;
  const first = latest.models[0]!;
  const [baseline, withEbb] = first.sets.monthly.rates.map(endOfLifeRate);
  const previous = sorted.at(-2);
  const previousModel =
    previous?.method.id === latest.method.id
      ? previous.models.find(({ model, provider }) => model === first.model && provider === first.provider)
      : undefined;
  const earlier = previousModel?.sets.monthly.rates[1];
  const delta = earlier === undefined ? undefined : (withEbb! - endOfLifeRate(earlier)) * 100;
  const change =
    delta === undefined
      ? undefined
      : `With Ebb change from ${previous!.month}: ${delta >= 0 ? "+" : ""}${delta.toFixed(2)} pp`;
  const trend = [...methodDigests.keys()]
    .map((method) => {
      const byModel = new Map<string, string[]>();
      for (const { month, models } of sorted.filter((record) => record.method.id === method)) {
        for (const { model, provider, sets } of models) {
          const key = `${provider}/${model}`;
          const rows = byModel.get(key) ?? [];
          const rates = [sets.monthly, sets.control].flatMap(({ rates }) =>
            rates.map((arm) => percent(endOfLifeRate(arm))),
          );
          rows.push(`| [${month}](https://velella.sh/ebb/cutoff-report/${month}/) | ${rates.join(" | ")} |`);
          byModel.set(key, rows);
        }
      }
      const tables = [...byModel.keys()]
        .sort()
        .map(
          (model) =>
            `#### ${model}\n\n| Month | Monthly baseline | Monthly with Ebb | Control baseline | Control with Ebb |\n| --- | ---: | ---: | ---: | ---: |\n${byModel.get(model)!.join("\n")}`,
        );
      return `### ${method}\n\n${tables.join("\n\n")}`;
    })
    .join("\n\n");
  const monthSections = latest.models.map(({ model, provider, sets }) => {
    const sections = (["monthly", "control"] as const).map((name) => {
      const result = sets[name];
      const rows = result.rates.map(({ arm, n, rates, abstained }) => {
        const cells = outcomes.map((outcome) => {
          const { count, rate, interval } = rates[outcome]!;
          return `${count}/${n} · ${percent(rate)} [${interval.map(percent).join(", ")}]`;
        });
        return `| ${armName[arm]} | ${cells.join(" | ")} | ${abstained} |`;
      });
      return `### ${name === "monthly" ? "Monthly" : "Control"} set\n\nSigned data ${latest.data[name].version}. [Raw recording](${result.url}) · SHA-256 \`${result.sha256}\`.\n\n| Arm | ${headings.join(" | ")} | Explicit passes |\n| --- | ---: | ---: | ---: | ---: | ---: |\n${rows.join("\n")}`;
    });
    return `## ${provider}/${model}\n\n${sections.join("\n\n")}`;
  });
  const trendSection = `## Latest monthly report\n\n[${latest.month}](https://velella.sh/ebb/cutoff-report/${latest.month}/) · ${first.model} · Baseline **${percent(baseline!)}** · With Ebb **${percent(withEbb!)}**\n\n## Monthly trend\n\n${trend}\n`;
  const monthPage =
    `---\ntitle: Cutoff report for ${latest.month}\ndescription: Paired model recommendations against signed Ebb lifecycle data.\nlayout: doc\npermalink: /cutoff-report/${latest.month}/\n---\n\n` +
    `[Comparison card](https://velella.sh/ebb/assets/cutoff/${latest.month}.svg)\n\nReference day ${latest.date} UTC · Method ${latest.method.id}.\n\n${monthSections.join("\n\n")}\n`;
  return {
    trendSection,
    monthPage,
    svg: card(first.model, latest.date, percent(baseline!), percent(withEbb!), change),
  };
}

async function monthlyOutput(inputFile: string, rawUrl: string, out: string) {
  const format = JSON.parse(await readFile(inputFile, "utf8")) as Record<
    SetName,
    { questions: string; recordings: string[] }
  >;
  const readSet = async (name: SetName) => {
    const { questions, recordings } = format[name];
    return {
      questions: await readQuestions(questions),
      recordings: await Promise.all(
        recordings.map(async (path) => {
          const bytes = await readFile(path);
          return { run: JSON.parse(bytes.toString()) as RecordedRun, asset: basename(path), sha256: sha256(bytes) };
        }),
      ),
    };
  };
  const method = await readMethod();
  if (sha256(await readFile(format.control.questions)) !== method.controlSha256) {
    throw new Error("The control question file must match the frozen release.");
  }
  const [monthly, control, historyFile] = await Promise.all([
    readSet("monthly"),
    readSet("control"),
    readFile("evals/cutoff/history.json", "utf8"),
  ]);
  const month = measureCutoffMonth(method, { monthly, control }, rawUrl);
  const history = (JSON.parse(historyFile) as CutoffMonth[]).filter((record) => record.month !== month.month);
  if (history.some((record) => record.month > month.month)) throw new Error("Build cutoff reports in month order.");
  history.push(month);
  history.sort((a, b) => a.month.localeCompare(b.month, "en"));
  const rendered = renderCutoffHistory(history)!;
  await mkdir(out, { recursive: true });
  const published = await readFile("docs/cutoff-report.md", "utf8");
  const start = "<!-- monthly-cutoff:start -->";
  const end = "<!-- monthly-cutoff:end -->";
  const archived = published.replace(/<!-- monthly-cutoff:start -->[\s\S]*?<!-- monthly-cutoff:end -->\n\n/u, "");
  const frontmatterEnd = archived.indexOf("\n---\n", 4) + 5;
  if (!archived.startsWith("---\n") || frontmatterEnd < 5) throw new Error("Missing cutoff report front matter.");
  const header = archived.slice(0, frontmatterEnd);
  const pilot = archived.slice(frontmatterEnd).trimStart();
  await Promise.all([
    writeFile(join(out, "history.json"), `${JSON.stringify(history, null, 2)}\n`),
    writeFile(join(out, "cutoff-report.md"), `${header}\n${start}\n\n${rendered.trendSection}\n${end}\n\n${pilot}`),
    writeFile(join(out, `${month.month}.md`), rendered.monthPage),
    writeFile(join(out, `${month.month}.svg`), rendered.svg),
  ]);
}

async function main(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      preview: { type: "boolean" },
      recorded: { type: "boolean" },
      "monthly-input": { type: "string" },
      questions: { type: "string", default: "evals/cutoff/questions.json" },
      "raw-url": { type: "string" },
      out: { type: "string" },
    },
  });
  if (values["monthly-input"]) {
    if (!values.out || !values["raw-url"] || values.preview || values.recorded || positionals.length) {
      throw new Error("Supply --monthly-input, --raw-url and --out for a monthly report.");
    }
    await monthlyOutput(values["monthly-input"], values["raw-url"], values.out);
    return;
  }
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
