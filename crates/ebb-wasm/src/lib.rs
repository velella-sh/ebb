//! Ported from `src/browser.ts`: `check`, `checkAll` and `rulesFor` over the bundled data.
//!
//! The boundary is JSON text, so it needs no binding generator: `js/ebb.js` writes `{"fn", "args"}` into memory
//! from `ebb_alloc`, calls `ebb_call` and reads `{"ok"}` or `{"error"}` back.

use std::sync::Once;

use serde_json::{Value, json};
use velella_ebb::check_all_core::check_all;
use velella_ebb::check_core::{CheckOptions, check};
use velella_ebb::data::bundled_loader::create_bundled_loader;
use velella_ebb::data::load::set_data_loader;
use velella_ebb::errors::{EbbError, EbbErrorCode};
use velella_ebb::line_states::ReleaseLineState;
use velella_ebb::rules_for_core::rules_for;
use velella_ebb::types::result::CheckAllItem;

/// Answers one request.
pub fn call(request: &str) -> String {
    match answer(request) {
        Ok(value) => json!({ "ok": value }),
        Err(error) => json!({ "error": { "code": error.code, "message": error.message } }),
    }
    .to_string()
}

fn load_bundled_data() -> Result<(), EbbError> {
    static LOADED: Once = Once::new();
    if !LOADED.is_completed() {
        let loader = create_bundled_loader()?;
        LOADED.call_once(|| set_data_loader(loader));
    }
    Ok(())
}

fn answer(request: &str) -> Result<Value, EbbError> {
    let invalid = |message: &str| EbbError::plain(EbbErrorCode::Internal, message);
    let request: Value = serde_json::from_str(request).map_err(|_| invalid("Invalid request."))?;
    load_bundled_data()?;
    let args = &request["args"];
    match request["fn"].as_str() {
        Some("check") => with_options(&args[2], |options| {
            let purl = args[0]
                .as_str()
                .ok_or_else(|| invalid("check needs a package."))?;
            check(purl, args[1].as_str(), options)
        }),
        Some("checkAll") => {
            let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
            let items: Vec<CheckAllItem> = args[0]
                .as_array()
                .ok_or_else(|| invalid("checkAll needs an array of items."))?
                .iter()
                .map(|item| CheckAllItem {
                    purl: text(&item["purl"]),
                    version: text(&item["version"]),
                })
                .collect();
            with_options(&args[1], |options| Ok(check_all(&items, options)))
        }
        Some("rulesFor") => {
            let purl = args[0]
                .as_str()
                .ok_or_else(|| invalid("rulesFor needs a package."))?;
            let rules = rules_for(purl, args[1]["event"].as_str())?;
            Ok(rules.iter().map(|rule| rule.raw.clone()).collect())
        }
        _ => Err(invalid("Unknown function.")),
    }
}

/// TypeScript's `CheckOptions`, or the older form where the options are the reference day itself.
fn with_options(
    value: &Value,
    run: impl FnOnce(&CheckOptions) -> Result<Value, EbbError>,
) -> Result<Value, EbbError> {
    let text = |row: &Value, key: &str| row[key].as_str().unwrap_or_default().to_owned();
    let line_states: Option<Vec<ReleaseLineState>> = value["lineStates"].as_array().map(|rows| {
        rows.iter()
            .map(|row| ReleaseLineState {
                purl: text(row, "purl"),
                line: text(row, "line"),
                state: text(row, "state"),
                date: text(row, "date"),
                url: text(row, "url"),
                observed: text(row, "observed"),
            })
            .collect()
    });
    run(&CheckOptions {
        as_of: value.as_str().or_else(|| value["asOf"].as_str()),
        context: value.get("context"),
        line_states: line_states.as_deref(),
    })
}

/// The exported memory functions. Pointers fit in 32 bits only on WebAssembly, so they exist only there.
#[cfg(target_arch = "wasm32")]
mod exports {
    /// `len` bytes for the caller to write a request into. `ebb_call` takes them back.
    #[unsafe(no_mangle)]
    pub extern "C" fn ebb_alloc(len: usize) -> *mut u8 {
        Box::into_raw(vec![0_u8; len].into_boxed_slice()).cast()
    }

    /// Frees a buffer from `ebb_alloc` or an answer from `ebb_call`.
    ///
    /// # Safety
    /// `pointer` and `len` must name one such buffer that has not been freed.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn ebb_free(pointer: *mut u8, len: usize) {
        // SAFETY: the caller passes back a boxed slice this module made, once.
        drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, len)) });
    }

    /// Answers the request in the buffer and frees it. The result is the answer's pointer and length.
    ///
    /// # Safety
    /// As for `ebb_free`.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn ebb_call(pointer: *mut u8, len: usize) -> u64 {
        // SAFETY: the buffer is from `ebb_alloc` and the caller has filled it.
        let request = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, len)) };
        let answer = super::call(&String::from_utf8_lossy(&request))
            .into_bytes()
            .into_boxed_slice();
        let len = answer.len() as u64;
        (Box::into_raw(answer).cast::<u8>() as u64) << 32 | len
    }
}
