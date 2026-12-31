//! `serverless-1.ts`, `serverless-2.ts`, `shell-1.ts`, `database-1.ts` and `database-2.ts`.

use super::super::html::{decode_entities, strip_html};
use super::super::{Context, FetchOptions, Importer, Output, fetch_json, iso_date};
use super::managed::month_end;
use super::{add_days, drafted, is_iso, list, put, text, utf16_len, year_after};
use crate::js::{self, re};
use crate::{Error, Result};
use indexmap::IndexMap;
use serde_json::{Value, json};
use std::cmp::Ordering;
use velella_ebb::validate::js::{locale_compare, url};

const LAMBDA_URL: &str = "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html";
const POLICY_URL: &str = "https://docs.aws.amazon.com/lambda/latest/dg/runtime-support-policy.html";

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

fn cell_text(html: &str) -> String {
    let squashed = js::squash_space(&decode_entities(&strip_html(html)));
    js::trim(&squashed).to_owned()
}

fn html_options() -> FetchOptions {
    FetchOptions {
        accept: Some("text/html".to_owned()),
        ..FetchOptions::default()
    }
}

fn parse_aws_date(value: &str) -> Option<String> {
    let found = js::first(
        re!(
            r"^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),\s+(\d{4})$"
        ),
        js::trim(value),
    )?;
    let name = js::group(&found, 1);
    let month = MONTHS
        .iter()
        .position(|month| *month == name || &month[..3] == name)?;
    let iso = format!(
        "{}-{:02}-{:0>2}",
        js::group(&found, 3),
        month + 1,
        js::group(&found, 2)
    );
    iso.parse::<chrono::NaiveDate>().ok().map(|_| iso)
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeRow {
    pub name: String,
    pub identifier: String,
    pub deprecation: Option<String>,
    pub deprecation_text: String,
    pub creation_block: Option<String>,
    pub creation_block_text: String,
    pub update_block: Option<String>,
    pub update_block_text: String,
}

/// The page body that follows the `h2` with this id, up to the next `h2`.
pub fn section_after_heading<'a>(html: &'a str, heading_id: &str) -> Option<&'a str> {
    let at = html.find(&format!("id=\"{heading_id}\""))?;
    let from = at + html[at..].find('>')?;
    let close = from + html[from..].find("</h2>")?;
    let body = &html[close + "</h2>".len()..];
    let next = js::first(re!(r"<h2\b", "i"), body).and_then(|found| found.get(0));
    Some(next.map_or(body, |next| &body[..next.start()]))
}

pub fn first_table(html: &str) -> Option<&str> {
    let open = js::first(re!(r"<table\b", "i"), html)?.get(0)?.start();
    let close = open + html[open..].find("</table>")?;
    Some(&html[open..close + "</table>".len()])
}

fn captured(pattern: &js_regex::Regex, text: &str) -> Vec<String> {
    js::matches(pattern, text)
        .iter()
        .map(|found| js::group(found, 1).to_owned())
        .collect()
}

use fancy_regex as js_regex;

fn rows_of(table: &str) -> Vec<String> {
    captured(re!(r"<tr\b[^>]*>([\s\S]*?)<\/tr>", "i"), table)
}

fn cells_of(row: &str) -> Vec<String> {
    captured(re!(r"<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>", "i"), row)
}

/// A Lambda runtimes table, locating each column by its header.
pub fn parse_runtime_table(table: &str) -> Vec<RuntimeRow> {
    let rows = rows_of(table);
    let Some((header, body)) = rows.split_first() else {
        return Vec::new();
    };
    let titles: Vec<String> = cells_of(header)
        .iter()
        .map(|cell| cell_text(cell).to_lowercase())
        .collect();
    let column = |title: &str| titles.iter().position(|t| t == title);
    let Some(id_at) = column("identifier") else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for row in body {
        let cells = cells_of(row);
        let cell = |at: Option<usize>| at.and_then(|i| cells.get(i)).map_or("", String::as_str);
        let identifier = js::first(re!(r"<code\b[^>]*>([^<]+)<\/code>", "i"), cell(Some(id_at)))
            .map(|found| js::trim(js::group(&found, 1)).to_owned())
            .unwrap_or_default();
        if !js::test(re!(r"^[a-z][a-z0-9.+_-]*$", "i"), &identifier) || identifier == "$LATEST" {
            continue;
        }
        let name = Some(cell_text(cell(column("name"))))
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| identifier.clone());
        let value = |title: &str| cell_text(cell(column(title)));
        let deprecation_text = value("deprecation date");
        let creation_block_text = value("block function create");
        let update_block_text = value("block function update");
        out.push(RuntimeRow {
            name,
            identifier,
            deprecation: parse_aws_date(&deprecation_text),
            creation_block: parse_aws_date(&creation_block_text),
            update_block: parse_aws_date(&update_block_text),
            deprecation_text,
            creation_block_text,
            update_block_text,
        });
    }
    out
}

/// The language family of an identifier: the first known prefix, else the whole identifier.
fn family(identifier: &str, prefixes: &[&'static str]) -> String {
    let id = identifier.to_lowercase();
    prefixes
        .iter()
        .find(|prefix| id.starts_with(*prefix))
        .map_or(id, |prefix| (*prefix).to_owned())
}

pub fn lambda_family(identifier: &str) -> String {
    family(
        identifier,
        &[
            "nodejs", "python", "ruby", "java", "dotnet", "go", "provided",
        ],
    )
}

pub fn cloud_functions_family(identifier: &str) -> String {
    family(
        identifier,
        &["nodejs", "python", "go", "java", "ruby", "php", "dotnet"],
    )
}

fn compare_identifiers(left: &str, right: &str) -> Ordering {
    let key = |value: &str| -> Vec<f64> {
        js::matches(re!(r"\d+"), value)
            .iter()
            .filter_map(|found| js::group(found, 0).parse().ok())
            .collect()
    };
    let (a, b) = (key(left), key(right));
    for index in 0..a.len().max(b.len()) {
        let x = a.get(index).copied().unwrap_or(0.0);
        let y = b.get(index).copied().unwrap_or(0.0);
        if x != y {
            return x.total_cmp(&y);
        }
    }
    locale_compare(left, right)
}

/// Up to two of the peers, newest first.
fn newest_two(mut peers: Vec<&str>) -> Option<String> {
    peers.sort_by(|left, right| {
        compare_identifiers(right, left).then_with(|| locale_compare(right, left))
    });
    peers.truncate(2);
    (!peers.is_empty()).then(|| peers.join(" or "))
}

/// Go 1.x has no managed successor, so AWS points at the OS-only `provided.al2023` runtime.
pub fn lambda_replacement(identifier: &str, supported: &[RuntimeRow]) -> Option<String> {
    let wanted = lambda_family(identifier);
    let peers = supported
        .iter()
        .filter(|row| lambda_family(&row.identifier) == wanted)
        .map(|row| row.identifier.as_str())
        .collect();
    newest_two(peers).or_else(|| {
        supported
            .iter()
            .find(|row| wanted == "go" && row.identifier == "provided.al2023")
            .map(|row| row.identifier.clone())
    })
}

fn lambda_rule(
    row: &RuntimeRow,
    deadline: &str,
    today: &str,
    replacement: Option<String>,
) -> Value {
    let scheduled = deadline > today;
    let (name, id) = (&row.name, &row.identifier);
    let title = if scheduled {
        format!("AWS Lambda {name} runtime reaches end of life on {deadline}")
    } else {
        format!("AWS Lambda {name} runtime is end-of-life")
    };
    let after = if scheduled {
        "After that date AWS"
    } else {
        "AWS"
    };
    let mut rule = json!({
        "id": format!("serverless.aws-lambda.{id}"),
        "ecosystem": "serverless",
        "purl": format!("pkg:generic/aws-lambda-runtime/{id}"),
        "vers": "vers:semver/*",
        "event": if scheduled { "scheduled-end-of-life" } else { "end-of-life" },
        "title": title,
        "summary": format!("The AWS Lambda runtimes table lists {id} under Deprecated runtimes with deprecation date {deadline}. {after} no longer applies security or other updates to that managed runtime."),
        "severity": if scheduled { "low" } else { "high" },
        "deadline": deadline,
        "sources": [{ "title": "AWS Lambda runtimes", "url": LAMBDA_URL }],
    });
    put(&mut rule, "replacement", replacement);
    rule
}

fn drafted_note(rules: &[Value], today: &str) -> String {
    let scheduled = rules
        .iter()
        .filter(|rule| rule["event"] == "scheduled-end-of-life")
        .count();
    format!(
        "Drafted {} rule{} on {today}: {} end-of-life, {scheduled} scheduled.",
        rules.len(),
        if rules.len() == 1 { "" } else { "s" },
        rules.len() - scheduled
    )
}

fn only_note(note: &str) -> Output {
    drafted(Vec::new(), vec![note.to_owned()])
}

pub struct LambdaRuntimes;

impl Importer for LambdaRuntimes {
    fn id(&self) -> &str {
        "serverless-1"
    }
    fn ecosystem(&self) -> &str {
        "serverless"
    }
    fn description(&self) -> &str {
        "AWS Lambda managed runtimes that the official runtimes table lists as deprecated"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let html = context.fetch_text(LAMBDA_URL, &html_options())?;
        let supported =
            section_after_heading(&html, "runtimes-supported").filter(|s| !s.is_empty());
        let inline = section_after_heading(&html, "runtimes-deprecated").filter(|s| !s.is_empty());
        let relocated = inline.is_none()
            && html.contains("href=\"./runtime-support-policy.html#runtimes-deprecated\"");
        let policy = relocated
            .then(|| context.fetch_text(POLICY_URL, &html_options()))
            .transpose()?;
        let deprecated =
            inline.or_else(|| section_after_heading(policy.as_deref()?, "runtimes-deprecated"));
        let (Some(supported), Some(deprecated)) = (supported, deprecated.filter(|s| !s.is_empty()))
        else {
            return Ok(only_note(
                "The AWS Lambda runtimes page is missing the supported or deprecated heading this importer expects.",
            ));
        };
        let (Some(supported), Some(deprecated)) = (first_table(supported), first_table(deprecated))
        else {
            return Ok(only_note(
                "The AWS Lambda runtimes page is missing a supported or deprecated table this importer can read.",
            ));
        };
        let supported = parse_runtime_table(supported);
        let deprecated = parse_runtime_table(deprecated);
        if deprecated.is_empty() {
            return Ok(only_note(
                "No deprecated runtime rows with identifiers were found.",
            ));
        }
        let today = iso_date(context.now());
        let horizon = year_after(context.now());
        let mut notes = Vec::new();
        let mut rules = Vec::new();
        for row in &deprecated {
            let id = &row.identifier;
            let Some(deadline) = &row.deprecation else {
                let cell = Some(row.deprecation_text.as_str())
                    .filter(|t| !t.is_empty())
                    .unwrap_or("(empty)");
                notes.push(format!(
                    "Skipped {id}: deprecation cell \"{cell}\" is not a calendar date."
                ));
                continue;
            };
            if *deadline > horizon {
                notes.push(format!(
                    "{id} is deprecated on {deadline}, which is more than twelve months after {today}, so no rule was drafted."
                ));
                continue;
            }
            let replacement = lambda_replacement(id, &supported);
            let mut rule = lambda_rule(row, deadline, &today, replacement);
            if relocated && let Some(sources) = rule["sources"].as_array_mut() {
                sources.push(
                    json!({ "title": "AWS Lambda runtime support policy", "url": POLICY_URL }),
                );
            }
            rules.push(rule);
        }
        notes.insert(0, drafted_note(&rules, &today));
        Ok(drafted(rules, notes))
    }
}

const GCLOUD_URL: &str = "https://cloud.google.com/functions/docs/runtime-support";

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudRuntimeRow {
    pub name: String,
    pub identifier: String,
    pub deprecation: Option<String>,
    pub decommission: Option<String>,
    pub deprecation_text: String,
    pub decommission_text: String,
    pub preview: bool,
    pub generations: Vec<String>,
}

fn is_runtime_table(table: &str) -> bool {
    let rows = rows_of(table);
    rows.len() >= 2
        && cells_of(&rows[0]).len() >= 7
        && rows[1..].iter().any(|row| {
            let cells = cells_of(row);
            cells.len() >= 7 && js::test(re!(r"^[a-z][a-z0-9]*$", "i"), &cell_text(&cells[2]))
        })
}

/// Columns: Runtime, Generation, Runtime ID, Stacks, Runtime base image, Deprecation, Decommission.
fn parse_cloud_table(table: &str) -> Vec<CloudRuntimeRow> {
    let mut out = Vec::new();
    for row in rows_of(table).iter().skip(1) {
        let all = cells_of(row);
        // The published page has dropped a row boundary before, leaving two runtimes in one row.
        let split: Vec<&[String]> = if all.len().is_multiple_of(7) {
            all.chunks(7).collect()
        } else {
            vec![&all[..]]
        };
        for cells in split {
            if cells.len() < 7 {
                continue;
            }
            let identifier = cell_text(&cells[2]);
            if !js::test(re!(r"^[a-z][a-z0-9]*$", "i"), &identifier) {
                continue;
            }
            let name = Some(cell_text(&cells[0]))
                .filter(|name| !name.is_empty())
                .unwrap_or_else(|| identifier.clone());
            let deprecation_text = cell_text(&cells[5]);
            let decommission_text = cell_text(&cells[6]);
            let day = |text: &str| is_iso(js::trim(text)).then(|| js::trim(text).to_owned());
            out.push(CloudRuntimeRow {
                preview: js::test(re!(r"\(preview\)", "i"), &name),
                generations: cell_text(&cells[1])
                    .split(',')
                    .map(|item| js::trim(item).to_owned())
                    .filter(|item| !item.is_empty())
                    .collect(),
                deprecation: day(&deprecation_text),
                decommission: day(&decommission_text).or_else(|| month_end(&decommission_text)),
                name,
                identifier,
                deprecation_text,
                decommission_text,
            });
        }
    }
    out
}

/// Every runtime schedule table of the support page.
pub fn parse_cloud_runtime_page(html: &str) -> Vec<CloudRuntimeRow> {
    js::matches(re!(r"<table\b[^>]*>([\s\S]*?)<\/table>", "i"), html)
        .iter()
        .map(|found| js::group(found, 0))
        .filter(|table| is_runtime_table(table))
        .flat_map(parse_cloud_table)
        .collect()
}

/// Up to two non-preview runtimes of the family that are not yet decommissioned.
pub fn cloud_replacement(identifier: &str, all: &[CloudRuntimeRow], today: &str) -> Option<String> {
    let wanted = cloud_functions_family(identifier);
    newest_two(
        all.iter()
            .filter(|row| cloud_functions_family(&row.identifier) == wanted && !row.preview)
            .filter(|row| row.decommission.as_deref().is_none_or(|d| d > today))
            .map(|row| row.identifier.as_str())
            .collect(),
    )
}

fn cloud_rule(
    row: &CloudRuntimeRow,
    deadline: &str,
    today: &str,
    replacement: Option<String>,
) -> Value {
    let scheduled = deadline > today;
    let month = month_end(&row.decommission_text).map(|day| day[..7].to_owned());
    let when = month
        .as_ref()
        .map_or_else(|| format!("on {deadline}"), |month| format!("in {month}"));
    let clause = row.deprecation.as_ref().map_or_else(
        || format!("as decommissioned {when}"),
        |day| format!("as deprecated on {day} and decommissioned {when}"),
    );
    let (name, id) = (&row.name, &row.identifier);
    let short = js::first(re!(r"\s*\(Preview\)\s*", "i"), name)
        .and_then(|found| found.get(0))
        .map_or_else(
            || name.clone(),
            |found| format!("{} {}", &name[..found.start()], &name[found.end()..]),
        );
    let short = js::trim(&short);
    let title = if scheduled {
        format!("Google Cloud Functions {short} runtime reaches end of life {when}")
    } else {
        format!("Google Cloud Functions {short} runtime is end-of-life")
    };
    let after = if scheduled {
        "After the decommission date Google"
    } else {
        "Google"
    };
    let mut rule = json!({
        "id": format!("serverless.google-cloud-functions.{id}"),
        "ecosystem": "serverless",
        "purl": format!("pkg:generic/google-cloud-functions-runtime/{id}"),
        "vers": "vers:semver/*",
        "event": if scheduled { "scheduled-end-of-life" } else { "end-of-life" },
        "title": title,
        "summary": format!("The Google Cloud Functions runtime support schedule lists {name} (runtime ID {id}) {clause}. {after} no longer provides maintenance for that runtime."),
        "severity": if scheduled { "low" } else { "high" },
        "deadline": deadline,
        "sources": [{ "title": "Cloud Run functions runtime support", "url": GCLOUD_URL }],
    });
    put(&mut rule, "replacement", replacement);
    put(&mut rule, "endOfLifeMonth", month);
    rule
}

pub struct CloudFunctionsRuntimes;

impl Importer for CloudFunctionsRuntimes {
    fn id(&self) -> &str {
        "serverless-2"
    }
    fn ecosystem(&self) -> &str {
        "serverless"
    }
    fn description(&self) -> &str {
        "Google Cloud Functions runtimes that the runtime support schedule lists as decommissioned or due for decommission"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        // Without `hl=en` Google may serve a translated page whose headers no longer match.
        let html = context.fetch_text(&format!("{GCLOUD_URL}?hl=en"), &html_options())?;
        let rows = parse_cloud_runtime_page(&html);
        if rows.is_empty() {
            return Ok(only_note(
                "No Cloud Run functions runtime schedule tables were found on the page.",
            ));
        }
        let today = iso_date(context.now());
        let horizon = year_after(context.now());
        let mut notes = Vec::new();
        let mut rules = Vec::new();
        for row in &rows {
            let id = &row.identifier;
            let Some(deadline) = &row.decommission else {
                notes.push(if row.decommission_text.is_empty() {
                    format!("Skipped {id}: no decommission date has been scheduled.")
                } else {
                    format!(
                        "Skipped {id}: decommission cell \"{}\" is not a calendar date.",
                        row.decommission_text
                    )
                });
                continue;
            };
            if *deadline > horizon {
                notes.push(format!(
                    "{id} is decommissioned on {deadline}, which is more than twelve months after {today}, so no rule was drafted."
                ));
                continue;
            }
            let replacement = cloud_replacement(id, &rows, &today);
            rules.push(cloud_rule(row, deadline, &today, replacement));
        }
        notes.insert(0, drafted_note(&rules, &today));
        Ok(drafted(rules, notes))
    }
}

pub const POWERSHELL_URL: &str =
    "https://learn.microsoft.com/powershell/scripting/install/powershell-support-lifecycle";
pub const POSTGRESQL_URL: &str = "https://www.postgresql.org/support/versioning/";
const MAXIMUM_PAGE_BYTES: usize = 512 * 1024;
/// A supported release closer to its end than this is not offered as the replacement.
const REPLACEMENT_HORIZON_DAYS: u64 = 365;

fn plain_cell(cell: &str) -> String {
    let squashed = js::squash_space(&strip_html(cell).replace("&nbsp;", " "));
    js::trim(&squashed).to_owned()
}

/// The `<td>` texts of every row, as `database-1` and `shell-1` read them.
fn table_rows(html: &str) -> Vec<Vec<String>> {
    captured(re!(r"<tr[^>]*>([\s\S]*?)<\/tr>"), html)
        .iter()
        .map(|row| {
            captured(re!(r"<td[^>]*>([\s\S]*?)<\/td>"), row)
                .iter()
                .map(|cell| plain_cell(cell))
                .collect()
        })
        .collect()
}

fn fetch_page(context: &dyn Context, url: &str) -> Result<String> {
    let page = context.fetch_text(url, &FetchOptions::default())?;
    if utf16_len(&page) > MAXIMUM_PAGE_BYTES {
        return Err(Error(format!(
            "GET {url} returned more than {MAXIMUM_PAGE_BYTES} bytes."
        )));
    }
    Ok(page)
}

/// "08-May-2024" to "2024-05-08".
pub fn powershell_date(value: &str) -> Option<String> {
    let found = js::first(re!(r"^(\d{1,2})-([A-Z][a-z]{2})-(\d{4})$"), value)?;
    let month = MONTHS
        .iter()
        .position(|month| &month[..3] == js::group(&found, 2))?;
    Some(format!(
        "{}-{:02}-{:0>2}",
        js::group(&found, 3),
        month + 1,
        js::group(&found, 1)
    ))
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportRow {
    pub major: u64,
    pub minor: u64,
    pub lts: bool,
    pub end_of_support: String,
}

/// The rows of the end-of-support tables.
pub fn parse_support_tables(html: &str) -> Vec<SupportRow> {
    table_rows(html)
        .iter()
        .filter(|cells| cells.len() == 4)
        .filter_map(|cells| {
            let version = js::first(re!(r"^PowerShell (\d+)\.(\d+)(?: \((LTS)\))?$"), &cells[0])?;
            Some(SupportRow {
                major: js::group(&version, 1).parse().ok()?,
                minor: js::group(&version, 2).parse().ok()?,
                lts: js::group(&version, 3) == "LTS",
                end_of_support: powershell_date(&cells[2])?,
            })
        })
        .collect()
}

pub struct PowershellLifecycle;

impl Importer for PowershellLifecycle {
    fn id(&self) -> &str {
        "shell-1"
    }
    fn ecosystem(&self) -> &str {
        "shell"
    }
    fn description(&self) -> &str {
        "PowerShell releases past their end-of-support date on the PowerShell support lifecycle page"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let releases = parse_support_tables(&fetch_page(context, POWERSHELL_URL)?);
        if releases.is_empty() {
            return Err(Error(format!("No release rows found in {POWERSHELL_URL}.")));
        }
        let today = iso_date(context.now());
        let horizon = add_days(&today, REPLACEMENT_HORIZON_DAYS);
        let label = |release: &SupportRow| {
            let lts = if release.lts { " (LTS)" } else { "" };
            format!("{}.{}{lts}", release.major, release.minor)
        };
        let replacement = releases
            .iter()
            .filter(|release| release.end_of_support > horizon)
            .min_by_key(|release| (release.major, release.minor))
            .map(|newest| format!("PowerShell {} or later", label(newest)));

        let mut rules = Vec::new();
        let mut notes = Vec::new();
        let rule = |id: &str, label: &str, vers: String, deadline: &str, summary: String| {
            let mut rule = json!({
                "id": format!("shell.powershell.end-of-life-{id}"),
                "ecosystem": "shell",
                "purl": "pkg:generic/powershell",
                "vers": vers,
                "event": "end-of-life",
                "title": format!("{label} is no longer supported"),
                "summary": summary,
                "severity": "high",
                "deadline": deadline,
                "sources": [{ "title": "PowerShell support lifecycle", "url": POWERSHELL_URL }],
            });
            put(&mut rule, "replacement", replacement.clone());
            rule
        };
        let mut current: Vec<&SupportRow> = releases.iter().filter(|r| r.major >= 7).collect();
        current.sort_by_key(|release| release.minor);
        for release in current {
            let (major, minor, end) = (release.major, release.minor, &release.end_of_support);
            if *end > today {
                notes.push(format!(
                    "Skipped PowerShell {major}.{minor}: supported until {end}."
                ));
                continue;
            }
            rules.push(rule(
                &format!("{major}.{minor}"),
                &format!("PowerShell {}", label(release)),
                format!("vers:semver/>={major}.{minor}.0|<{major}.{}.0", minor + 1),
                end,
                format!("Microsoft's PowerShell support lifecycle lists {major}.{minor} as retired: support ended on {end}, so it receives no further updates, including security updates."),
            ));
        }
        let sixes: Vec<&SupportRow> = releases.iter().filter(|r| r.major == 6).collect();
        if sixes.iter().all(|release| release.end_of_support <= today)
            && let Some(last) = sixes.iter().map(|release| &release.end_of_support).max()
        {
            let mut six = rule(
                "6",
                "PowerShell 6.x",
                "vers:semver/>=6.0.0|<7.0.0".to_owned(),
                last,
                format!(
                    "Microsoft's PowerShell support lifecycle lists every PowerShell 6 release as retired; the last reached end of support on {last}."
                ),
            );
            let lines: IndexMap<String, &String> = sixes
                .iter()
                .map(|r| (format!("{}.{}", r.major, r.minor), &r.end_of_support))
                .collect();
            six["releaseLineDeadlines"] = json!(lines);
            rules.push(six);
        }
        notes.push(
            "Windows PowerShell follows the Windows support lifecycle and is not drafted."
                .to_owned(),
        );
        Ok(drafted(rules, notes))
    }
}

/// Majors older than this use the 9.x two-part numbering, which the registry does not cover.
const FIRST_DRAFTED_MAJOR: u64 = 10;

/// "November 14, 2030" to "2030-11-14".
pub fn postgresql_date(value: &str) -> Option<String> {
    let found = js::first(re!(r"^([A-Z][a-z]+) (\d{1,2}), (\d{4})$"), value)?;
    let month = MONTHS
        .iter()
        .position(|month| *month == js::group(&found, 1))?;
    Some(format!(
        "{}-{:02}-{:0>2}",
        js::group(&found, 3),
        month + 1,
        js::group(&found, 2)
    ))
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionRow {
    pub major: u64,
    pub supported: bool,
    pub final_release: String,
}

/// Version, current minor, supported, first release, final release.
pub fn parse_versioning_table(html: &str) -> Vec<VersionRow> {
    table_rows(html)
        .iter()
        .filter(|cells| {
            cells.len() == 5
                && js::test(re!(r"^\d+$"), &cells[0])
                && js::test(re!(r"^(Yes|No)$"), &cells[2])
        })
        .filter_map(|cells| {
            Some(VersionRow {
                major: cells[0].parse().ok()?,
                supported: cells[2] == "Yes",
                final_release: postgresql_date(&cells[4])?,
            })
        })
        .collect()
}

pub struct PostgresqlVersioning;

impl Importer for PostgresqlVersioning {
    fn id(&self) -> &str {
        "database-1"
    }
    fn ecosystem(&self) -> &str {
        "database"
    }
    fn description(&self) -> &str {
        "PostgreSQL major versions marked unsupported on the PostgreSQL versioning policy page"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let mut releases = parse_versioning_table(&fetch_page(context, POSTGRESQL_URL)?);
        if releases.is_empty() {
            return Err(Error(format!("No version rows found in {POSTGRESQL_URL}.")));
        }
        let today = iso_date(context.now());
        let horizon = add_days(&today, REPLACEMENT_HORIZON_DAYS);
        let scheduled_horizon = year_after(context.now());
        releases.sort_by_key(|release| release.major);
        let replacement = releases
            .iter()
            .find(|release| release.supported && release.final_release > horizon)
            .map(|oldest| format!("PostgreSQL {} or later", oldest.major));

        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for release in releases.iter().filter(|r| r.major >= FIRST_DRAFTED_MAJOR) {
            let (major, end) = (release.major, &release.final_release);
            let scheduled = release.supported;
            if scheduled && !(*end > today && *end <= scheduled_horizon) {
                notes.push(format!(
                    "Skipped PostgreSQL {major}: still supported until {end}."
                ));
                continue;
            }
            if !scheduled && *end > today {
                notes.push(format!(
                    "Skipped PostgreSQL {major}: marked unsupported but its final release ({end}) is in the future."
                ));
                continue;
            }
            let title = if scheduled {
                format!("PostgreSQL {major} reaches the end of its support on {end}")
            } else {
                format!("PostgreSQL {major} is no longer a supported major version")
            };
            let summary = if scheduled {
                format!(
                    "The PostgreSQL Global Development Group lists {major} as supported until its final release on {end}, after which it receives no further bug or security fixes."
                )
            } else {
                format!(
                    "The PostgreSQL Global Development Group lists {major} as unsupported: its final release was on {end}, so it receives no further bug or security fixes."
                )
            };
            let mut rule = json!({
                "id": format!("database.postgresql.end-of-life-{major}"),
                "ecosystem": "database",
                "purl": "pkg:generic/postgresql",
                "vers": format!("vers:semver/>={major}.0.0|<{}.0.0", major + 1),
                "event": if scheduled { "scheduled-end-of-life" } else { "end-of-life" },
                "title": title,
                "summary": summary,
                "severity": if scheduled { "low" } else { "high" },
                "deadline": end,
                "sources": [{ "title": "PostgreSQL versioning policy", "url": POSTGRESQL_URL }],
            });
            put(&mut rule, "replacement", replacement.clone());
            rules.push(rule);
        }
        notes.push(format!(
            "Majors below {FIRST_DRAFTED_MAJOR} use the older two-part numbering and are not drafted."
        ));
        Ok(drafted(rules, notes))
    }
}

pub const ENDOFLIFE_API: &str = "https://endoflife.date/api/v1/products";
/// Name, label and first drafted major of each product.
const PRODUCTS: [(&str, &str, u64); 2] = [("mongodb", "MongoDB Server", 4), ("redis", "Redis", 5)];

/// The vendor's own page. endoflife.date itself and web archive snapshots are not the vendor.
fn vendor_link(value: &Value) -> Option<String> {
    let parsed = url(value.as_str()?)?;
    let host = parsed
        .host
        .split(':')
        .next()
        .unwrap_or_default()
        .to_lowercase();
    let not_vendor = host == "endoflife.date"
        || host.ends_with(".endoflife.date")
        || host == "web.archive.org"
        || host == "archive.org";
    (parsed.protocol == "https:" && !not_vendor).then(|| parsed.href())
}

pub struct DatabaseVendors;

impl Importer for DatabaseVendors {
    fn id(&self) -> &str {
        "database-2"
    }
    fn ecosystem(&self) -> &str {
        "database"
    }
    fn description(&self) -> &str {
        "Redis and MongoDB release lines that have reached end of life, indexed by endoflife.date and evidenced by the vendor's own policy"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let today = iso_date(context.now());
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for (name, label, first_major) in PRODUCTS {
            let page = fetch_json(
                context,
                &format!("{ENDOFLIFE_API}/{name}/"),
                &FetchOptions::default(),
            )?;
            let payload = &page["result"];
            if !payload["releases"].is_array() {
                notes.push(format!("Skipped {name}: the response has no releases."));
                continue;
            }
            let Some(vendor) = vendor_link(&payload["links"]["releasePolicy"]) else {
                notes.push(format!(
                    "Skipped {name}: no release-policy link to the vendor's own page, and endoflife.date alone is not evidence."
                ));
                continue;
            };
            let mut lines: Vec<(u64, u64, &str, &Value)> = list(payload, "releases")
                .iter()
                .filter_map(|release| {
                    let found = js::first(re!(r"^(\d+)\.(\d+)$"), text(release, "name"))?;
                    let major = js::group(&found, 1).parse().ok()?;
                    let minor = js::group(&found, 2).parse().ok()?;
                    (major >= first_major)
                        .then(|| (major, minor, text(release, "name"), &release["eolFrom"]))
                })
                .collect();
            lines.sort_by_key(|line| (line.0, line.1));
            for (major, minor, line, end) in lines {
                let Some(end) = end.as_str().filter(|end| is_iso(end)) else {
                    notes.push(format!("Skipped {name} {line}: no end date."));
                    continue;
                };
                if *end > *today {
                    notes.push(format!(
                        "Skipped {name} {line}: its end of life ({end}) is in the future."
                    ));
                    continue;
                }
                let mut sources = vec![
                    json!({ "title": format!("{label} support policy (vendor)"), "url": vendor }),
                ];
                if let Some(index) = payload["links"]["html"].as_str().filter(|h| !h.is_empty()) {
                    sources.push(json!({
                        "title": "endoflife.date (index; the vendor page above is the evidence)",
                        "url": index,
                    }));
                }
                rules.push(json!({
                    "id": format!("database.{name}.end-of-life-{line}"),
                    "ecosystem": "database",
                    "purl": format!("pkg:generic/{name}"),
                    "vers": format!("vers:semver/>={major}.{minor}.0|<{major}.{}.0", minor + 1),
                    "event": "end-of-life",
                    "title": format!("{label} {line} is end-of-life"),
                    "summary": format!("{label} {line} reached end of life on {end} and no longer receives fixes from the vendor."),
                    "severity": "high",
                    "deadline": end,
                    "sources": sources,
                }));
            }
        }
        notes.push(format!(
            "Drafted {} rule(s) for {} product(s); only the vendor policy link counts as evidence.",
            rules.len(),
            PRODUCTS.len()
        ));
        Ok(drafted(rules, notes))
    }
}
