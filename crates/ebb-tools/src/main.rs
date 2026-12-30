use std::process::ExitCode;

const USAGE: &str = "Usage: ebb-tools import <importer-id> [--out FILE] [--now DATE] [--record FILE | --replay FILE], or ebb-tools import --list";

fn main() -> ExitCode {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let result = match arguments.split_first() {
        Some((command, rest)) if command == "import" => ebb_tools::importers::cli::run(rest),
        _ => Err(ebb_tools::Error::new(USAGE)),
    };
    let Err(error) = result else {
        return ExitCode::SUCCESS;
    };
    eprintln!("{error}");
    // The annotation is all that pipeline repair reads of a failed job.
    if std::env::var_os("GITHUB_ACTIONS").is_some() {
        let escaped = error
            .0
            .replace('%', "%25")
            .replace('\r', "%0D")
            .replace('\n', "%0A");
        println!("::error::{escaped}");
    }
    ExitCode::FAILURE
}
