//! Ported from `src/sbom/document.ts`.

use serde_json::{Map, Value};

use crate::errors::{EbbError, EbbErrorCode};
use crate::validate::js;

pub const PROFILE_PREFIX: &str = "ebb:lifecycle:";

/// Name of the CycloneDX property and the `profile` member of the SPDX statements that carry a prediction.
pub const PREDICTION_PROFILE: &str = "ebb:lifecycle:prediction";

pub type JsonRecord = Map<String, Value>;

fn invalid(name: &str) -> EbbError {
    EbbError::new(
        EbbErrorCode::DataUnavailable,
        format!("Invalid SBOM {name}: expected objects."),
    )
}

pub fn records<'a>(value: Option<&'a Value>, name: &str) -> Result<Vec<&'a Value>, EbbError> {
    match value {
        None => Ok(Vec::new()),
        Some(Value::Array(items)) if items.iter().all(Value::is_object) => {
            Ok(items.iter().collect())
        }
        Some(_) => Err(invalid(name)),
    }
}

pub fn spdx_has_type(node: &Value, kind: &str) -> bool {
    match node.get("type") {
        Some(Value::Array(types)) => types.iter().any(|item| item == kind),
        found => found.is_some_and(|item| item == kind),
    }
}

pub fn json_ld_records<'a>(
    value: Option<&'a Value>,
    key: &str,
) -> Result<Vec<&'a Value>, EbbError> {
    match value {
        Some(value) if value.is_object() => Ok(vec![value]),
        value => records(value, key),
    }
}

/// The declared Package URL and version of an SPDX package, with the JSON path of each.
pub struct SpdxIdentity<'a> {
    pub purl: Option<&'a Value>,
    pub purl_path: Vec<String>,
    pub version: Option<&'a Value>,
    pub version_path: &'static str,
}

fn path(parts: &[&str]) -> Vec<String> {
    parts.iter().map(|part| (*part).to_owned()).collect()
}

pub fn spdx_package_identity(pkg: &Value, spdx3: bool) -> Result<SpdxIdentity<'_>, EbbError> {
    let mut purl = pkg.get("software_packageUrl");
    let mut purl_path = path(&["software_packageUrl"]);
    if spdx3 && purl.is_none() {
        let identifiers = json_ld_records(pkg.get("externalIdentifier"), "externalIdentifier")?;
        let index = identifiers
            .iter()
            .position(|id| id["externalIdentifierType"] == "packageUrl");
        purl = index.and_then(|at| identifiers[at].get("identifier"));
        purl_path = path(&["externalIdentifier"]);
        if pkg["externalIdentifier"].is_array() {
            purl_path.push(index.map_or_else(|| "-1".to_owned(), |at| at.to_string()));
        }
        purl_path.push("identifier".to_owned());
    } else if !spdx3 {
        let refs = records(pkg.get("externalRefs"), "externalRefs")?;
        let index = refs.iter().position(|found| {
            found["referenceCategory"] == "PACKAGE-MANAGER" && found["referenceType"] == "purl"
        });
        purl = index.and_then(|at| refs[at].get("referenceLocator"));
        let at = index.map_or_else(|| "-1".to_owned(), |at| at.to_string());
        purl_path = path(&["externalRefs", &at, "referenceLocator"]);
    }
    let version_path = if spdx3 {
        "software_packageVersion"
    } else {
        "versionInfo"
    };
    Ok(SpdxIdentity {
        purl,
        purl_path,
        version: pkg.get(version_path),
        version_path,
    })
}

/// The JSON text of an SPDX annotation comment or statement carrying `prediction`.
pub fn prediction_statement(prediction: &Value) -> String {
    let statement = serde_json::json!({ "profile": PREDICTION_PROFILE, "prediction": prediction });
    js::stringify(&statement, 0)
}

pub fn is_prediction_statement(value: Option<&Value>) -> bool {
    value.and_then(Value::as_str).is_some_and(|text| {
        text.strip_prefix(r#"{"profile":""#)
            .and_then(|rest| rest.strip_prefix(PREDICTION_PROFILE))
            .is_some_and(|rest| rest.starts_with(r#"","#))
    })
}

fn is_prediction(value: &Value) -> bool {
    let end = &value["predictedEnd"];
    end.is_object()
        && ["purl", "line", "lineVers", "modelVersion", "dataVersion"]
            .iter()
            .all(|key| value[key].is_string())
        && ["date", "low", "high"]
            .iter()
            .all(|key| end[key].is_string())
        && value["evidence"].is_array()
}

fn parse(text: Option<&Value>) -> Option<Value> {
    js::parse(text?.as_str()?).ok()
}

/// Read a prediction from a CycloneDX `ebb:lifecycle:prediction` property value.
pub fn prediction_from_property(value: Option<&Value>) -> Option<Value> {
    parse(value).filter(is_prediction)
}

/// Read a prediction from an SPDX annotation comment or statement.
pub fn prediction_from_statement(value: Option<&Value>) -> Option<Value> {
    if !is_prediction_statement(value) {
        return None;
    }
    let found = parse(value)?.get_mut("prediction")?.take();
    Some(found).filter(is_prediction)
}
