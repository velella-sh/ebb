//! The JavaScript behavior the format modules print or parse with: `JSON.parse` (with V8's messages),
//! `JSON.stringify`, `URL`, `encodeURIComponent` and `localeCompare`.

use std::cmp::Ordering;
use std::fmt::Write as _;

use serde_json::{Map, Number, Value};

use crate::registry::{js_entries, js_number};

/// The deepest nesting accepted; V8 has no such bound, but recursion here must not overflow the stack.
const MAX_DEPTH: usize = 512;

/// A `SyntaxError` of `JSON.parse`. Positions count UTF-16 units.
#[derive(Debug)]
pub struct JsonError {
    pub message: String,
}

struct Parser<'a> {
    text: &'a [u16],
    at: usize,
    depth: usize,
}

/// `JSON.parse`. A lone surrogate becomes U+FFFD, which a Rust string cannot avoid.
pub fn parse(text: &str) -> Result<Value, JsonError> {
    // V8 words this one input on its own.
    if matches!(text, "undefined" | "NaN" | "Infinity" | "[object Object]") {
        return Err(JsonError {
            message: format!("\"{text}\" is not valid JSON"),
        });
    }
    let units: Vec<u16> = text.encode_utf16().collect();
    let mut parser = Parser {
        text: &units,
        at: 0,
        depth: 0,
    };
    let value = parser.value()?;
    parser.space();
    if parser.at < parser.text.len() {
        return Err(parser.fail(Some("Unexpected non-whitespace character after JSON")));
    }
    Ok(value)
}

impl Parser<'_> {
    fn space(&mut self) {
        while matches!(self.peek(), Some(0x20 | 0x09 | 0x0a | 0x0d)) {
            self.at += 1;
        }
    }

    fn peek(&self) -> Option<u16> {
        self.text.get(self.at).copied()
    }

    fn positioned(&self, message: &str) -> JsonError {
        let before = &self.text[..self.at.min(self.text.len())];
        let (mut line, mut column) = (1, 1);
        for (index, unit) in before.iter().enumerate() {
            match unit {
                0x0d if before.get(index + 1) == Some(&0x0a) => {}
                0x0a | 0x0d => (line, column) = (line + 1, 1),
                _ => column += 1,
            }
        }
        JsonError {
            message: format!(
                "{message} in JSON at position {} (line {line} column {column})",
                self.at
            ),
        }
    }

    /// The error for the token at the cursor, as V8's `ReportUnexpectedToken` words it.
    fn fail(&self, expected: Option<&str>) -> JsonError {
        let Some(unit) = self.peek() else {
            return match expected {
                Some(expected) if !expected.starts_with("Unexpected") => self.positioned(expected),
                _ => JsonError {
                    message: "Unexpected end of JSON input".to_owned(),
                },
            };
        };
        if let Some(expected) = expected {
            let message = self.positioned(expected).message;
            return JsonError {
                message: message.replace(
                    "Unexpected non-whitespace character after JSON in JSON",
                    "Unexpected non-whitespace character after JSON",
                ),
            };
        }
        if unit == u16::from(b'"') {
            return self.positioned("Unexpected string");
        }
        if unit == u16::from(b'-') || (0x30..=0x39).contains(&unit) {
            return self.positioned("Unexpected number");
        }
        let token = String::from_utf16_lossy(&self.text[self.at..=self.at]);
        let length = self.text.len();
        let cut = |from: usize, to: usize| String::from_utf16_lossy(&self.text[from..to]);
        let source = if length <= 20 {
            format!("\"{}\"", cut(0, length))
        } else if self.at < 10 {
            format!("\"{}\"...", cut(0, self.at + 10))
        } else if self.at >= length - 10 {
            format!("...\"{}\"", cut(self.at - 10, length))
        } else {
            format!("...\"{}\"...", cut(self.at - 10, self.at + 10))
        };
        JsonError {
            message: format!("Unexpected token '{token}', {source} is not valid JSON"),
        }
    }

    fn value(&mut self) -> Result<Value, JsonError> {
        self.space();
        match self.peek() {
            Some(0x22) => Ok(Value::String(self.string()?)),
            Some(0x7b) => self.nested(Self::object),
            Some(0x5b) => self.nested(Self::array),
            Some(unit) if unit == u16::from(b'-') || (0x30..=0x39).contains(&unit) => self.number(),
            Some(0x74) => self.literal("true", Value::Bool(true)),
            Some(0x66) => self.literal("false", Value::Bool(false)),
            Some(0x6e) => self.literal("null", Value::Null),
            _ => Err(self.fail(None)),
        }
    }

    fn nested(
        &mut self,
        read: fn(&mut Self) -> Result<Value, JsonError>,
    ) -> Result<Value, JsonError> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return Err(self.positioned("Too much nesting"));
        }
        let value = read(self)?;
        self.depth -= 1;
        Ok(value)
    }

    fn literal(&mut self, word: &str, value: Value) -> Result<Value, JsonError> {
        for expected in word.encode_utf16() {
            if self.peek() != Some(expected) {
                return Err(self.fail(None));
            }
            self.at += 1;
        }
        Ok(value)
    }

    fn object(&mut self) -> Result<Value, JsonError> {
        self.at += 1;
        let mut map = Map::new();
        self.space();
        if self.peek() == Some(0x7d) {
            self.at += 1;
            return Ok(Value::Object(map));
        }
        let mut expected = "Expected property name or '}'";
        loop {
            self.space();
            if self.peek() != Some(0x22) {
                return Err(self.fail(Some(expected)));
            }
            let key = self.string()?;
            self.space();
            if self.peek() != Some(u16::from(b':')) {
                return Err(self.fail(Some("Expected ':' after property name")));
            }
            self.at += 1;
            let value = self.value()?;
            map.insert(key, value);
            self.space();
            match self.peek() {
                Some(0x2c) => self.at += 1,
                Some(0x7d) => break,
                _ => return Err(self.fail(Some("Expected ',' or '}' after property value"))),
            }
            expected = "Expected double-quoted property name";
        }
        self.at += 1;
        // JavaScript puts array-index keys first.
        let ordered = js_entries(&map)
            .into_iter()
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect();
        Ok(Value::Object(ordered))
    }

    fn array(&mut self) -> Result<Value, JsonError> {
        self.at += 1;
        let mut items = Vec::new();
        self.space();
        if self.peek() == Some(0x5d) {
            self.at += 1;
            return Ok(Value::Array(items));
        }
        loop {
            items.push(self.value()?);
            self.space();
            match self.peek() {
                Some(0x2c) => self.at += 1,
                Some(0x5d) => break,
                _ => return Err(self.fail(Some("Expected ',' or ']' after array element"))),
            }
        }
        self.at += 1;
        Ok(Value::Array(items))
    }

    fn string(&mut self) -> Result<String, JsonError> {
        self.at += 1;
        let mut units = Vec::new();
        loop {
            let Some(unit) = self.peek() else {
                return Err(self.positioned("Unterminated string"));
            };
            match unit {
                0x22 => break,
                0x00..=0x1f => {
                    return Err(self.positioned("Bad control character in string literal"));
                }
                0x5c => {
                    self.at += 1;
                    let Some(escape) = self.peek() else {
                        return Err(self.fail(None));
                    };
                    units.push(match char::from_u32(u32::from(escape)) {
                        Some(c @ ('"' | '\\' | '/')) => c as u16,
                        Some('b') => 8,
                        Some('f') => 12,
                        Some('n') => 10,
                        Some('r') => 13,
                        Some('t') => 9,
                        Some('u') => {
                            let mut code = 0;
                            for _ in 0..4 {
                                self.at += 1;
                                let digit = self
                                    .peek()
                                    .and_then(|u| char::from_u32(u32::from(u)))
                                    .and_then(|c| c.to_digit(16));
                                let Some(digit) = digit else {
                                    return Err(self.positioned("Bad Unicode escape"));
                                };
                                code = code * 16 + digit as u16;
                            }
                            code
                        }
                        // V8 reports a character beyond Latin-1 as an illegal token.
                        _ if escape > 0xff => return Err(self.fail(None)),
                        _ => return Err(self.positioned("Bad escaped character")),
                    });
                }
                _ => units.push(unit),
            }
            self.at += 1;
        }
        self.at += 1;
        Ok(String::from_utf16_lossy(&units))
    }

    fn digits(&mut self) -> usize {
        let start = self.at;
        while matches!(self.peek(), Some(0x30..=0x39)) {
            self.at += 1;
        }
        self.at - start
    }

    fn number(&mut self) -> Result<Value, JsonError> {
        let start = self.at;
        if self.peek() == Some(u16::from(b'-')) {
            self.at += 1;
        }
        if self.peek() == Some(0x30) {
            self.at += 1;
            if matches!(self.peek(), Some(0x30..=0x39)) {
                return Err(self.fail(None));
            }
        } else if self.digits() == 0 {
            return Err(self.positioned("No number after minus sign"));
        }
        if self.peek() == Some(u16::from(b'.')) {
            self.at += 1;
            if self.digits() == 0 {
                return Err(self.positioned("Unterminated fractional number"));
            }
        }
        if matches!(self.peek(), Some(0x65 | 0x45)) {
            self.at += 1;
            if matches!(self.peek(), Some(0x2b | 0x2d)) {
                self.at += 1;
            }
            if self.digits() == 0 {
                return Err(self.positioned("Exponent part is missing a number"));
            }
        }
        let text = String::from_utf16_lossy(&self.text[start..self.at]);
        Ok(number(text.parse().unwrap_or(f64::NAN)))
    }
}

/// A JavaScript number as a JSON value: integers are written without a fraction, `Infinity` is `null`.
pub fn number(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_992.0 {
        return Value::from(value as i64);
    }
    Number::from_f64(value).map_or(Value::Null, Value::Number)
}

/// `JSON.stringify(value)`, or with an indentation of `indent` spaces when it is not zero.
pub fn stringify(value: &Value, indent: usize) -> String {
    let mut out = String::new();
    write(&mut out, value, indent, 0);
    out
}

fn quote(out: &mut String, text: &str) {
    out.push_str(&serde_json::to_string(text).expect("a string serializes"));
}

fn write(out: &mut String, value: &Value, indent: usize, level: usize) {
    let line = |out: &mut String, level: usize| {
        if indent > 0 {
            out.push('\n');
            out.extend(std::iter::repeat_n(' ', indent * level));
        }
    };
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(flag) => out.push_str(if *flag { "true" } else { "false" }),
        Value::Number(number) => {
            out.push_str(&js_number(number.as_f64().unwrap_or(f64::NAN)));
        }
        Value::String(text) => quote(out, text),
        Value::Array(items) => {
            out.push('[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                line(out, level + 1);
                write(out, item, indent, level + 1);
            }
            if !items.is_empty() {
                line(out, level);
            }
            out.push(']');
        }
        Value::Object(fields) => {
            out.push('{');
            for (index, (key, item)) in js_entries(fields).into_iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                line(out, level + 1);
                quote(out, key);
                out.push_str(if indent > 0 { ": " } else { ":" });
                write(out, item, indent, level + 1);
            }
            if !fields.is_empty() {
                line(out, level);
            }
            out.push('}');
        }
    }
}

/// `encodeURIComponent`.
pub fn encode_uri_component(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(char::from(byte));
        } else {
            write!(out, "%{byte:02X}").expect("a string");
        }
    }
    out
}

fn decode_percent(text: &str) -> Vec<u8> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let hex = |i: usize| bytes.get(i).and_then(|b| char::from(*b).to_digit(16));
        if bytes[at] == b'%'
            && let (Some(high), Some(low)) = (hex(at + 1), hex(at + 2))
        {
            out.push((high * 16 + low) as u8);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    out
}

/// The parts of a parsed URL this package reads.
#[derive(Debug)]
pub struct Url {
    pub protocol: String,
    pub username: String,
    pub password: String,
    /// `host:port`, with the default port left out.
    pub host: String,
    pub path: String,
    pub query: String,
    pub fragment: String,
    /// Whether the URL has a `//authority` part.
    authority: bool,
}

impl Url {
    pub fn href(&self) -> String {
        let mut out = self.protocol.clone();
        if self.authority {
            out.push_str("//");
            if !self.username.is_empty() || !self.password.is_empty() {
                out.push_str(&self.username);
                if !self.password.is_empty() {
                    out.push(':');
                    out.push_str(&self.password);
                }
                out.push('@');
            }
            out.push_str(&self.host);
        }
        out + &self.path + &self.query + &self.fragment
    }
}

fn percent_encode(text: &str, extra: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        if byte <= 0x20 || byte >= 0x7f || extra.as_bytes().contains(&byte) {
            write!(out, "%{byte:02X}").expect("a string");
        } else {
            out.push(char::from(byte));
        }
    }
    out
}

fn normalize_path(path: &str) -> String {
    let mut segments: Vec<&str> = Vec::new();
    let parts: Vec<&str> = path.split('/').skip(1).collect();
    for (index, part) in parts.iter().enumerate() {
        let last = index + 1 == parts.len();
        match part.to_ascii_lowercase().as_str() {
            "." | "%2e" => {}
            ".." | ".%2e" | "%2e." | "%2e%2e" => {
                segments.pop();
            }
            _ => {
                segments.push(part);
                continue;
            }
        }
        if last {
            segments.push("");
        }
    }
    format!("/{}", segments.join("/"))
}

/// RFC 3492, for one label.
fn punycode(label: &str) -> Option<String> {
    let input: Vec<u32> = label.chars().map(u32::from).collect();
    let mut out: String = label.chars().filter(char::is_ascii).collect();
    let basic = out.len() as u32;
    if basic > 0 {
        out.push('-');
    }
    let (mut n, mut delta, mut bias, mut done) = (128_u32, 0_u32, 72_u32, basic);
    let digit = |d: u32| char::from(b"abcdefghijklmnopqrstuvwxyz0123456789"[d as usize]);
    while (done as usize) < input.len() {
        let next = input.iter().copied().filter(|c| *c >= n).min()?;
        delta = delta.checked_add((next - n).checked_mul(done + 1)?)?;
        n = next;
        for &c in &input {
            if c < n {
                delta = delta.checked_add(1)?;
            }
            if c != n {
                continue;
            }
            let mut q = delta;
            let mut k = 36_u32;
            loop {
                let t = k.saturating_sub(bias).clamp(1, 26);
                if q < t {
                    break;
                }
                out.push(digit(t + (q - t) % (36 - t)));
                q = (q - t) / (36 - t);
                k += 36;
            }
            out.push(digit(q));
            let mut adapted = delta / if done == basic { 700 } else { 2 };
            adapted += adapted / (done + 1);
            let mut k = 0;
            while adapted > 455 {
                adapted /= 35;
                k += 36;
            }
            bias = k + 36 * adapted / (adapted + 38);
            delta = 0;
            done += 1;
        }
        delta = delta.checked_add(1)?;
        n += 1;
    }
    Some(format!("xn--{out}"))
}

/// A lowercased host with its non-ASCII labels in punycode.
fn punycode_host(host: &str) -> Option<String> {
    // Longer than DNS allows is refused before the quadratic encoder sees it.
    if !host.is_ascii() && host.len() > 1024 {
        return None;
    }
    let labels: Option<Vec<String>> = host
        .split('.')
        .map(|label| {
            if label.is_ascii() {
                Some(label.to_owned())
            } else {
                punycode(label)
            }
        })
        .collect();
    Some(labels?.join("."))
}

/// `new URL(text)`, `None` where it throws. No base URL.
// shortcut: no IDNA mapping or validity rules beyond lowercasing, and IPv4 numbers are not rewritten.
pub fn url(text: &str) -> Option<Url> {
    let text: String = text
        .trim_matches(|c: char| c <= ' ')
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .collect();
    let (scheme, rest) = text.split_once(':')?;
    if !scheme.starts_with(|c: char| c.is_ascii_alphabetic())
        || !scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
    {
        return None;
    }
    let scheme = scheme.to_ascii_lowercase();
    let default_port = match scheme.as_str() {
        "http" | "ws" => Some(80),
        "https" | "wss" => Some(443),
        "ftp" => Some(21),
        _ => None,
    };
    let special = default_port.is_some() || scheme == "file";
    let (rest, fragment) = rest.split_at(rest.find('#').unwrap_or(rest.len()));
    let (rest, query) = rest.split_at(rest.find('?').unwrap_or(rest.len()));
    let rest = if special {
        rest.replace('\\', "/")
    } else {
        rest.to_owned()
    };
    let mut parsed = Url {
        protocol: format!("{scheme}:"),
        username: String::new(),
        password: String::new(),
        host: String::new(),
        path: String::new(),
        query: if query.len() > 1 {
            percent_encode(query, if special { "\"<>'" } else { "\"<>" })
        } else {
            String::new()
        },
        fragment: if fragment.len() > 1 {
            percent_encode(fragment, "\"<>`")
        } else {
            String::new()
        },
        authority: false,
    };
    let authority = if special && scheme != "file" {
        Some(rest.trim_start_matches('/'))
    } else {
        rest.strip_prefix("//")
    };
    let Some(authority) = authority else {
        parsed.path = if rest.starts_with('/') {
            normalize_path(&percent_encode(&rest, "\"<>`{}"))
        } else {
            percent_encode(&rest, "").replace("%20", " ")
        };
        return Some(parsed);
    };
    parsed.authority = true;
    let (authority, path) = authority.split_at(authority.find('/').unwrap_or(authority.len()));
    // A `file` URL takes no credentials.
    if scheme == "file" && authority.contains('@') {
        return None;
    }
    let host = match authority.rsplit_once('@') {
        Some((credentials, host)) => {
            let (user, password) = credentials.split_once(':').unwrap_or((credentials, ""));
            parsed.username = percent_encode(user, "\"<>`{}/:;=@[\\]^|");
            parsed.password = percent_encode(password, "\"<>`{}/:;=@[\\]^|");
            if host.is_empty() {
                return None;
            }
            host
        }
        None => authority,
    };
    let (name, port) = match host.rfind(':') {
        Some(colon) if !host[colon..].contains(']') => (&host[..colon], &host[colon + 1..]),
        _ => (host, ""),
    };
    // A `file` URL takes no port, not even an empty one.
    if !port.bytes().all(|b| b.is_ascii_digit()) || scheme == "file" && name != host {
        return None;
    }
    let port = match port {
        "" => None,
        port => Some(port.parse::<u16>().ok()?),
    };
    // Brackets hold an IPv6 address and nothing else, in every scheme.
    if name.starts_with('[') {
        let inner = name.strip_prefix('[')?.strip_suffix(']')?;
        inner.parse::<std::net::Ipv6Addr>().ok()?;
    }
    let name = if special {
        let name = String::from_utf8(decode_percent(name)).ok()?.to_lowercase();
        let forbidden = |c: char| c <= ' ' || "#%/:<>?@[\\]^|\u{7f}".contains(c);
        if !name.starts_with('[') && name.chars().any(forbidden) {
            return None;
        }
        punycode_host(&name)?
    } else {
        if name.chars().any(|c| " #/:<>?@[\\]^|".contains(c)) && !name.starts_with('[') {
            return None;
        }
        percent_encode(name, "")
    };
    // Only an authority with nothing in it may lack a host.
    let needs_host = special && scheme != "file" || port.is_some() || authority.contains('@');
    if name.is_empty() && needs_host {
        return None;
    }
    parsed.host = match port.filter(|port| Some(*port) != default_port) {
        Some(port) => format!("{name}:{port}"),
        None => name,
    };
    let path = percent_encode(path, "\"<>`{}");
    parsed.path = if path.is_empty() {
        if special { "/".to_owned() } else { path }
    } else {
        normalize_path(&path)
    };
    Some(parsed)
}

/// ICU's root order of the ASCII punctuation, then digits, then letters.
const COLLATION: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789abcdefghijklmnopqrstuvwxyz";

/// `left.localeCompare(right)` for ASCII text.
// shortcut: characters outside ASCII order by code point, after the letters; a full collator is a crate.
pub fn locale_compare(left: &str, right: &str) -> Ordering {
    let primary = |text: &str| -> Vec<u32> {
        text.chars()
            .map(|c| match c {
                '\t' | '\n' | '\r' => c as u32,
                ' ' => 32,
                _ => COLLATION
                    .find(c.to_ascii_lowercase())
                    .map_or(1000 + c as u32, |at| 100 + at as u32),
            })
            .collect()
    };
    let case = |text: &str| -> Vec<bool> { text.chars().map(|c| c.is_ascii_uppercase()).collect() };
    primary(left)
        .cmp(&primary(right))
        .then_with(|| case(left).cmp(&case(right)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_numbers_and_keys_as_javascript() {
        let value =
            parse(r#"{"b":1.0,"2":-0,"1":1e400,"c":1e21,"d":12345678901234567890}"#).unwrap();
        assert_eq!(
            stringify(&value, 0),
            r#"{"1":null,"2":0,"b":1,"c":1e+21,"d":12345678901234567000}"#
        );
    }

    #[test]
    fn refuses_deep_nesting() {
        assert!(parse(&"[".repeat(100_000)).is_err());
    }
}
