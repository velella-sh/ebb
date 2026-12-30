//! Ported from `src/dependency-tree/python.ts`.

use std::sync::LazyLock;

use indexmap::IndexMap;
use regex::Regex;

use crate::purl::{js_space, js_trim};
use crate::vers::pep440::{pep440_matches, pep440_prerelease};

/// `None` when the marker cannot be read or the environment does not decide it.
type Outcome = Option<bool>;

const VERSION_KEYS: [&str; 3] = [
    "python_version",
    "python_full_version",
    "implementation_version",
];
const MARKER_KEYS: [&str; 10] = [
    "os_name",
    "sys_platform",
    "platform_release",
    "platform_system",
    "platform_version",
    "platform_machine",
    "platform_python_implementation",
    "implementation_name",
    "extra",
    "python_version",
];

fn quoted(token: &str) -> bool {
    token.starts_with(['"', '\''])
}

fn known_key(token: &str) -> bool {
    MARKER_KEYS.contains(&token) || VERSION_KEYS.contains(&token)
}

struct Parser<'a> {
    tokens: Vec<&'a str>,
    index: usize,
    environment: &'a IndexMap<String, String>,
}

/// `None` is a syntax error; the outcome is evaluated while parsing.
impl<'a> Parser<'a> {
    fn peek(&self) -> Option<&'a str> {
        self.tokens.get(self.index).copied()
    }

    fn next(&mut self) -> Option<&'a str> {
        let token = self.peek();
        self.index += 1;
        token
    }

    /// `or` (`decides == true`) or `and` (`decides == false`) over the next level.
    fn chain(
        &mut self,
        word: &str,
        decides: bool,
        next: fn(&mut Self) -> Option<Outcome>,
    ) -> Option<Outcome> {
        let mut terms = vec![next(self)];
        while self.peek() == Some(word) {
            self.index += 1;
            terms.push(next(self));
        }
        let outcomes: Vec<Outcome> = terms.into_iter().collect::<Option<_>>()?;
        Some(if outcomes.contains(&Some(decides)) {
            Some(decides)
        } else if outcomes.contains(&None) {
            None
        } else {
            Some(!decides)
        })
    }

    fn any(&mut self) -> Option<Outcome> {
        self.chain("or", true, Self::all)
    }

    fn all(&mut self) -> Option<Outcome> {
        self.chain("and", false, Self::atom)
    }

    fn atom(&mut self) -> Option<Outcome> {
        if self.peek() == Some("(") {
            self.index += 1;
            let nested = self.any();
            return if self.next() == Some(")") {
                nested
            } else {
                None
            };
        }
        let left = self.next();
        let mut op = self.next();
        if op == Some("not") && self.peek() == Some("in") {
            self.index += 1;
            op = Some("not in");
        }
        let right = self.next();
        let (left, op, right) = (left?, op?, right?);
        const OPERATORS: [&str; 10] = [
            "not in", "in", "===", "~=", "==", "!=", "<=", ">=", "<", ">",
        ];
        if !OPERATORS.contains(&op) || ![left, right].iter().all(|v| quoted(v) || known_key(v)) {
            return None;
        }
        Some(self.compare(left, op, right))
    }

    fn value(&self, token: &'a str) -> Option<&'a str> {
        if quoted(token) {
            Some(&token[1..token.len() - 1])
        } else {
            self.environment.get(token).map(String::as_str)
        }
    }

    fn compare(&self, left: &'a str, op: &str, right: &'a str) -> Outcome {
        if left == "extra" || right == "extra" {
            return None;
        }
        let (a, b) = (self.value(left)?, self.value(right)?);
        if op == "in" || op == "not in" {
            return Some(b.contains(a) == (op == "in"));
        }
        if VERSION_KEYS.contains(&left) || VERSION_KEYS.contains(&right) {
            pep440_prerelease(a).ok()?;
            return pep440_matches(a, &format!("{op}{b}")).ok();
        }
        (op == "==" || op == "!=").then(|| (a == b) == (op == "=="))
    }
}

pub fn python_marker(marker: &str, environment: &IndexMap<String, String>) -> Option<bool> {
    static TOKEN: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"^("[^"\\]*"|'[^'\\]*'|===|~=|==|!=|<=|>=|[<>()]|[a-z_][a-z_0-9]*)"#)
            .expect("a constant pattern")
    });
    let input = js_trim(marker);
    if input.encode_utf16().count() > 1024 {
        return None;
    }
    let mut tokens = Vec::new();
    let mut rest = input;
    while !rest.is_empty() {
        let token = TOKEN.find(rest.trim_start_matches(js_space))?;
        tokens.push(token.as_str());
        rest = &rest.trim_start_matches(js_space)[token.end()..];
    }
    let mut parser = Parser {
        tokens,
        index: 0,
        environment,
    };
    let outcome = parser.any();
    if parser.index == parser.tokens.len() {
        outcome.flatten()
    } else {
        None
    }
}
