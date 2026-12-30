//! Ported from `src/data/ecosystems.ts`. The generated modules under `ecosystems/` are browser bundling artifacts;
//! the crate embeds the registries through `build.rs`.

include!("ecosystem_names.rs");

pub mod ai_models;
pub mod android;
pub mod ci_images;
pub mod container;
pub mod cpp;
pub mod dart;
pub mod database;
pub mod deno;
pub mod distro;
pub mod dotnet;
pub mod elixir;
pub mod github_actions;
pub mod go;
pub mod haskell;
pub mod helm_charts;
pub mod index;
pub mod infrastructure;
pub mod java;
pub mod kubernetes;
pub mod nodejs;
pub mod npm;
pub mod osv;
pub mod php;
pub mod python;
pub mod ruby;
pub mod rust;
pub mod scala;
pub mod serverless;
pub mod shell;
pub mod swift;
pub mod terraform;
