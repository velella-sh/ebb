use std::process::ExitCode;

const USAGE: &str = "Usage: ebb-tools import <importer-id> [--out FILE] [--now DATE] [--record FILE | --replay FILE], ebb-tools import --list, or ebb-tools <tool> [arguments], where <tool> is check-sources, data-changelog, diff, e10d, markdown, prepare, registry-shards, runtimes or source-independence";

fn dispatch(command: &str, rest: &[String]) -> ebb_tools::Result<u8> {
    use ebb_tools::*;
    match command {
        "import" => importers::cli::run(rest).map(|()| 0),
        "e10d" => importers::e10d::main(rest),
        "check-sources" => sources::check_sources::main(rest),
        "data-changelog" => release::data_changelog::main(rest),
        "diff" => importers::diff::main(rest),
        "markdown" => docs::markdown::main(rest),
        "prepare" => release::prepare::main(rest),
        "registry-shards" => build::registry_shards::main(rest),
        "runtimes" => coverage::runtimes::main(rest),
        "source-independence" => sources::source_independence::main(rest),
        _ => Err(Error::new(USAGE)),
    }
}

fn main() -> ExitCode {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let result = match arguments.split_first() {
        Some((command, rest)) => dispatch(command, rest),
        None => Err(ebb_tools::Error::new(USAGE)),
    };
    let error = match result {
        Ok(code) => return ExitCode::from(code),
        Err(error) => error,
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
