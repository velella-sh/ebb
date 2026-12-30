fn main() {
    // shortcut: no commands yet, package E6 replaces this with `cli::run_cli`.
    eprintln!(
        "ebb {}: the Rust CLI is not ported yet.",
        velella_ebb::version::VERSION
    );
    std::process::exit(2);
}
