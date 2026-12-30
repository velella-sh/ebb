//! Ported from `src/cli/stdin.ts`.

use std::io::Read;

use crate::errors::EbbError;

pub fn read_stream(stream: &mut dyn Read) -> Result<String, EbbError> {
    let mut bytes = Vec::new();
    stream.read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}
