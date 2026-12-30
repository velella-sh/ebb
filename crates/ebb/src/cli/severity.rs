//! Ported from `src/cli/severity.ts`.

pub fn severity_level(status: &str) -> Option<u8> {
    Some(match status {
        "ok" | "no-data" => 0,
        "scheduled" => 1,
        "deprecated" => 2,
        "unsupported" => 3,
        "end-of-life" => 4,
        "removed" => 5,
        "error" => 6,
        _ => return None,
    })
}

pub fn should_fail(status: &str, threshold: &str) -> bool {
    threshold != "none"
        && threshold != "never"
        && severity_level(status).unwrap_or(6) >= severity_level(threshold).unwrap_or(2)
}
