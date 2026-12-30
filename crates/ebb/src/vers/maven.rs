//! Ported from `src/vers/maven.ts`: Maven 3.9 `ComparableVersion`.

use super::errors::vers_error;
use super::{VersionScheme, cmp_digits, sign};
use crate::errors::EbbError;
use crate::purl::{js_cmp, js_space};

const QUALIFIERS: [&str; 7] = ["alpha", "beta", "milestone", "rc", "snapshot", "", "sp"];
const RELEASE_INDEX: &str = "5";

enum Item {
    Int(String),
    Text(String),
    Combination(String, String),
    List(List),
}

struct List {
    items: Vec<Item>,
    /// True when this list holds a trailing ".X" qualifier, which keeps preceding zeros (2.0.a != 2-a).
    from_trailing_dot: bool,
}

fn qualifier(value: &str, followed_by_digit: bool) -> String {
    let mut value = value;
    if followed_by_digit {
        value = match value {
            "a" => "alpha",
            "b" => "beta",
            "m" => "milestone",
            other => other,
        };
    }
    match value {
        "ga" | "final" | "release" => "",
        "cr" => "rc",
        other => other,
    }
    .to_owned()
}

fn comparable(qualifier: &str) -> String {
    match QUALIFIERS.iter().position(|known| *known == qualifier) {
        Some(index) => index.to_string(),
        None => format!("{}-{qualifier}", QUALIFIERS.len()),
    }
}

fn compare_qualifiers(left: &str, right: &str) -> i32 {
    sign(js_cmp(&comparable(left), &comparable(right)))
}

impl Item {
    fn is_null(&self) -> bool {
        match self {
            Item::Int(value) => value.bytes().all(|b| b == b'0'),
            Item::Text(value) => comparable(value) == RELEASE_INDEX,
            Item::Combination(..) => false,
            Item::List(list) => list.items.is_empty(),
        }
    }

    fn compare_to_null(&self) -> i32 {
        match self {
            Item::Int(_) => i32::from(!self.is_null()),
            Item::Text(value) | Item::Combination(value, _) => {
                sign(js_cmp(&comparable(value), RELEASE_INDEX))
            }
            Item::List(list) => list
                .items
                .iter()
                .map(Item::compare_to_null)
                .find(|result| *result != 0)
                .unwrap_or(0),
        }
    }

    fn compare_to(&self, other: &Item) -> i32 {
        use Item::*;
        match (self, other) {
            (Int(a), Int(b)) => sign(cmp_digits(a, b)),
            (Int(_), _) => 1,
            (Text(_), Int(_) | List(_)) => -1,
            (Text(a), Text(b)) => compare_qualifiers(a, b),
            (Text(a), Combination(b, _)) => match compare_qualifiers(a, b) {
                0 => -1,
                result => result,
            },
            (Combination(..), Int(_) | List(_)) => -1,
            (Combination(a, _), Text(b)) => match compare_qualifiers(a, b) {
                0 => 1,
                result => result,
            },
            (Combination(a, x), Combination(b, y)) => match compare_qualifiers(a, b) {
                0 => sign(cmp_digits(x, y)),
                result => result,
            },
            (List(_), Int(_)) => -1,
            (List(_), Text(_) | Combination(..)) => 1,
            (List(a), List(b)) => {
                for index in 0..a.items.len().max(b.items.len()) {
                    let result = match (a.items.get(index), b.items.get(index)) {
                        (Some(left), Some(right)) => left.compare_to(right),
                        (Some(left), None) => left.compare_to_null(),
                        (None, Some(right)) => -right.compare_to_null(),
                        (None, None) => 0,
                    };
                    if result != 0 {
                        return result;
                    }
                }
                0
            }
        }
    }
}

impl List {
    fn normalize(&mut self) {
        for index in (0..self.items.len()).rev() {
            if !self.items[index].is_null() {
                continue;
            }
            let remove = index == self.items.len() - 1
                || match self.items.get(index + 1) {
                    Some(Item::Text(_)) => true,
                    Some(Item::List(next)) if !next.from_trailing_dot => matches!(
                        next.items.first(),
                        Some(Item::Combination(..) | Item::Text(_))
                    ),
                    _ => false,
                };
            if remove {
                self.items.remove(index);
            }
        }
    }
}

fn parse_item(is_combination: bool, is_digit: bool, buffer: &[char]) -> Item {
    let text: String = buffer.iter().collect();
    if is_combination {
        let joined = text.replace('-', "");
        let at = joined
            .find(|c: char| c.is_ascii_digit())
            .unwrap_or(joined.len());
        return Item::Combination(qualifier(&joined[..at], true), joined[at..].to_owned());
    }
    if is_digit {
        Item::Int(text)
    } else {
        Item::Text(qualifier(&text, false))
    }
}

/// Walks a lowercased version one character at a time, building nested lists the way ComparableVersion does.
/// Each open list is the last item of the one below it.
struct Scanner {
    version: Vec<char>,
    open: Vec<List>,
    is_digit: bool,
    is_combination: bool,
    start: usize,
}

impl Scanner {
    fn items(&mut self) -> &mut Vec<Item> {
        &mut self
            .open
            .last_mut()
            .expect("the root list stays open")
            .items
    }

    fn push(&mut self, from_trailing_dot: bool) {
        self.open.push(List {
            items: Vec::new(),
            from_trailing_dot,
        });
    }

    fn pending(&self, end: usize) -> Item {
        parse_item(
            self.is_combination,
            self.is_digit,
            &self.version[self.start..end],
        )
    }

    fn visit(&mut self, index: usize) {
        match self.version[index] {
            '.' => {
                let item = if index == self.start {
                    Item::Int("0".to_owned())
                } else {
                    self.pending(index)
                };
                self.items().push(item);
                self.is_combination = false;
                self.start = index + 1;
            }
            '-' => self.end_at_dash(index),
            c if c.is_ascii_digit() => {
                if !self.is_digit && index > self.start {
                    // X1
                    self.is_combination = true;
                    if !self.items().is_empty() {
                        self.push(false);
                    }
                }
                self.is_digit = true;
            }
            _ => {
                if self.is_digit && index > self.start {
                    let item =
                        parse_item(self.is_combination, true, &self.version[self.start..index]);
                    self.items().push(item);
                    self.start = index;
                    self.push(false);
                    self.is_combination = false;
                }
                self.is_digit = false;
            }
        }
    }

    fn end_at_dash(&mut self, index: usize) {
        if index == self.start {
            self.items().push(Item::Int("0".to_owned()));
        } else if !self.is_digit
            && self
                .version
                .get(index + 1)
                .is_some_and(char::is_ascii_digit)
        {
            // X-1 is treated as X1.
            self.is_combination = true;
            return;
        } else {
            let item = self.pending(index);
            self.items().push(item);
        }
        self.start = index + 1;
        if !self.items().is_empty() {
            self.push(false);
        }
        self.is_combination = false;
    }

    fn scan(mut self) -> Item {
        for index in 0..self.version.len() {
            self.visit(index);
        }
        if self.version.len() > self.start {
            // 1.0.0.X1 < 1.0.0-X2: treat .X as -X for any string qualifier X.
            if !self.is_digit && !self.items().is_empty() {
                let dot = self.start > 0 && self.version[self.start - 1] == '.';
                self.push(dot);
            }
            let item = self.pending(self.version.len());
            self.items().push(item);
        }
        loop {
            let mut list = self.open.pop().expect("the root list stays open");
            list.normalize();
            if self.open.is_empty() {
                return Item::List(list);
            }
            self.items().push(Item::List(list));
        }
    }
}

fn parse(input: &str) -> Result<Item, EbbError> {
    if input.is_empty() || input.chars().any(js_space) {
        return Err(vers_error(format!("Invalid Maven version \"{input}\".")));
    }
    let scanner = Scanner {
        version: input.to_lowercase().chars().collect(),
        open: vec![List {
            items: Vec::new(),
            from_trailing_dot: false,
        }],
        is_digit: false,
        is_combination: false,
        start: 0,
    };
    Ok(scanner.scan())
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    Ok(parse(left)?.compare_to(&parse(right)?))
}

/// Maven ComparableVersion ordering for Java and Kotlin artifacts.
pub const MAVEN_SCHEME: VersionScheme = VersionScheme {
    names: &["maven"],
    compare,
};
