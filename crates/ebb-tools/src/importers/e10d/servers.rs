//! Ported from `server-software.ts`, `jvm-vendors.ts` and `jvm-images.ts`.

use super::containers::{contains, observed_tags};
use super::managed::month_end;
use super::{drafted, is_iso, iso, list, put, text};
use crate::importers::vendor_lines::vendor_line_rule;
use crate::importers::{Context, FetchOptions, Importer, Output, iso_date};
use crate::js::{self, re};
use crate::sources::source_date::{EvidenceDate, evidence_dates};
use crate::vendor_drift::content::page_text;
use crate::vendor_drift::extract::{Located, locate, table_labels};
use crate::vendor_drift::locator::{Locator, Selector, Target};
use crate::{Error, Result};
use chrono::NaiveDate;
use indexmap::{IndexMap, IndexSet};
use serde_json::{Value, json};
use velella_ebb::vers::normalize_vers;

fn source(title: &str, url: &str) -> Value {
    json!({ "title": title, "url": url })
}

fn single_date(value: &str) -> Option<EvidenceDate> {
    evidence_dates(value).into_iter().next()
}

fn group(pattern: &fancy_regex::Regex, value: &str, index: usize) -> Option<String> {
    js::first(pattern, value).map(|found| js::group(&found, index).to_owned())
}

fn fetch_all(context: &dyn Context, urls: &[String]) -> Result<IndexMap<String, String>> {
    let mut bodies = IndexMap::new();
    for url in urls {
        bodies.insert(
            url.clone(),
            context.fetch_text(url, &FetchOptions::default())?,
        );
    }
    Ok(bodies)
}

// Server software

type Line = (String, String);

#[derive(Clone, Copy)]
enum Read {
    OneLine(&'static str, fn() -> &'static fancy_regex::Regex),
    Rabbitmq,
    Vault,
    Istio,
    Envoy,
    Elasticsearch,
    Opensearch,
    Cassandra,
    Valkey,
    Oracle,
    SqlServer(u32, usize),
}

struct Policy {
    ecosystem: &'static str,
    product: &'static str,
    name: String,
    purl: Option<&'static str>,
    title: String,
    url: String,
    event: &'static str,
    phase: &'static str,
    read: Read,
}

fn rows(body: &str) -> Vec<Vec<String>> {
    js::matches(re!(r"<tr\b[^>]*>([^]*?)</tr\s*>", "i"), body)
        .iter()
        .map(|row| {
            js::matches(
                re!(r"<t[dh]\b[^>]*>([^]*?)</t[dh]\s*>", "i"),
                js::group(row, 1),
            )
            .iter()
            .map(|cell| page_text(js::group(cell, 1)))
            .collect()
        })
        .collect()
}

fn html_rows(body: &str, header: &str) -> Vec<Vec<String>> {
    js::matches(re!(r"<table\b[^>]*>([^]*?)</table\s*>", "i"), body)
        .iter()
        .map(|found| rows(js::group(found, 1)))
        .find(|table| {
            table
                .iter()
                .any(|cells| cells.iter().any(|cell| cell == header))
        })
        .unwrap_or_default()
}

fn at(cells: &[String], index: usize) -> &str {
    cells.get(index).map_or("", String::as_str)
}

fn line(line: &str, date: &str) -> Line {
    (line.to_owned(), date.to_owned())
}

fn read_lines(read: Read, body: &str) -> Vec<Line> {
    // The rows of a table whose first cell matches `pattern` and whose date cell is filled.
    let table = |header: &str, date: usize, keep: &dyn Fn(&[String]) -> bool| -> Vec<Line> {
        html_rows(body, header)
            .iter()
            .filter(|cells| keep(cells) && !at(cells, date).is_empty())
            .map(|cells| line(at(cells, 0), at(cells, date)))
            .collect()
    };
    match read {
        Read::OneLine(release, wording) => group(wording(), &page_text(body), 1)
            .filter(|date| !date.is_empty())
            .map(|date| line(release, &date))
            .into_iter()
            .collect(),
        Read::Rabbitmq => {
            let pattern = re!(
                r#"class="release-version\b[^"]*">(\d+\.\d+)\.\d+</div>(?:(?!class="release-version\b)[^])*?class="release-eos release-eos-community\b[^"]*">([^<]+)<"#
            );
            let mut dates: IndexMap<String, IndexSet<String>> = IndexMap::new();
            for row in js::matches(pattern, body) {
                dates
                    .entry(js::group(&row, 1).to_owned())
                    .or_default()
                    .insert(js::trim(js::group(&row, 2)).to_owned());
            }
            dates
                .iter()
                .filter(|(_, values)| values.len() == 1)
                .map(|(release, values)| line(release, &values[0]))
                .collect()
        }
        Read::Vault => {
            let visible = page_text(body);
            let mut lines = Vec::new();
            if let Some(found) = js::first(
                re!(
                    r"(\d+\.\d+)\.x \(LTS\) and (\d+\.\d+)\.x maintenance end ([A-Za-z]+ \d+, \d{4})"
                ),
                &visible,
            ) {
                let date = js::group(&found, 3);
                lines.push(line(js::group(&found, 1), date));
                lines.push(line(js::group(&found, 2), date));
            }
            if let Some(date) = group(re!(r"1\.16\.x APR 2024 MAR 2025 (APR 2026)\b"), &visible, 1)
            {
                lines.push(line("1.16", &date));
            }
            lines
        }
        Read::Istio => table("End of Life", 3, &|cells| {
            js::test(re!(r"^1\.\d+$"), at(cells, 0)) && cells.get(1).is_some_and(|c| c == "No")
        }),
        Read::Envoy => {
            if !body.contains("| End of Life |") {
                return Vec::new();
            }
            let pattern = re!(
                r"(?m)^\|\s*(1\.\d+)\.0\s*\|\s*\d{4}/\d\d/\d\d\s*\|\s*\d{4}/\d\d/\d\d\s*\|[^|]+\|\s*(\d{4}/\d\d/\d\d)\s*\|$"
            );
            js::matches(pattern, body)
                .iter()
                .map(|row| line(js::group(row, 1), &js::group(row, 2).replace('/', "-")))
                .collect()
        }
        Read::Elasticsearch => {
            let table = rows(body);
            let Some(index) = table
                .iter()
                .position(|cells| cells.iter().any(|cell| cell == "End of Support Term"))
            else {
                return Vec::new();
            };
            let empty = Vec::new();
            let core = table.get(index + 1).unwrap_or(&empty);
            let prior = table.get(index + 2).unwrap_or(&empty);
            if at(core, 0) == "Core Stack"
                && at(core, 1).starts_with("Elasticsearch ")
                && at(core, 2) == "8.x"
                && !at(core, 4).is_empty()
                && at(prior, 0) == "7.17.x"
                && !at(prior, 2).is_empty()
            {
                vec![line("8", at(core, 4)), line("7.17", at(prior, 2))]
            } else {
                Vec::new()
            }
        }
        Read::Opensearch => table("Maintenance Window End", 5, &|cells| {
            js::test(re!(r"^\d+$"), at(cells, 0)) && at(cells, 2) == "End-of-life"
        }),
        Read::Cassandra => {
            let visible = page_text(body);
            if !visible.contains(
                "we officially announce the end-of-life (EOL) for the 3.x series, including versions 3.0 and 3.11.",
            ) {
                return Vec::new();
            }
            group(
                re!(r"([A-Za-z]+ \d+, \d{4}) \| The Apache Cassandra Community"),
                &visible,
                1,
            )
            .map_or_else(Vec::new, |date| {
                vec![line("3.0", &date), line("3.11", &date)]
            })
        }
        Read::Valkey => table("Security support end", 3, &|cells| {
            js::test(re!(r"^\d+\.\d+$"), at(cells, 0))
        }),
        Read::Oracle => {
            let Some(section) = body
                .split("Oracle Database Releases")
                .nth(1)
                .and_then(|after| after.split("For more detailed information").next())
            else {
                return Vec::new();
            };
            let pattern = re!(
                r"(?m)^(18|21)c(?: \(Innovation Release\))?\s+[A-Za-z]+ \d{4}\s+([A-Za-z]+ \d{4})\s+Not Available\s+Indefinite$"
            );
            js::matches(pattern, section)
                .iter()
                .map(|row| line(js::group(row, 1), js::group(row, 2)))
                .collect()
        }
        Read::SqlServer(year, index) => {
            let release = format!("{}.0", 12 + index);
            let table = rows(body);
            let Some(header) = table
                .iter()
                .position(|cells| at(cells, 3) == "Extended End Date")
            else {
                return Vec::new();
            };
            // Microsoft serializes the local end of day as the following morning in its local-time element.
            let Some(row) = table
                .get(header + 1)
                .filter(|row| at(row, 0) == format!("SQL Server {year}"))
            else {
                return Vec::new();
            };
            let Some(date) = js::first(
                re!(r"^(\d{1,2})/(\d{1,2})/(\d{4}) [67]:59:59 AM$"),
                at(row, 3),
            ) else {
                return Vec::new();
            };
            if !page_text(body).contains("Support dates are shown in the Pacific Time Zone") {
                return Vec::new();
            }
            let number = |i: usize| js::group(&date, i).parse::<u32>().unwrap_or(0);
            let day = NaiveDate::from_ymd_opt(number(3) as i32, number(1), number(2));
            match day.and_then(|day| day.pred_opt()) {
                Some(day) => vec![(release, iso(Some(day)))],
                None => Vec::new(),
            }
        }
    }
}

const SQL_BUILDS_URL: &str = "https://support.microsoft.com/en-us/servicing/sql/kb321185-download-and-install-latest-updates";

fn sql_builds() -> Value {
    source("Microsoft SQL Server build versions", SQL_BUILDS_URL)
}

fn policies() -> Vec<Policy> {
    let policy =
        |ecosystem, product, name: &str, title: &str, url: &str, event, phase, read: Read| Policy {
            ecosystem,
            product,
            name: name.to_owned(),
            purl: None,
            title: title.to_owned(),
            url: url.to_owned(),
            event,
            phase,
            read,
        };
    let tomcat = |release: &str, page: &str, wording, event: &'static str| Policy {
        purl: Some("pkg:maven/org.apache.tomcat/tomcat"),
        ..policy(
            "java",
            "tomcat",
            "Apache Tomcat",
            &format!("Apache Tomcat {release}.x support announcement"),
            &format!("https://tomcat.apache.org/{page}.html"),
            event,
            if event == "end-of-life" {
                "end of life"
            } else {
                "end of support"
            },
            wording,
        )
    };
    let mut list = vec![
        policy(
            "infrastructure",
            "apache-http-server",
            "Apache HTTP Server",
            "Apache HTTP Server 2.2 end of life",
            "https://httpd.apache.org/security/vulnerabilities_22.html",
            "end-of-life",
            "end of life",
            Read::OneLine("2.2", || {
                re!(r"Apache httpd 2\.2 is End-of-Life since ([A-Za-z]+ \d{4})")
            }),
        ),
        tomcat(
            "8.5",
            "tomcat-85-eol",
            Read::OneLine("8.5", || {
                re!(r"support for Apache Tomcat 8\.5\.x will end on (\d+ [A-Za-z]+ \d{4})")
            }),
            "end-of-life",
        ),
        tomcat(
            "9.0",
            "tomcat-9.0.x-eos",
            Read::OneLine("9.0", || {
                re!(r"support for Apache Tomcat 9\.0\.x will end on (\d+ [A-Za-z]+ \d{4})")
            }),
            "end-of-support",
        ),
        tomcat(
            "10.0",
            "tomcat-10.0-eol",
            Read::OneLine("10.0", || {
                re!(r"support for Apache Tomcat 10\.0\.x ended on (\d+ [A-Za-z]+ \d{4})")
            }),
            "end-of-life",
        ),
        policy(
            "infrastructure",
            "rabbitmq",
            "RabbitMQ",
            "RabbitMQ Release Information",
            "https://www.rabbitmq.com/release-information",
            "end-of-support",
            "end of community support",
            Read::Rabbitmq,
        ),
        policy(
            "infrastructure",
            "keycloak",
            "Keycloak",
            "Keycloak 27 announcement and 26.8 support",
            "https://www.keycloak.org/2026/12/keycloak-27-breaking-changes",
            "end-of-support",
            "end of community support",
            Read::OneLine("26.8", || {
                re!(r"Keycloak 26\.8 will be supported until ([A-Za-z]+ \d+, \d{4})")
            }),
        ),
        policy(
            "infrastructure",
            "hashicorp-vault-enterprise",
            "HashiCorp Vault Enterprise",
            "Vault Enterprise support",
            "https://developer.hashicorp.com/vault/docs/enterprise/support",
            "end-of-support",
            "end of Enterprise maintenance",
            Read::Vault,
        ),
        policy(
            "infrastructure",
            "istio",
            "Istio",
            "Istio supported releases",
            "https://istio.io/latest/docs/releases/supported-releases/",
            "end-of-life",
            "end of life",
            Read::Istio,
        ),
        policy(
            "infrastructure",
            "envoy",
            "Envoy Proxy",
            "Envoy Proxy release process",
            "https://raw.githubusercontent.com/envoyproxy/envoy/main/RELEASES.md",
            "end-of-life",
            "end of life",
            Read::Envoy,
        ),
        policy(
            "database",
            "elasticsearch",
            "Elasticsearch",
            "Elastic Product and Version End of Life Policy",
            "https://www.elastic.co/support/eol",
            "end-of-support",
            "end of the Elastic Support Term",
            Read::Elasticsearch,
        ),
        policy(
            "database",
            "opensearch",
            "OpenSearch",
            "OpenSearch release schedule and maintenance policy",
            "https://opensearch.org/releases/",
            "end-of-life",
            "end of maintenance",
            Read::Opensearch,
        ),
        policy(
            "database",
            "cassandra",
            "Apache Cassandra",
            "Apache Cassandra 5.0 release and 3.x end of life",
            "https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Announcement.html",
            "end-of-life",
            "end of life",
            Read::Cassandra,
        ),
        policy(
            "database",
            "valkey",
            "Valkey",
            "Valkey releases and versioning",
            "https://valkey.io/topics/releases/",
            "end-of-support",
            "end of security support",
            Read::Valkey,
        ),
        policy(
            "database",
            "oracle-database",
            "Oracle Database",
            "Oracle Lifetime Support Policy for Technology Products",
            "https://www.oracle.com/assets/lsp-tech-chart-069290.pdf",
            "end-of-active-support",
            "end of Premier Support",
            Read::Oracle,
        ),
    ];
    for (index, year) in [2014, 2016, 2017, 2019, 2022, 2025].into_iter().enumerate() {
        list.push(policy(
            "database",
            "sql-server",
            &format!("Microsoft SQL Server {year}"),
            &format!("Microsoft SQL Server {year} lifecycle"),
            &format!("https://learn.microsoft.com/en-us/lifecycle/products/sql-server-{year}"),
            "end-of-support",
            "end of Extended Support for the product",
            Read::SqlServer(year, index),
        ));
    }
    list
}

pub const SERVER_IMAGE_DEFINITIONS: [(&str, &str, &str); 5] = [
    (
        "tomcat",
        "tomcat",
        "4487920cec492d70ce10bf7e1a5cf8a6fd463014",
    ),
    (
        "rabbitmq",
        "rabbitmq",
        "4487920cec492d70ce10bf7e1a5cf8a6fd463014",
    ),
    (
        "rabbitmq",
        "rabbitmq",
        "57c55132670f2bd86384dc4481a5593cb5483f4a",
    ),
    (
        "cassandra",
        "cassandra",
        "fdb271abbc24f294ba7c0261bbce9913f8308e36",
    ),
    (
        "elasticsearch",
        "elasticsearch",
        "4487920cec492d70ce10bf7e1a5cf8a6fd463014",
    ),
];

pub fn server_image_source(image: &str, commit: &str) -> Value {
    source(
        &format!("Docker Official Images library/{image}"),
        &format!(
            "https://raw.githubusercontent.com/docker-library/official-images/{commit}/library/{image}"
        ),
    )
}

pub fn server_successor(url: &str, body: &str) -> Option<Value> {
    let visible = page_text(body);
    let upgrade = |purl: &str, vers: &str, name: &str| json!([{ "purl": purl, "vers": vers, "name": name, "kind": "upgrade" }]);
    if url == "https://httpd.apache.org/security/vulnerabilities_22.html"
        && visible.contains("Users are encouraged to migrate to 2.4.28 or later")
    {
        return Some(upgrade(
            "pkg:generic/apache-http-server",
            "vers:semver/>=2.4.28",
            "Apache HTTP Server 2.4.28 or later",
        ));
    }
    if url == "https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Announcement.html"
        && visible.contains("Users are encouraged to transition to version 4.0 or later")
    {
        return Some(upgrade(
            "pkg:generic/cassandra",
            "vers:intdot/>=4.0",
            "Apache Cassandra 4.0 or later",
        ));
    }
    None
}

pub fn server_rules(
    url: &str,
    body: &str,
    today: &str,
    read: &dyn Fn(&str) -> Option<String>,
) -> Vec<Value> {
    let Some(policy) = policies().into_iter().find(|policy| policy.url == url) else {
        return Vec::new();
    };
    let Policy {
        product,
        name,
        phase,
        ..
    } = &policy;
    let purl = policy
        .purl
        .map_or_else(|| format!("pkg:generic/{product}"), str::to_owned);
    let lifecycle = source(&policy.title, &policy.url);
    let sql = *product == "sql-server";
    let mut out = Vec::new();
    for (release, date) in read_lines(policy.read, body) {
        let date = js::replace_all(re!(r"(\d)(?:st|nd|rd|th)\b", "i"), &date, |found| {
            js::group(found, 1).to_owned()
        });
        let mut dates = evidence_dates(&date).into_iter();
        let (Some(parsed), None) = (dates.next(), dates.next()) else {
            continue;
        };
        if parsed.precision == "year" {
            continue;
        }
        let deadline = if parsed.precision == "day" {
            Some(parsed.iso.clone())
        } else {
            month_end(&parsed.text)
        };
        let Some(deadline) = deadline.filter(|day| is_iso(day)) else {
            continue;
        };
        let mut rule = vendor_line_rule(
            policy.ecosystem,
            &purl,
            &format!("{}.server.{product}.{release}", policy.ecosystem),
            name,
            &release,
            &deadline,
            today,
            &lifecycle,
            Some(policy.event),
        );
        let mut sources = vec![lifecycle.clone()];
        if sql {
            let versions = page_text(&read(SQL_BUILDS_URL).unwrap_or_default());
            let year = &name[name.len() - 4..];
            let build = release.replace('.', r"\.");
            let section = js::known(
                &format!(r"SQL Server {year} - Build information.{{0,180}}\({build}\.\d+"),
                "",
            );
            if !js::test(&section, &versions) {
                continue;
            }
            sources.push(sql_builds());
        }
        if purl.starts_with("pkg:maven/") {
            let vers = text(&rule, "vers").replace("vers:semver/", "vers:maven/");
            rule["vers"] = vers.into();
        }
        put(
            &mut rule,
            "endOfLifeMonth",
            (parsed.precision == "month").then(|| parsed.iso.clone()),
        );
        let subject = if sql {
            name.clone()
        } else {
            format!("{name} {release}")
        };
        rule["title"] = format!("{subject} {phase}").into();
        rule["summary"] = format!(
            "{} publishes {} for the {phase} of {subject}.",
            policy.title, parsed.iso
        )
        .into();
        if sources.len() == 1 {
            rule["singleSource"] = json!({
                "reason": "sole-publisher",
                "note": "The publisher sets the support policy for this distribution.",
            });
        }
        rule["sources"] = sources.into();
        match server_successor(url, body) {
            Some(replacements) => rule["replacements"] = replacements,
            None => {
                rule["noSuccessor"] = json!({ "reason": "vendor-names-none", "source": url });
            }
        }
        out.push(rule);
    }
    out
}

pub fn server_image_rules(
    image: &str,
    product: &str,
    commit: &str,
    body: &str,
    rules: &[Value],
) -> Result<Vec<Value>> {
    let definition = server_image_source(image, commit);
    let tags = observed_tags(body, image)?;
    let purl = if product == "tomcat" {
        "pkg:maven/org.apache.tomcat/tomcat".to_owned()
    } else {
        format!("pkg:generic/{product}")
    };
    let mut out = Vec::new();
    for rule in rules {
        let id = text(rule, "id");
        if text(rule, "purl") != purl || (product == "tomcat" && !id.ends_with(".9.0")) {
            continue;
        }
        let release = id.split('.').skip(3).collect::<Vec<_>>().join(".");
        let parts = release.split('.').count().max(2);
        let mut matches = Vec::new();
        for entry in &tags {
            let tag = text(entry, "tag");
            // Loose semver equates a zero-minor alias with its moving major tag.
            if tag.split('-').next().unwrap_or_default().split('.').count() >= parts
                && !js::test(re!(r"^\d+\.0(?:\.0)?(?:-|$)"), tag)
                && contains(text(rule, "vers"), text(entry, "version"))?
            {
                matches.push(tag.to_owned());
            }
        }
        if matches.is_empty() {
            continue;
        }
        let vers = normalize_vers(&format!("vers:semver/{}", matches.join("|")))
            .map_err(|error| Error(error.to_string()))?;
        let mut sources = list(rule, "sources").to_vec();
        sources.push(definition.clone());
        let mut product_rule = rule.clone();
        if let Some(fields) = product_rule.as_object_mut() {
            fields.shift_remove("singleSource");
        }
        product_rule["id"] = format!("container.server.{image}.{release}").into();
        product_rule["ecosystem"] = "container".into();
        product_rule["purl"] = format!("pkg:docker/library/{image}").into();
        product_rule["vers"] = vers.into();
        product_rule["title"] = format!("{image} official image: {}", text(rule, "title")).into();
        product_rule["summary"] = format!(
            "{} The Docker Official Images definition ties these tags to that release line.",
            text(rule, "summary")
        )
        .into();
        product_rule["sources"] = sources.into();
        product_rule["x-container-tags"] =
            json!({ "commit": commit, "productRule": id, "observedTags": matches });
        out.push(product_rule);
    }
    Ok(out)
}

struct ServerSoftware {
    ecosystem: &'static str,
    id: String,
}

impl Importer for ServerSoftware {
    fn id(&self) -> &str {
        &self.id
    }
    fn ecosystem(&self) -> &str {
        self.ecosystem
    }
    fn description(&self) -> &str {
        "Server and database support lines from maintainer policies and pinned Docker definitions"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let images = self.ecosystem == "container";
        let mut urls: Vec<String> = policies()
            .into_iter()
            .filter(|policy| {
                if images {
                    SERVER_IMAGE_DEFINITIONS
                        .iter()
                        .any(|(_, product, _)| *product == policy.product)
                } else {
                    policy.ecosystem == self.ecosystem
                }
            })
            .map(|policy| policy.url)
            .collect();
        if images {
            urls.extend(SERVER_IMAGE_DEFINITIONS.iter().map(|(image, _, commit)| {
                text(&server_image_source(image, commit), "url").to_owned()
            }));
        } else if self.ecosystem == "database" {
            urls.push(SQL_BUILDS_URL.to_owned());
        }
        let bodies = fetch_all(context, &urls)?;
        let read = |url: &str| bodies.get(url).cloned();
        let today = iso_date(context.now());
        let products: Vec<Value> = urls
            .iter()
            .flat_map(|url| server_rules(url, &bodies[url], &today, &read))
            .collect();
        if !images {
            let notes = urls
                .iter()
                .filter(|url| {
                    url.ends_with(".pdf")
                        && !products
                            .iter()
                            .any(|rule| rule["sources"][0]["url"] == url.as_str())
                })
                .map(|_| {
                    "Oracle's support table requires a text extraction of the original PDF for offline replay."
                        .to_owned()
                })
                .collect();
            return Ok(drafted(products, notes));
        }
        let mut by_id: IndexMap<String, Value> = IndexMap::new();
        for (image, product, commit) in SERVER_IMAGE_DEFINITIONS {
            let definition = server_image_source(image, commit);
            let body = &bodies[text(&definition, "url")];
            for rule in server_image_rules(image, product, commit, body, &products)? {
                by_id.entry(text(&rule, "id").to_owned()).or_insert(rule);
            }
        }
        Ok(drafted(by_id.into_values().collect(), Vec::new()))
    }
}

pub(super) fn server_importers() -> Vec<Box<dyn Importer>> {
    ["infrastructure", "database", "java", "container"]
        .into_iter()
        .map(|ecosystem| {
            Box::new(ServerSoftware {
                ecosystem,
                id: format!("server-software-{ecosystem}"),
            }) as Box<dyn Importer>
        })
        .collect()
}

// JVM distributions

const ORACLE_ROADMAP: &str =
    "https://www.oracle.com/java/technologies/java-se-support-roadmap.html";

/// Policy id, product name, PURL and the maintainer's policy page.
pub const JVM_POLICIES: [(&str, &str, &str, &str); 12] = [
    (
        "temurin",
        "Eclipse Temurin",
        "pkg:generic/eclipse-temurin",
        "https://adoptium.net/support/",
    ),
    (
        "corretto",
        "Amazon Corretto",
        "pkg:generic/amazon-corretto",
        "https://aws.amazon.com/corretto/faqs/",
    ),
    (
        "zulu",
        "Azul Zulu (Azul Core)",
        "pkg:generic/azul-zulu",
        "https://www.azul.com/products/azul-support-roadmap/",
    ),
    (
        "microsoft",
        "Microsoft Build of OpenJDK",
        "pkg:generic/microsoft-build-of-openjdk",
        "https://learn.microsoft.com/en-us/java/openjdk/support",
    ),
    (
        "oracle",
        "Oracle JDK",
        "pkg:generic/oracle-jdk",
        ORACLE_ROADMAP,
    ),
    (
        "graalvm",
        "Oracle GraalVM in Java SE products",
        "pkg:generic/oracle-graalvm/java-se",
        ORACLE_ROADMAP,
    ),
    (
        "liberica",
        "BellSoft Liberica JDK",
        "pkg:generic/bellsoft-liberica",
        "https://bell-sw.com/support/",
    ),
    (
        "semeru",
        "IBM Semeru Runtimes",
        "pkg:generic/ibm-semeru-runtime",
        "https://www.ibm.com/support/pages/semeru-runtimes-support/",
    ),
    (
        "redhat",
        "Red Hat build of OpenJDK",
        "pkg:generic/redhat-build-of-openjdk",
        "https://access.redhat.com/kb/1299013",
    ),
    (
        "kotlin",
        "Kotlin JVM standard library",
        "pkg:maven/org.jetbrains.kotlin/kotlin-stdlib",
        "https://kotlinlang.org/docs/releases.html",
    ),
    (
        "gradle",
        "Gradle",
        "pkg:github/gradle/gradle",
        "https://gradle.org/releases/",
    ),
    (
        "maven",
        "Apache Maven",
        "pkg:maven/org.apache.maven/maven",
        "https://maven.apache.org/docs/history.html",
    ),
];

pub const ORACLE_JDK_MIGRATION: &str =
    "Customers are encouraged to transition to the Oracle JDK for all Java related workloads.";

fn jvm_policy(id: &str) -> Option<(&'static str, &'static str, &'static str)> {
    JVM_POLICIES
        .iter()
        .find(|(policy, ..)| *policy == id)
        .map(|(_, name, purl, url)| (*name, *purl, *url))
}

fn single_source_metadata(rule: &mut Value, url: &str) {
    rule["singleSource"] = json!({
        "reason": "sole-publisher",
        "note": "The maintainer publishes the lifecycle of this distribution or tool.",
    });
    rule["noSuccessor"] = json!({ "reason": "vendor-names-none", "source": url });
}

/// `(line, date)` of every row whose line matches and whose date cell is one date.
fn table_dates(
    body: &str,
    line_header: &str,
    date_header: &str,
    line_pattern: &fancy_regex::Regex,
) -> Result<Vec<Line>> {
    let body = js::replace_all(
        re!(
            r"(<thead\b[^>]*>\s*)<tr\b[^>]*>((?:(?!</tr>)[^])*)</tr>",
            "i"
        ),
        body,
        |row| {
            let spans = js::test(re!(r"<th\b[^>]*\bcolspan=", "i"), js::group(row, 2));
            js::group(row, if spans { 1 } else { 0 }).to_owned()
        },
    );
    let targets = table_labels(&body, line_header, date_header)
        .into_iter()
        .filter(|label| js::test(line_pattern, label))
        .map(|label| Target {
            rule_id: label.clone(),
            line: label,
            release_line: None,
        })
        .collect();
    let locator = Locator {
        selector: Selector::HtmlTable {
            line_header: line_header.to_owned(),
            date_header: date_header.to_owned(),
            date_format: None,
        },
        targets,
        claim_only: None,
    };
    let month_cell = re!(r"^([A-Za-z]+ \d{4})(?: \(\d+(?:\.\d+)? (?:yrs|mo)\))?$");
    let date_cell = re!(r"^(?:[A-Za-z]+ \d{1,2}, \d{4}|\d{1,2} [A-Za-z]+ \d{4})$");
    let marker = format!(" | {date_header}: ");
    let mut out = Vec::new();
    for found in locate(&body, &locator, None)? {
        let Located::Found {
            target,
            block,
            dates,
        } = found
        else {
            continue;
        };
        if dates.len() != 1 {
            continue;
        }
        let cell = block.rsplit_once(&marker).map_or("", |(_, cell)| cell);
        let cell = js::trim(cell.trim_end_matches('*'));
        let value = group(month_cell, cell, 1)
            .or_else(|| js::test(date_cell, cell).then(|| cell.to_owned()));
        let release = group(line_pattern, &target.line, 1);
        if let (Some(value), Some(release)) = (value, release)
            && !release.is_empty()
        {
            out.push((release, value));
        }
    }
    Ok(out)
}

fn matched_dates(visible: &str, pattern: &fancy_regex::Regex) -> Vec<Line> {
    let rows: Vec<Line> = js::matches(pattern, visible)
        .iter()
        .map(|found| line(js::group(found, 1), js::group(found, 2)))
        .collect();
    // A repeated line can be a changed layout or a second support channel. Leave it for review.
    rows.iter()
        .filter(|(release, _)| {
            rows.iter()
                .filter(|(candidate, _)| candidate == release)
                .count()
                == 1
        })
        .cloned()
        .collect()
}

fn sept(value: &str) -> String {
    value
        .strip_prefix("Sept ")
        .map_or_else(|| value.to_owned(), |rest| format!("Sep {rest}"))
}

fn dated(rows: &[Line], policy: &str, phase: &str, event: &str, today: &str) -> Vec<Value> {
    let Some((name, purl, url)) = jvm_policy(policy) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (release, value) in rows {
        let Some(date) = single_date(&sept(value)) else {
            continue;
        };
        let deadline = if date.precision == "month" {
            month_end(&date.text)
        } else {
            Some(date.iso.clone())
        };
        let Some(deadline) = deadline.filter(|day| is_iso(day)) else {
            continue;
        };
        let title = format!("{name} support policy");
        let mut rule = vendor_line_rule(
            "java",
            purl,
            &format!("java.jvm.{policy}.{release}"),
            name,
            release,
            &deadline,
            today,
            &source(&title, url),
            Some(event),
        );
        let vers = if purl.starts_with("pkg:maven/") {
            text(&rule, "vers").replace("vers:semver/", "vers:maven/") + "-alpha"
        } else {
            format!("{}-0", text(&rule, "vers"))
        };
        rule["vers"] = vers.into();
        put(
            &mut rule,
            "endOfLifeMonth",
            (date.precision == "month").then(|| date.iso.clone()),
        );
        rule["title"] = format!("{name} {release} {phase}").into();
        rule["summary"] =
            format!("{title} gives {value} for {phase} on release line {release}.").into();
        single_source_metadata(&mut rule, url);
        out.push(rule);
    }
    out
}

fn undated_rule(
    policy: &str,
    release: &str,
    vers: String,
    event: &str,
    summary: &str,
    today: &str,
) -> Value {
    let (name, purl, url) = jvm_policy(policy).unwrap_or_default();
    let mut rule = json!({
        "id": format!("java.jvm.{policy}.{release}"),
        "ecosystem": "java",
        "purl": purl,
        "vers": vers,
        "event": event,
        "severity": "high",
        "title": format!(
            "{name} {} {}",
            release.replacen("through-", "through ", 1),
            event.replace('-', " ")
        ),
        "summary": summary,
        "sources": [source(&format!("{name} support policy"), url)],
    });
    single_source_metadata(&mut rule, url);
    rule["noDeadline"] =
        json!({ "reason": "vendor-gives-no-date", "source": url, "checkedAt": today });
    rule
}

/// The lines of a table that list a release date not after `today`.
fn released(rows: Vec<Line>, today: &str) -> Vec<String> {
    rows.into_iter()
        .filter(|(_, ga)| {
            month_end(&sept(ga))
                .unwrap_or_else(|| "9999".to_owned())
                .as_str()
                <= today
        })
        .map(|(release, _)| release)
        .collect()
}

/// Read the product's own lifecycle phase. Earliest support floors and release dates do not end support.
pub fn jvm_policy_drafts(policy: &str, body: &str, today: &str) -> Result<Vec<Value>> {
    let visible = page_text(body);
    let dated = |rows: &[Line], phase: &str, event: &str| dated(rows, policy, phase, event, today);
    Ok(match policy {
        "temurin" => dated(
            &table_dates(
                body,
                "Java Version",
                "End of Availability [1]",
                re!(r"^Java (\d+)$"),
            )?,
            "end of availability",
            "end-of-support",
        ),
        "corretto" => {
            let calendar = group(
                re!(
                    r"What is Corretto's support calendar\?(.+?)What should I do if I need help with Corretto\?"
                ),
                &visible,
                1,
            )
            .unwrap_or_default();
            let rows = matched_dates(
                &calendar,
                re!(
                    r"Corretto (\d+) \((?:LTS|FR)\) GA Date: [A-Za-z]+ \d{1,2}, \d{4} Last Planned Update: [A-Za-z]+ \d{4} End of Life: ([A-Za-z]+ \d{4})\b"
                ),
            );
            dated(&rows, "end of life", "end-of-life")
        }
        "zulu" => {
            let table = js::first(
                re!(
                    r"<table\b[^>]*>(?:(?!</table>)[^])*?End of Commercial Support[^]*?</table>",
                    "i"
                ),
                body,
            )
            .map_or("", |found| js::group(&found, 0));
            let java = re!(r"^Java (\d+)$");
            let out = released(
                table_dates(table, "Java SE Release", "Java SE GA Date", java)?,
                today,
            );
            let rows: Vec<Line> = table_dates(table, "Java SE Release", "Azul Core", java)?
                .into_iter()
                .filter(|(release, _)| out.contains(release))
                .collect();
            dated(&rows, "end of commercial support", "end-of-support")
        }
        "oracle" => {
            let lts = re!(r"^(\d+) \(LTS\)\**$");
            let feature = re!(r"^(\d+) \(non-LTS\)\**$");
            let published = re!(r"^(\d+) \((?:non-)?LTS\)\**$");
            let out: Vec<String> = table_dates(body, "Release", "GA Date", published)?
                .into_iter()
                .filter(|(_, ga)| {
                    month_end(ga).unwrap_or_else(|| "9999".to_owned()).as_str() <= today
                })
                .map(|(release, _)| release)
                .collect();
            let premier = |pattern| -> Result<Vec<Line>> {
                Ok(
                    table_dates(body, "Release", "Premier Support Until", pattern)?
                        .into_iter()
                        .filter(|(release, _)| out.contains(release))
                        .collect(),
                )
            };
            let mut rules = dated(
                &premier(lts)?,
                "end of Premier Support",
                "end-of-active-support",
            );
            rules.extend(dated(
                &premier(feature)?,
                "end of Premier Support",
                "end-of-support",
            ));
            rules
        }
        "graalvm" => {
            let Some(release) = group(
                re!(
                    r"End of support for GraalVM in Java SE Products GraalVM for JDK (\d+) was the final version of GraalVM licensed and supported as part of Oracle Java SE Products\."
                ),
                &visible,
                1,
            ) else {
                return Ok(Vec::new());
            };
            let next = release.parse::<u64>().unwrap_or(0) + 1;
            let mut rule = undated_rule(
                policy,
                &release,
                format!("vers:semver/>={release}.0.0|<{next}.0.0-0"),
                "end-of-support",
                "Oracle identifies this JDK line as the final GraalVM included in Java SE products. Entitled customers can still obtain previous updates through My Oracle Support.",
                today,
            );
            if visible.contains(ORACLE_JDK_MIGRATION) {
                if let Some(fields) = rule.as_object_mut() {
                    fields.shift_remove("noSuccessor");
                }
                let oracle = jvm_policy("oracle").map(|(_, purl, _)| purl);
                rule["replacement"] = "Oracle JDK".into();
                rule["replacements"] =
                    json!([{ "purl": oracle, "name": "Oracle JDK", "kind": "successor" }]);
            }
            vec![rule]
        }
        "liberica" => {
            let calendar = group(
                re!(
                    r"END OF COMMERCIAL SUPPORT ORACLE JAVA SE LIBERICA JDK (.+?) Key Benefits",
                    "i"
                ),
                &visible,
                1,
            )
            .unwrap_or_default();
            let row = re!(
                r"\bJDK (\d+) ([A-Za-z]+ \d{4}) (?:TBA|[A-Za-z]+ \d{4}) [A-Za-z]+ \d{4} ([A-Za-z]+ \d{4})(?= JDK |$)"
            );
            let rows: Vec<Line> = js::matches(row, js::trim(&calendar))
                .iter()
                .filter_map(|found| {
                    let ga = month_end(js::group(found, 2))?;
                    let end = month_end(js::group(found, 3))?;
                    (ga.as_str() <= today && end >= ga)
                        .then(|| line(js::group(found, 1), js::group(found, 3)))
                })
                .collect();
            dated(&rows, "end of commercial support", "end-of-support")
        }
        "semeru" => dated(
            &table_dates(body, "IBM Semeru Runtimes version", "EoA 2", re!(r"^(\d+)$"))?,
            "end of availability",
            "end-of-support",
        ),
        "redhat" => {
            let table = js::matches(re!(r"<table\b[^]*?</table>", "i"), body)
                .iter()
                .map(|found| js::group(found, 0))
                .find(|html| {
                    page_text(html)
                        .starts_with("Supported RHEL Versions End of Full Support End of ELS-1")
                })
                .unwrap_or_default();
            let release = re!(r"^OpenJDK (\d+)(?: \(1\.\d+\))?$");
            let extended = table_dates(table, "", "End of ELS-1", release)?;
            let full: Vec<Line> = table_dates(table, "", "End of Full Support", release)?
                .into_iter()
                .filter(|(version, _)| !extended.iter().any(|(other, _)| other == version))
                .collect();
            let mut rules = dated(
                &extended,
                "end of Extended Life Cycle Support",
                "end-of-extended-support",
            );
            rules.extend(dated(&full, "end of full support", "end-of-support"));
            rules
        }
        "kotlin" if visible.contains("standard library for the JVM") => dated(
            &table_dates(
                body,
                "Kotlin release line",
                "End of support",
                re!(r"^(\d+\.\d+)$"),
            )?,
            "end of JVM library security support",
            "end-of-support",
        ),
        "gradle" => group(re!(r"Gradle (\d+) and older End of life"), &visible, 1)
            .map(|major| {
                let next = major.parse::<u64>().unwrap_or(0) + 1;
                undated_rule(
                    policy,
                    &format!("through-{major}"),
                    format!("vers:semver/<{next}.0.0-0"),
                    "end-of-life",
                    "Gradle lists this major and earlier releases as end of life for open-source fixes. Subscription coverage has its own policy.",
                    today,
                )
            })
            .into_iter()
            .collect(),
        "maven" => group(
            re!(
                r"Maven (\d+\.\d+\.\d+) and before has now reached its end of life and is no longer supported in any way"
            ),
            &visible,
            1,
        )
        .map(|cutoff| {
            undated_rule(
                policy,
                &format!("through-{cutoff}"),
                format!("vers:maven/<={cutoff}"),
                "end-of-life",
                "Apache Maven's release history marks this version and earlier versions end of life.",
                today,
            )
        })
        .into_iter()
        .collect(),
        _ => Vec::new(),
    })
}

pub struct JvmVendors;

impl Importer for JvmVendors {
    fn id(&self) -> &str {
        "jvm-vendors"
    }
    fn ecosystem(&self) -> &str {
        "java"
    }
    fn description(&self) -> &str {
        "Distribution-specific JDK and JVM tool support policies"
    }
    fn request_cap(&self) -> u64 {
        12
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let urls: IndexSet<String> = JVM_POLICIES
            .iter()
            .map(|(.., url)| (*url).to_owned())
            .collect();
        let captures = fetch_all(context, &urls.into_iter().collect::<Vec<_>>())?;
        let today = iso_date(context.now());
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for (id, name, _, url) in JVM_POLICIES {
            let drafts = jvm_policy_drafts(id, &captures[url], &today)?;
            if drafts.is_empty() {
                notes.push(if id == "microsoft" {
                    "Microsoft reports earliest end-of-support targets. No fixed cutoff was published."
                        .to_owned()
                } else {
                    format!("No unambiguous JVM lifecycle claims for {name}.")
                });
            }
            rules.extend(drafts);
        }
        Ok(drafted(rules, notes))
    }
}

// JVM official images

/// Image, JVM policy and the tag suffixes that follow a bare major.
pub const JVM_IMAGE_POLICIES: [(&str, &str, &[&str]); 3] = [
    (
        "amazoncorretto",
        "corretto",
        &["", "-jdk", "-al2023", "-alpine"],
    ),
    ("azul-zulu", "zulu", &["-jdk-almalinux", "-jdk-alpine"]),
    ("eclipse-temurin", "temurin", &["", "-jdk", "-jdk-alpine"]),
];

pub fn jvm_image_source(name: &str, commit: &str) -> String {
    format!(
        "https://raw.githubusercontent.com/docker-library/official-images/{commit}/library/{name}"
    )
}

/// Apply product maintenance dates to explicit, major-bound official tags.
pub fn jvm_image_drafts(
    name: &str,
    commit: &str,
    body: &str,
    product_rules: &[Value],
) -> Result<Vec<Value>> {
    let Some((_, policy, aliases)) = JVM_IMAGE_POLICIES.iter().find(|(image, ..)| *image == name)
    else {
        return Err(Error(format!("Unknown JVM image {name}.")));
    };
    let tags: Vec<Value> = observed_tags(body, name)?
        .into_iter()
        .filter(|entry| {
            let major = text(entry, "version").split('.').next().unwrap_or_default();
            aliases
                .iter()
                .any(|suffix| text(entry, "tag") == format!("{major}{suffix}"))
        })
        .collect();
    let product = jvm_policy(policy).map(|(_, purl, _)| purl);
    let mut out = Vec::new();
    for rule in product_rules {
        let Some(first) = list(rule, "sources").first() else {
            continue;
        };
        if Some(text(rule, "purl")) != product || text(rule, "deadline").is_empty() {
            continue;
        }
        let mut matches = Vec::new();
        for entry in &tags {
            if contains(text(rule, "vers"), text(entry, "version"))? {
                matches.push(text(entry, "tag").to_owned());
            }
        }
        if matches.is_empty() {
            continue;
        }
        let vers = normalize_vers(&format!("vers:semver/{}", matches.join("|")))
            .map_err(|error| Error(error.to_string()))?;
        let id = text(rule, "id");
        let mut draft = json!({
            "id": format!("container.jvm.{name}.{}", id.rsplit('.').next().unwrap_or_default()),
            "ecosystem": "container",
            "purl": format!("pkg:docker/library/{name}"),
            "vers": vers,
            "event": rule["event"],
            "title": format!("{name} official image: {}", text(rule, "title")),
            "summary": format!(
                "{} The Docker Official Images definition links these tags to that JDK release line.",
                text(rule, "summary")
            ),
            "severity": rule["severity"],
            "deadline": rule["deadline"],
        });
        let month = Some(text(rule, "endOfLifeMonth")).filter(|month| !month.is_empty());
        put(&mut draft, "endOfLifeMonth", month);
        draft["noSuccessor"] = json!({ "reason": "vendor-names-none", "source": first["url"] });
        draft["sources"] = json!([
            first,
            source(
                &format!("Docker Official Images library/{name}"),
                &jvm_image_source(name, commit)
            ),
        ]);
        draft["x-container-tags"] =
            json!({ "commit": commit, "productRule": id, "observedTags": matches });
        out.push(draft);
    }
    Ok(out)
}
