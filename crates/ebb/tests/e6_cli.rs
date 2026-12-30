//! The stale-data warning of `tests/data-status.test.ts`. It follows the real clock, so `rust/app-cases/` cannot
//! record it.

use std::process::{Command, Output};

fn ebb(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_ebb"))
        .args(args)
        .env("EBB_DATA_MAX_AGE_DAYS", "0")
        .env("EBB_DATA_DIR", env!("CARGO_TARGET_TMPDIR"))
        .output()
        .expect("the binary runs")
}

fn stderr(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}

#[test]
fn warns_once_about_old_data_without_changing_the_verdict() {
    for (purl, code) in [("pkg:npm/express@4.18.2", 0), ("pkg:npm/request@2.88.2", 1)] {
        let loud = ebb(&["check", purl, "--json"]);
        let quiet = ebb(&["check", purl, "--json", "--quiet"]);
        assert_eq!(loud.status.code(), Some(code));
        assert_eq!(quiet.status.code(), Some(code));
        assert_eq!(loud.stdout, quiet.stdout);
        assert_eq!(stderr(&quiet), "");
        // Data reviewed today is not yet older than zero days.
        let status = ebb(&["data-status", "--json"]);
        if status.status.code() == Some(1) {
            let warning = stderr(&loud);
            assert!(warning.starts_with("Warning: Data is "), "{warning}");
            assert!(warning.contains("Run 'ebb update' to refresh."));
            assert_eq!(warning.lines().count(), 1);
        }
    }
}
