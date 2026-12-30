//! Ported from `src/support-statement.ts`: what a vendor says about the lines it supports (decision 0015).

use serde_json::{Map, Value, json};

use crate::errors::EbbError;
use crate::vers::{parse_vers, vers_contains};

#[derive(Debug)]
pub struct SupportStatement {
    /// VERS range of the lines the vendor calls supported. `None` when it names none.
    pub listed: Option<&'static str>,
    pub url: &'static str,
    pub accessed_at: &'static str,
}

const fn read(listed: Option<&'static str>, url: &'static str) -> SupportStatement {
    SupportStatement {
        listed,
        url,
        accessed_at: "2026-12-29",
    }
}

// Adobe's lifecycle policy says it does not apply to Magento Open Source, so no line is named.
const MAGENTO: SupportStatement = read(
    None,
    "https://www.adobe.com/content/dam/cc/en/legal/terms/enterprise/pdfs/Adobe-Commerce-Software-Lifecycle-Policy.pdf",
);

static STATEMENTS: [(&str, SupportStatement); 9] = [
    (
        "pkg:generic/ghc",
        read(
            Some("vers:semver/>=9.6.0|<9.15.0-0"),
            "https://gitlab.haskell.org/ghc/ghc/-/wikis/GHC-Status",
        ),
    ),
    (
        "pkg:chocolatey/unity",
        read(
            Some("vers:intdot/>=6000.3|<6000.4"),
            "https://unity.com/releases/unity-6/support",
        ),
    ),
    (
        "pkg:generic/unreal-engine",
        read(
            None,
            "https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-releases",
        ),
    ),
    (
        "pkg:generic/r",
        read(None, "https://developer.r-project.org/"),
    ),
    (
        "pkg:generic/zig",
        read(None, "https://ziglang.org/download/"),
    ),
    (
        "pkg:github/julialang/julia",
        read(
            Some("vers:semver/>=1.10.0|<1.11.0-0|>=1.13.0|<1.14.0-0"),
            "https://julialang.org/downloads/support/",
        ),
    ),
    (
        "pkg:github/wordpress/wordpress-develop",
        // The last major release. Move it, and the range of the 4.7 rule, with the next one.
        read(
            Some("vers:semver/>=7.2.0|<7.3.0-0"),
            "https://wordpress.org/documentation/article/supported-versions/",
        ),
    ),
    ("pkg:composer/magento/product-community-edition", MAGENTO),
    ("pkg:github/magento/magento2", MAGENTO),
];

pub fn support_statement(identity: &str) -> Option<&'static SupportStatement> {
    STATEMENTS
        .iter()
        .find(|(purl, _)| *purl == identity)
        .map(|(_, statement)| statement)
}

/// The result fields a statement adds to a version that no rule decided.
pub fn judge_statement(
    statement: Option<&SupportStatement>,
    status: &str,
    version: &str,
) -> Result<Map<String, Value>, EbbError> {
    let mut fields = Map::new();
    let Some(statement) = statement.filter(|_| status == "ok" || status == "no-data") else {
        return Ok(fields);
    };
    let listed = match statement.listed {
        Some(listed) => vers_contains(&parse_vers(listed)?, version)?,
        None => false,
    };
    if !listed {
        fields.insert("status".to_owned(), "no-data".into());
        fields.insert("reason".to_owned(), "support-not-stated".into());
    }
    fields.insert(
        "supportStatement".to_owned(),
        json!({ "url": statement.url, "accessedAt": statement.accessed_at }),
    );
    Ok(fields)
}
