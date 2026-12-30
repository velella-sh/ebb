//! Ported from `src/vers/apk.ts`: the tokenizer and comparison of apk-tools.

use super::VersionScheme;
use super::errors::vers_error;
use crate::errors::EbbError;
use crate::purl::js_trim;

/// In the order of TypeScript's numbers, which the last comparison uses.
#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Kind {
    Invalid,
    DigitOrZero,
    Digit,
    Letter,
    Suffix,
    SuffixNo,
    RevisionNo,
    End,
}

const PRE: [&[u8]; 4] = [b"alpha", b"beta", b"pre", b"rc"];
const POST: [&[u8]; 5] = [b"cvs", b"svn", b"git", b"hg", b"p"];

#[derive(Clone, Copy)]
struct Cursor<'a> {
    text: &'a [u8],
    at: usize,
    kind: Kind,
}

impl<'a> Cursor<'a> {
    fn new(value: &'a str) -> Self {
        Self {
            text: js_trim(value).as_bytes(),
            at: 0,
            kind: Kind::Digit,
        }
    }

    fn char_at(&self, at: usize) -> u8 {
        self.text.get(at).copied().unwrap_or(0)
    }

    fn number(&mut self) -> f64 {
        let mut value = 0.0;
        while self.char_at(self.at).is_ascii_digit() {
            value = value * 10.0 + f64::from(self.text[self.at] - b'0');
            self.at += 1;
        }
        value
    }

    /// Reads the token of the current kind and moves to the kind of the next one.
    fn token(&mut self) -> f64 {
        if self.at >= self.text.len() {
            self.kind = Kind::End;
            return 0.0;
        }
        let mut value = 0.0;
        let mut next = Kind::Invalid;
        let kind = self.kind;
        match kind {
            Kind::DigitOrZero if self.char_at(self.at) == b'0' => {
                let start = self.at;
                while self.char_at(self.at) == b'0' {
                    self.at += 1;
                }
                value = -((self.at - start) as f64);
                next = Kind::Digit;
            }
            Kind::DigitOrZero | Kind::Digit | Kind::SuffixNo | Kind::RevisionNo => {
                value = self.number();
            }
            Kind::Letter => {
                value = f64::from(self.text[self.at]);
                self.at += 1;
            }
            Kind::Suffix => {
                let rest = &self.text[self.at..];
                if let Some(index) = PRE.iter().position(|name| rest.starts_with(name)) {
                    value = index as f64 - PRE.len() as f64;
                    self.at += PRE[index].len();
                } else if let Some(index) = POST.iter().position(|name| rest.starts_with(name)) {
                    value = index as f64;
                    self.at += POST[index].len();
                } else {
                    self.kind = Kind::Invalid;
                    return -1.0;
                }
            }
            Kind::Invalid | Kind::End => {}
        }
        let start = self.at;
        if next == Kind::Invalid {
            let char = self.char_at(start);
            let numeric = matches!(kind, Kind::DigitOrZero | Kind::Digit);
            if start >= self.text.len() {
                next = Kind::End;
            } else if kind == Kind::Suffix && char.is_ascii_digit() {
                next = Kind::SuffixNo;
            } else if kind == Kind::RevisionNo {
                next = Kind::Invalid;
            } else if numeric && char == b'.' {
                self.at += 1;
                next = Kind::DigitOrZero;
            } else if numeric && char.is_ascii_lowercase() {
                next = Kind::Letter;
            } else if char == b'_' {
                self.at += 1;
                next = Kind::Suffix;
            } else if char == b'-' && self.char_at(start + 1) == b'r' {
                self.at += 2;
                next = Kind::RevisionNo;
            }
        } else if self.at >= self.text.len() {
            next = Kind::End;
        }
        self.kind = next;
        value
    }
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    let invalid = |original: &str| vers_error(format!("Invalid Alpine version \"{original}\"."));
    let mut a = Cursor::new(left);
    let mut b = Cursor::new(right);
    for (cursor, original) in [(&a, left), (&b, right)] {
        if !cursor.char_at(0).is_ascii_digit() {
            return Err(invalid(original));
        }
    }
    let (mut av, mut bv) = (0.0, 0.0);
    while a.kind == b.kind && a.kind != Kind::End && a.kind != Kind::Invalid && av == bv {
        av = a.token();
        bv = b.token();
    }
    if a.kind == Kind::Invalid {
        return Err(invalid(left));
    }
    if b.kind == Kind::Invalid {
        return Err(invalid(right));
    }
    if av < bv {
        return Ok(-1);
    }
    if av > bv {
        return Ok(1);
    }
    if a.kind == b.kind {
        return Ok(0);
    }
    // A pre-release suffix sorts before the end of the version.
    if a.kind == Kind::Suffix {
        if { a }.token() < 0.0 {
            return Ok(-1);
        }
    } else if b.kind == Kind::Suffix && { b }.token() < 0.0 {
        return Ok(1);
    }
    Ok(if a.kind > b.kind { -1 } else { 1 })
}

/// Alpine Linux package version ordering (`apk`).
pub const APK_SCHEME: VersionScheme = VersionScheme {
    names: &["apk"],
    compare,
};
