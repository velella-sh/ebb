//! Ported from `src/purl.ts`. Also holds the JavaScript string behavior the identifier modules share.

use crate::errors::{EbbError, EbbErrorCode};
use indexmap::IndexMap;
use serde::Serialize;
use std::cmp::Ordering;

/// Field order is the order TypeScript serializes.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct PackageUrl {
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub namespace: Option<String>,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub qualifiers: Option<IndexMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subpath: Option<String>,
}

fn purl_error(message: String) -> EbbError {
    EbbError::plain(EbbErrorCode::InvalidPurl, message)
}

/// The characters JavaScript's `\s` and `trim` treat as whitespace.
pub(crate) fn js_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

pub(crate) fn js_trim(value: &str) -> &str {
    value.trim_matches(js_space)
}

/// `left < right` on UTF-16 code units, as JavaScript compares strings.
pub(crate) fn js_cmp(left: &str, right: &str) -> Ordering {
    left.encode_utf16().cmp(right.encode_utf16())
}

/// `decodeURIComponent`: `None` where JavaScript throws `URIError`.
pub(crate) fn decode_uri_component(value: &str) -> Option<String> {
    let mut bytes = value.bytes();
    let mut out = Vec::with_capacity(value.len());
    while let Some(byte) = bytes.next() {
        if byte != b'%' {
            out.push(byte);
            continue;
        }
        let high = (bytes.next()? as char).to_digit(16)?;
        let low = (bytes.next()? as char).to_digit(16)?;
        out.push((high * 16 + low) as u8);
    }
    String::from_utf8(out).ok()
}

/// ICU root order of printable ASCII, as `localeCompare` sorts it; letters differ by case only at the second level.
const COLLATION: &str = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789aAbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZ";

/// `left.localeCompare(right)`.
/// shortcut: exact for printable ASCII only; other characters sort after it by code point. Add `icu` (a crate
/// approval) if a registry key ever needs more.
pub(crate) fn locale_compare(left: &str, right: &str) -> Ordering {
    let primary = |c: char| match COLLATION.find(c.to_ascii_lowercase()) {
        Some(index) => index as u32,
        None => 0x100 + c as u32,
    };
    left.chars()
        .map(primary)
        .cmp(right.chars().map(primary))
        .then_with(|| {
            let upper = |c: char| c.is_ascii_uppercase();
            left.chars().map(upper).cmp(right.chars().map(upper))
        })
}

fn valid_type(value: &str) -> bool {
    value.starts_with(|c: char| c.is_ascii_lowercase())
        && value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || ".+-".contains(c))
}

fn valid_qualifier_key(value: &str) -> bool {
    value.starts_with(|c: char| c.is_ascii_lowercase())
        && value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "._-".contains(c))
}

fn decode(segment: &str) -> Result<String, EbbError> {
    decode_uri_component(segment)
        .ok_or_else(|| purl_error(format!("Invalid percent-encoding in \"{segment}\".")))
}

fn encode(segment: &str) -> String {
    let mut result = String::with_capacity(segment.len());
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || b"._~:-".contains(&byte) {
            result.push(byte as char);
        } else {
            result.push_str(&format!("%{byte:02X}"));
        }
    }
    result
}

#[derive(Default)]
struct TypeRule {
    lowercase_namespace: bool,
    lowercase_name: bool,
    lowercase_version: bool,
    uppercase_namespace: bool,
    namespace_required: bool,
    namespace_prohibited: bool,
    /// Repository path: the first segment is the namespace and the name may contain `/`.
    git_path: bool,
}

fn type_rule(kind: &str) -> TypeRule {
    let d = TypeRule::default;
    let lower_both = || TypeRule {
        lowercase_namespace: true,
        lowercase_name: true,
        ..d()
    };
    let distro = || TypeRule {
        lowercase_namespace: true,
        namespace_required: true,
        ..d()
    };
    let flat_lower = || TypeRule {
        lowercase_name: true,
        namespace_prohibited: true,
        ..d()
    };
    match kind {
        "bitbucket" | "github" => TypeRule {
            namespace_required: true,
            ..lower_both()
        },
        "git" => TypeRule {
            namespace_required: true,
            git_path: true,
            ..lower_both()
        },
        "brew" | "composer" | "docker" | "golang" | "npm" => lower_both(),
        "chrome-extension" | "otp" => flat_lower(),
        "apk" | "deb" | "rpm" => distro(),
        "cpan" => TypeRule {
            uppercase_namespace: true,
            ..d()
        },
        "huggingface" => TypeRule {
            lowercase_version: true,
            namespace_required: true,
            ..d()
        },
        "julia" | "mlflow" | "pypi" | "vcpkg" => TypeRule {
            namespace_prohibited: true,
            ..d()
        },
        "pub" => TypeRule {
            lowercase_name: true,
            ..d()
        },
        "swift" | "vscode-extension" => TypeRule {
            namespace_required: true,
            ..d()
        },
        _ => d(),
    }
}

/// Qualifiers that describe the deployment context of a component build.
pub const SUPPORT_CONTEXT_QUALIFIER_KEYS: [&str; 9] = [
    "distribution",
    "release",
    "stream",
    "provider",
    "plan",
    "build",
    "repository",
    "architecture",
    "entitlement",
];

/// Support-context qualifiers present on a parsed PURL.
pub fn support_context_qualifiers(purl: &PackageUrl) -> Option<IndexMap<String, String>> {
    let entries: IndexMap<String, String> = purl
        .qualifiers
        .iter()
        .flatten()
        .filter(|(key, _)| SUPPORT_CONTEXT_QUALIFIER_KEYS.contains(&key.as_str()))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    (!entries.is_empty()).then_some(entries)
}

fn normalize(purl: &PackageUrl) -> Result<PackageUrl, EbbError> {
    let kind = purl.kind.to_lowercase();
    let rule = type_rule(&kind);
    let qualifiers = canonical_qualifiers(purl.qualifiers.as_ref())?;

    let mut namespace = purl.namespace.clone().filter(|value| !value.is_empty());
    let mut name = purl.name.clone();
    let mut version = purl.version.clone();

    if rule.lowercase_namespace {
        namespace = namespace.map(|value| value.to_lowercase());
    }
    if rule.uppercase_namespace {
        namespace = namespace.map(|value| value.to_uppercase());
    }
    if rule.lowercase_name {
        name = name.to_lowercase();
    }
    if kind == "mlflow" {
        let repository = qualifiers
            .as_ref()
            .and_then(|map| map.get("repository_url"))
            .map(|url| url.to_lowercase())
            .unwrap_or_default();
        // Databricks model names are case-insensitive; Azure ML keeps the given case.
        if repository.contains("databricks") {
            name = name.to_lowercase();
        }
    }
    if kind == "pypi" {
        name = name.to_lowercase().replace('_', "-");
    }
    if rule.lowercase_version {
        version = version.map(|value| value.to_lowercase());
    }

    if rule.namespace_required && namespace.is_none() {
        return Err(purl_error(format!(
            "PURL type \"{kind}\" requires a namespace."
        )));
    }
    if rule.namespace_prohibited && namespace.is_some() {
        return Err(purl_error(format!(
            "PURL type \"{kind}\" must not have a namespace."
        )));
    }
    let name_ok = match kind.as_str() {
        "chrome-extension" => name.len() == 32 && name.bytes().all(|b| (b'a'..=b'p').contains(&b)),
        // /^(?!.*::).+/: `.` stops at a line terminator.
        "cpan" => {
            let line = name
                .split(['\n', '\r', '\u{2028}', '\u{2029}'])
                .next()
                .unwrap_or_default();
            !line.is_empty() && !line.contains("::")
        }
        _ => true,
    };
    if !name_ok {
        return Err(purl_error(format!(
            "Invalid PURL name \"{name}\" for type \"{kind}\"."
        )));
    }
    if kind == "chrome-extension"
        && let Some(version) = &version
    {
        let parts: Vec<&str> = version.split('.').collect();
        if parts.len() > 4
            || !parts
                .iter()
                .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
        {
            return Err(purl_error(format!(
                "Invalid PURL version \"{version}\" for type \"{kind}\"."
            )));
        }
    }
    if kind == "julia" && !qualifiers.as_ref().is_some_and(|q| q.contains_key("uuid")) {
        return Err(purl_error(format!(
            "PURL type \"{kind}\" requires qualifier \"uuid\"."
        )));
    }

    let subpath = normalize_subpath(purl.subpath.as_deref());
    Ok(PackageUrl {
        kind,
        namespace,
        name,
        version,
        qualifiers,
        subpath,
    })
}

fn canonical_qualifiers(
    qualifiers: Option<&IndexMap<String, String>>,
) -> Result<Option<IndexMap<String, String>>, EbbError> {
    let Some(qualifiers) = qualifiers else {
        return Ok(None);
    };
    let mut entries: IndexMap<String, String> = IndexMap::new();
    for (raw_key, value) in qualifiers {
        if value.is_empty() {
            continue;
        }
        let key = raw_key.to_lowercase();
        if !valid_qualifier_key(&key) {
            return Err(purl_error(format!("Invalid qualifier key \"{raw_key}\".")));
        }
        if entries.contains_key(&key) {
            return Err(purl_error(format!("Duplicate qualifier key \"{key}\".")));
        }
        entries.insert(key, value.clone());
    }
    entries.sort_by(|left, _, right, _| locale_compare(left, right));
    Ok((!entries.is_empty()).then_some(entries))
}

fn normalize_subpath(subpath: Option<&str>) -> Option<String> {
    let segments: Vec<&str> = subpath?
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != "." && *segment != "..")
        .collect();
    (!segments.is_empty()).then(|| segments.join("/"))
}

fn parse_subpath(raw: &str) -> Result<Option<String>, EbbError> {
    let mut segments = Vec::new();
    for part in raw.split('/') {
        if part.is_empty() {
            continue;
        }
        let segment = decode(part)?;
        if segment.is_empty() || segment == "." || segment == ".." {
            continue;
        }
        if segment.contains('/') {
            return Err(purl_error(format!("Invalid subpath segment \"{part}\".")));
        }
        segments.push(segment);
    }
    Ok((!segments.is_empty()).then(|| segments.join("/")))
}

fn parse_qualifiers(
    query: &str,
    value: &str,
    lowercase_keys: bool,
) -> Result<IndexMap<String, String>, EbbError> {
    let mut qualifiers = IndexMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let Some((raw_key, raw_value)) = pair.split_once('=') else {
            return Err(purl_error(format!(
                "Invalid qualifier \"{pair}\": missing \"=\" in {value}"
            )));
        };
        if raw_key.is_empty() {
            return Err(purl_error(format!(
                "Invalid qualifier \"{pair}\": missing key in {value}"
            )));
        }
        let qualifier = decode(raw_value)?;
        if qualifier.is_empty() {
            continue;
        }
        if !lowercase_keys && raw_key != raw_key.to_lowercase() {
            return Err(purl_error(format!(
                "Qualifier key \"{raw_key}\" must be lowercase in {value}"
            )));
        }
        let key = raw_key.to_lowercase();
        if !valid_qualifier_key(&key) {
            return Err(purl_error(format!("Invalid qualifier key \"{raw_key}\".")));
        }
        if qualifiers.contains_key(&key) {
            return Err(purl_error(format!(
                "Duplicate qualifier key \"{key}\" in {value}"
            )));
        }
        qualifiers.insert(key, qualifier);
    }
    Ok(qualifiers)
}

fn require_type_before_query(before: &str, value: &str) -> Result<(), EbbError> {
    if before.is_empty() {
        return Err(purl_error(format!("PURL is missing a type: {value}")));
    }
    if before.contains('/') {
        return Ok(());
    }
    let kind = before.to_lowercase();
    if !valid_type(&kind) {
        return Err(purl_error(format!("Invalid PURL type \"{kind}\".")));
    }
    Err(purl_error(format!("PURL is missing a name: {value}")))
}

fn split_type_and_path<'a>(rest: &'a str, value: &str) -> Result<(String, &'a str), EbbError> {
    let had_leading_slash = rest.starts_with('/');
    let rest = rest.trim_start_matches('/');
    let Some((raw_kind, path)) = rest.split_once('/') else {
        let part = if rest.is_empty() || had_leading_slash {
            "type"
        } else {
            "name"
        };
        return Err(purl_error(format!("PURL is missing a {part}: {value}")));
    };
    let kind = raw_kind.to_lowercase();
    if !valid_type(&kind) {
        return Err(purl_error(format!("Invalid PURL type \"{kind}\".")));
    }
    Ok((kind, path.trim_end_matches('/')))
}

fn split_name(rest: &str, value: &str, kind: &str) -> Result<(String, Option<String>), EbbError> {
    let missing = || purl_error(format!("PURL is missing a name: {value}"));
    if rest.is_empty() || rest.ends_with('/') {
        return Err(missing());
    }
    let mut segments = rest
        .split('/')
        .filter(|segment| !segment.is_empty())
        .map(decode)
        .collect::<Result<Vec<_>, _>>()?;
    if segments.is_empty() {
        return Err(missing());
    }
    if type_rule(kind).git_path {
        let namespace = segments.remove(0);
        let name = segments.join("/");
        if namespace.is_empty() || name.is_empty() {
            return Err(missing());
        }
        return Ok((name, Some(namespace)));
    }
    let name = segments
        .pop()
        .filter(|name| !name.is_empty())
        .ok_or_else(missing)?;
    Ok((name, (!segments.is_empty()).then(|| segments.join("/"))))
}

fn parse_internal(value: &str, lowercase_keys: bool) -> Result<PackageUrl, EbbError> {
    let Some(mut body) = js_trim(value).strip_prefix("pkg:") else {
        return Err(purl_error(format!(
            "PURL must start with \"pkg:\": {value}"
        )));
    };
    let mut subpath = None;
    if let Some((rest, raw)) = body.rsplit_once('#') {
        subpath = parse_subpath(raw)?;
        body = rest;
    }
    let mut qualifiers = None;
    if let Some((before, query)) = body.split_once('?') {
        require_type_before_query(before, value)?;
        qualifiers = Some(parse_qualifiers(query, value, lowercase_keys)?);
        body = before;
    }
    let (kind, mut path) = split_type_and_path(body, value)?;
    let mut version = None;
    if let Some(at) = path.rfind('@')
        && !(at == 0 && path[1..].contains('/'))
    {
        version = Some(decode(&path[at + 1..])?);
        path = &path[..at];
    }
    let (name, namespace) = split_name(path, value, &kind)?;
    normalize(&PackageUrl {
        kind,
        namespace,
        name,
        version: version.filter(|version| !version.is_empty()),
        qualifiers,
        subpath,
    })
}

/// Qualifier keys must already be lowercase; [`normalize_purl`] applies the recommended remediation.
pub fn parse_purl(value: &str) -> Result<PackageUrl, EbbError> {
    parse_internal(value, false)
}

pub fn format_purl(purl: &PackageUrl) -> Result<String, EbbError> {
    let canonical = normalize(purl)?;
    if !valid_type(&canonical.kind) {
        return Err(purl_error(format!(
            "Invalid PURL type \"{}\".",
            canonical.kind
        )));
    }
    if canonical.name.is_empty() {
        return Err(purl_error("PURL name is required.".to_owned()));
    }
    let segments = |path: &str| {
        path.split('/')
            .filter(|segment| !segment.is_empty())
            .map(encode)
            .collect::<Vec<_>>()
            .join("/")
    };
    let mut result = format!("pkg:{}/", canonical.kind);
    if let Some(namespace) = &canonical.namespace {
        result += &segments(namespace);
        result.push('/');
    }
    result += &if type_rule(&canonical.kind).git_path {
        segments(&canonical.name)
    } else {
        encode(&canonical.name)
    };
    if let Some(version) = canonical.version.as_ref().filter(|v| !v.is_empty()) {
        result.push('@');
        result += &encode(version);
    }
    if let Some(qualifiers) = &canonical.qualifiers {
        let pairs: Vec<String> = qualifiers
            .iter()
            .map(|(key, value)| format!("{key}={}", encode(value)))
            .collect();
        result.push('?');
        result += &pairs.join("&");
    }
    if let Some(subpath) = &canonical.subpath {
        result.push('#');
        result += &segments(subpath);
    }
    Ok(result)
}

pub fn normalize_purl(value: &str) -> Result<String, EbbError> {
    format_purl(&parse_internal(value, true)?)
}

/// The PURL without version, qualifiers or subpath: the identity registry rules use.
pub fn identity_of(purl: &PackageUrl) -> Result<String, EbbError> {
    format_purl(&PackageUrl {
        kind: purl.kind.clone(),
        namespace: purl.namespace.clone(),
        name: purl.name.clone(),
        ..PackageUrl::default()
    })
}

/// [`identity_of`] for a PURL string.
pub fn purl_identity(value: &str) -> Result<String, EbbError> {
    identity_of(&parse_purl(value)?)
}
