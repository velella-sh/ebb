//! Ported from `src/validate/discover.ts`.

use std::path::{Component, Path, PathBuf};

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};
use serde_json::Value;

use super::declaration::{
    DeclarationError, declaration_issue, declaration_reference, declaration_structure,
    expand_declaration, manifest_component,
};
use super::issues::Issue;
use super::locations::{Source, SourceError, json_source, source_line};
use super::semantic::declaration_semantics;
use super::toml::toml_source;
use crate::errors::{EbbError, EbbErrorCode};

/// TypeScript builds a diagnostic by spreading different objects, so its key order varies.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KeyOrder {
    /// `id, pointer, message, file, line`: a declaration issue.
    Issue,
    /// `id, message, pointer, file, line`: a producer issue of the schema or the registry checks.
    MessageFirst,
    /// `id, pointer, file, line, message`: a syntax error.
    MessageLast,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Diagnostic {
    pub id: String,
    pub pointer: String,
    pub message: String,
    pub file: String,
    pub line: usize,
    pub order: KeyOrder,
}

impl Serialize for Diagnostic {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let keys = match self.order {
            KeyOrder::Issue => ["id", "pointer", "message", "file", "line"],
            KeyOrder::MessageFirst => ["id", "message", "pointer", "file", "line"],
            KeyOrder::MessageLast => ["id", "pointer", "file", "line", "message"],
        };
        let mut map = serializer.serialize_map(Some(keys.len()))?;
        for key in keys {
            match key {
                "id" => map.serialize_entry(key, &self.id)?,
                "pointer" => map.serialize_entry(key, &self.pointer)?,
                "message" => map.serialize_entry(key, &self.message)?,
                "file" => map.serialize_entry(key, &self.file)?,
                _ => map.serialize_entry(key, &self.line)?,
            }
        }
        map.end()
    }
}

pub fn locate(source: &Source, issue: Issue, prefix: &str) -> Diagnostic {
    let pointer = format!("{prefix}{}", issue.pointer);
    Diagnostic {
        line: source_line(&source.lines, &pointer),
        id: issue.id,
        message: issue.message,
        file: source.file.clone(),
        pointer,
        order: KeyOrder::Issue,
    }
}

/// `resolve(path)`: no `.` or `..` left, without touching the file system.
pub(crate) fn resolve(base: &Path, path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in base.join(path).components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            part => out.push(part),
        }
    }
    out
}

/// `path.relative(from, to)` for absolute paths, `.` when they are the same.
pub(crate) fn relative(from: &Path, to: &Path) -> String {
    let from: Vec<_> = from.components().collect();
    let to: Vec<_> = to.components().collect();
    let shared = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    let mut out = PathBuf::new();
    out.extend(std::iter::repeat_n("..", from.len() - shared));
    out.extend(&to[shared..]);
    let text = out.to_string_lossy().into_owned();
    if text.is_empty() {
        ".".to_owned()
    } else {
        text
    }
}

#[derive(Debug)]
pub enum ReadError {
    Source(SourceError),
    Other(EbbError),
}

pub fn read_source(path: &Path, cwd: &Path, optional: bool) -> Result<Option<Source>, ReadError> {
    let file = relative(cwd, path);
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if optional && error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(ReadError::Other(error.into())),
    };
    let text = String::from_utf8_lossy(&bytes);
    let source = if path
        .file_name()
        .is_some_and(|name| name == "pyproject.toml")
    {
        toml_source(&file, &text)
    } else {
        json_source(&file, &text)
    };
    source.map(Some).map_err(ReadError::Source)
}

struct Candidate {
    source: Source,
    prefix: &'static str,
    input: Value,
    component: Option<String>,
}

enum Failure {
    Declaration(Issue),
    Source(SourceError),
    Other(EbbError),
}

impl From<DeclarationError> for Failure {
    fn from(error: DeclarationError) -> Self {
        match error {
            DeclarationError::Issue(issue) => Self::Declaration(issue),
            DeclarationError::Other(error) => Self::Other(error),
        }
    }
}

impl From<ReadError> for Failure {
    fn from(error: ReadError) -> Self {
        match error {
            ReadError::Source(error) => Self::Source(error),
            ReadError::Other(error) => Self::Other(error),
        }
    }
}

fn manifest_name(path: &Path) -> &str {
    path.file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
}

fn read_manifest(source: &Source, path: &Path, cwd: &Path) -> Result<Option<Candidate>, Failure> {
    let npm = manifest_name(path) == "package.json";
    let manifest = &source.input;
    let input = if npm {
        manifest.get("lifecycle")
    } else {
        manifest.get("tool").and_then(|tool| tool.get("lifecycle"))
    };
    let Some(input) = input else {
        return Ok(None);
    };
    let name = if npm {
        manifest.get("name")
    } else {
        manifest
            .get("project")
            .and_then(|project| project.get("name"))
    };
    let component = manifest_component(if npm { "npm" } else { "pypi" }, name)?;
    if npm && let Some(reference) = input.as_str() {
        let reference = declaration_reference(reference)?;
        let parent = path.parent().unwrap_or(Path::new("/"));
        let unreadable = || {
            let message = format!("cannot read referenced JSON {reference}");
            Failure::Declaration(declaration_issue("05", "/lifecycle", &message))
        };
        let canonical = std::fs::canonicalize(parent.join(&reference)).map_err(|_| unreadable())?;
        let root = std::fs::canonicalize(parent).map_err(|_| unreadable())?;
        if !canonical.starts_with(&root) {
            return Err(Failure::Declaration(declaration_issue(
                "04",
                "/lifecycle",
                "referenced JSON must stay inside the package",
            )));
        }
        let referenced = match read_source(&canonical, cwd, false) {
            Ok(Some(found)) => found,
            Err(ReadError::Source(error)) => return Err(Failure::Source(error)),
            _ => return Err(unreadable()),
        };
        return Ok(Some(Candidate {
            prefix: "",
            input: referenced.input.clone(),
            source: referenced,
            component: Some(component),
        }));
    }
    let prefix = if npm { "/lifecycle" } else { "/tool/lifecycle" };
    Ok(Some(Candidate {
        prefix,
        input: expand_declaration(&component, input, prefix)?,
        source: source.clone(),
        component: Some(component),
    }))
}

/// The declarations of a file or project directory, and what is wrong with them.
pub fn discover(
    path: &Path,
    directory: bool,
    cwd: &Path,
    input: Option<&Source>,
) -> Result<(String, Vec<Diagnostic>), EbbError> {
    let root = relative(cwd, path);
    let paths: Vec<PathBuf> = if directory {
        ["lifecycle.json", "package.json", "pyproject.toml"]
            .iter()
            .map(|name| path.join(name))
            .collect()
    } else {
        vec![path.to_owned()]
    };
    let mut diagnostics = Vec::new();
    let mut selected: Option<(Value, String)> = None;

    for entry in &paths {
        let mut read: Option<Source> = None;
        let outcome = (|| -> Result<(), Failure> {
            read = match input {
                Some(source) => Some(source.clone()),
                None => read_source(entry, cwd, directory)?,
            };
            let Some(source) = &read else {
                return Ok(());
            };
            let candidate = if matches!(manifest_name(entry), "package.json" | "pyproject.toml") {
                read_manifest(source, entry, cwd)?
            } else {
                Some(Candidate {
                    source: source.clone(),
                    prefix: "",
                    input: source.input.clone(),
                    component: None,
                })
            };
            let Some(candidate) = candidate else {
                return Ok(());
            };
            let doc = candidate.input;
            let mut issues = declaration_structure(&doc);
            if issues.is_empty() {
                issues = declaration_semantics(&doc).map_err(Failure::Other)?;
            }
            if let Some(component) = &candidate.component
                && issues.is_empty()
                && doc["component"].as_str() != Some(component)
            {
                let message = format!("use the manifest's component {component}");
                issues.push(declaration_issue("04", "/component", &message));
            }
            let failed = !issues.is_empty();
            diagnostics.extend(
                issues
                    .into_iter()
                    .map(|issue| locate(&candidate.source, issue, candidate.prefix)),
            );
            if failed {
                return Ok(());
            }
            match &selected {
                Some((chosen, file)) if *chosen != doc => {
                    let message = format!("declaration conflicts with {file}");
                    diagnostics.push(locate(
                        &candidate.source,
                        declaration_issue("05", "", &message),
                        candidate.prefix,
                    ));
                }
                Some(_) => {}
                None => selected = Some((doc, candidate.source.file.clone())),
            }
            Ok(())
        })();
        match outcome {
            Ok(()) => {}
            Err(Failure::Declaration(issue)) => match &read {
                Some(source) => diagnostics.push(locate(source, issue, "")),
                None => return Err(EbbError::plain(EbbErrorCode::Internal, issue.id)),
            },
            Err(Failure::Source(error)) => {
                let issue = declaration_issue("04", "", &error.message);
                diagnostics.push(Diagnostic {
                    id: issue.id,
                    pointer: issue.pointer,
                    message: issue.message,
                    file: error.file,
                    line: error.line,
                    order: KeyOrder::Issue,
                });
            }
            Err(Failure::Other(error)) => return Err(error),
        }
    }

    if selected.is_none() && diagnostics.is_empty() {
        let issue = declaration_issue("05", "", "no lifecycle declaration found");
        diagnostics.push(Diagnostic {
            id: issue.id,
            pointer: issue.pointer,
            message: issue.message,
            file: root.clone(),
            line: 1,
            order: KeyOrder::Issue,
        });
    }
    Ok((selected.map_or(root, |(_, file)| file), diagnostics))
}
