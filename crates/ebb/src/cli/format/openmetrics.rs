//! Ported from `src/cli/format/openmetrics.ts`: OpenMetrics text with bounded label cardinality and `# EOF`.

use indexmap::IndexMap;
use serde_json::Value;

use super::{list, present, text};
use crate::data_status::DataStatus;
use crate::purl::{format_purl, locale_compare, parse_purl};
use crate::types::result::CheckAllItem;

/// Backslash, double quote and line feed are escaped, as OpenMetrics 1.0.0 asks.
pub fn escape_open_metrics_label(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
}

fn split(raw_purl: &str, raw_version: &str) -> (String, String) {
    let mut purl = raw_purl.to_owned();
    let mut version = raw_version.to_owned();
    if version.is_empty()
        && let Some((before, after)) = raw_purl.rsplit_once('@')
    {
        (purl, version) = (before.to_owned(), after.to_owned());
    }
    // Both stay as extracted when the text is not a package URL.
    if let Ok(mut parsed) = parse_purl(&purl)
        && let Some(found) = parsed.version.take().filter(|v| !v.is_empty())
    {
        if version.is_empty() {
            version = found;
        }
        if let Ok(rewritten) = format_purl(&parsed) {
            purl = rewritten;
        }
    }
    (purl, version)
}

/// Samples by label text: the first one of a label set stays.
#[derive(Default)]
struct Samples {
    days_left: IndexMap<String, String>,
    status: IndexMap<String, String>,
}

impl Samples {
    fn add(&mut self, event: &str, purl: &str, status: &str, version: &str, days: Option<&Value>) {
        // Label names in order: event, purl, status, version.
        let labels = format!(
            "event=\"{}\",purl=\"{}\",status=\"{}\",version=\"{}\"",
            escape_open_metrics_label(event),
            escape_open_metrics_label(purl),
            escape_open_metrics_label(status),
            escape_open_metrics_label(version)
        );
        if let Some(days) = days {
            self.days_left
                .entry(labels.clone())
                .or_insert_with(|| super::show(days));
        }
        self.status.entry(labels).or_insert_with(|| "1".to_owned());
    }

    fn render(mut self, data_status: &DataStatus) -> String {
        let mut lines = Vec::new();
        for (samples, name, help) in [
            (
                &mut self.days_left,
                "ebb_component_days_left",
                "Days remaining until component lifecycle event deadline.",
            ),
            (
                &mut self.status,
                "ebb_component_status",
                "Lifecycle verdict of the software component (1 for active status).",
            ),
        ] {
            if samples.is_empty() {
                continue;
            }
            samples.sort_by(|a, _, b, _| locale_compare(a, b));
            lines.push(format!("# HELP {name} {help}"));
            lines.push(format!("# TYPE {name} gauge"));
            lines.extend(
                samples
                    .iter()
                    .map(|(labels, value)| format!("{name}{{{labels}}} {value}")),
            );
        }
        let age = (data_status.age_days * 86_400).max(0);
        lines.push(
            "# HELP ebb_data_age_seconds Age of the active lifecycle data in seconds.".to_owned(),
        );
        lines.push("# TYPE ebb_data_age_seconds gauge".to_owned());
        lines.push(format!("ebb_data_age_seconds {age}"));
        lines.push("# EOF".to_owned());
        lines.join("\n") + "\n"
    }
}

fn days(entry: &Value) -> Option<&Value> {
    entry
        .get("daysLeft")
        .filter(|days| days.as_f64().is_some_and(|days| days >= 0.0))
}

/// A `check-all` outcome as OpenMetrics text.
pub fn format_check_all_open_metrics(
    items: &[CheckAllItem],
    outcome: &Value,
    data_status: &DataStatus,
) -> String {
    let mut samples = Samples::default();
    for (index, result) in list(&outcome["results"]).iter().enumerate() {
        let item = items.get(index);
        let (purl, version) = split(
            item.map_or("", |item| &item.purl),
            item.map_or("", |item| &item.version),
        );
        let matches = list(&result["matches"]);
        let status = text(&result["status"]);
        let error = status == "error";
        let event = matches
            .first()
            .filter(|_| !error)
            .map_or("none", |m| text(&m["event"]));
        let soonest = matches
            .iter()
            .filter(|_| !error)
            .filter_map(days)
            .min_by(|a, b| {
                a.as_f64()
                    .unwrap_or(0.0)
                    .total_cmp(&b.as_f64().unwrap_or(0.0))
            });
        samples.add(event, &purl, status, &version, soonest);
    }
    samples.render(data_status)
}

/// An `upcoming` result as OpenMetrics text.
pub fn format_upcoming_open_metrics(result: &Value, data_status: &DataStatus) -> String {
    let mut samples = Samples::default();
    for item in list(&result["items"]) {
        let (purl, version) = split(present(&item["purl"]).unwrap_or_default(), "");
        let version = if version.is_empty() { "*" } else { &version };
        samples.add(
            text(&item["event"]),
            &purl,
            "scheduled",
            version,
            days(item),
        );
    }
    samples.render(data_status)
}
