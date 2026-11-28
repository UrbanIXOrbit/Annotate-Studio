//! Guard for commands that touch files outside the app workspace.
//!
//! Paths chosen through a Tauri dialog are in the window's `fs_scope` for the
//! current session. Paths from earlier sessions are remembered in settings and
//! Books state, so they are accepted when they appear in that persisted
//! allowlist. Anything else is rejected — the webview renders third-party
//! HTML and EPUB content and must not be able to read or overwrite arbitrary
//! files on the user's disk.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

use crate::state::AppState;
use crate::storage::{read_json, write_json};

fn add_all(value: Option<&serde_json::Value>, out: &mut BTreeSet<PathBuf>) {
    let Some(value) = value else { return };
    match value {
        serde_json::Value::String(path) => {
            if Path::new(path).is_absolute() {
                out.insert(PathBuf::from(path));
            }
        }
        serde_json::Value::Array(items) => items.iter().for_each(|item| add_all(Some(item), out)),
        serde_json::Value::Object(map) => {
            for (key, item) in map {
                if Path::new(key).is_absolute() {
                    out.insert(PathBuf::from(key));
                }
                add_all(Some(item), out);
            }
        }
        _ => {}
    }
}

fn persisted_external_paths(state: &AppState) -> BTreeSet<PathBuf> {
    let mut allowed = BTreeSet::new();
    if let Some(settings) = read_json::<serde_json::Value>(&state.paths.settings) {
        // Only explicit path fields, never arbitrary keys from metadata records:
        // settings are renderer-writable, so using fileMeta/captureNotes as a
        // grant source would let injected script grant itself any path.
        for field in [
            "externalFiles",
            "inboxNotePath",
            "noteFolder",
            "recordingFolder",
            "captureFolder",
        ] {
            add_all(settings.get(field), &mut allowed);
        }
    }
    if let Some(books) = read_json::<serde_json::Value>(&state.workspace.join("books.json")) {
        if let Some(files) = books.get("files") {
            add_all(Some(files), &mut allowed);
        }
    }
    // External files are now registered per workspace, so include those too.
    if let Some(scopes) = read_json::<serde_json::Value>(&state.paths.workspace_scopes) {
        for value in scopes.as_object().map(|map| map.values()).into_iter().flatten() {
            for field in ["externalFiles", "files"] {
                add_all(value.get(field), &mut allowed);
            }
        }
    }
    // Canonicalize the allowlist so string-level tricks and symlinks cannot
    // point at a different target than the one that was granted.
    allowed
        .into_iter()
        .filter_map(|path| std::fs::canonicalize(&path).ok())
        .collect()
}

/// Grants are stored in a Rust-owned file. Renderer-writable settings and
/// scope files are only used once, to migrate grants from older versions.
fn read_grants(state: &AppState) -> BTreeSet<PathBuf> {
    read_json::<Vec<String>>(&state.paths.external_grants)
        .unwrap_or_default()
        .into_iter()
        .filter(|value| Path::new(value).is_absolute())
        .map(PathBuf::from)
        .collect()
}

fn write_grants(state: &AppState, grants: &BTreeSet<PathBuf>) -> Result<(), String> {
    let values: Vec<String> = grants.iter().map(|path| path.to_string_lossy().into_owned()).collect();
    write_json(&state.paths.external_grants, &values)
}

/// One-time migration from the legacy persisted allowlist, which the renderer
/// can write. Called at startup before untrusted content is rendered.
pub fn seed_grants(state: &AppState) {
    if state.paths.external_grants.exists() {
        return;
    }
    let mut grants = read_grants(state);
    grants.extend(persisted_external_paths(state));
    if let Err(error) = write_grants(state, &grants) {
        eprintln!("Could not save external file grants: {error}");
    }
}

/// Record a path chosen through a file dialog. Requires a current-session
/// fs_scope grant, so script running in the webview cannot grant itself files.
pub fn grant_path(app: &AppHandle, state: &AppState, path: &Path) -> Result<(), String> {
    // A path chosen in a save dialog may not exist yet. Canonicalise its
    // parent so the stored grant matches the file once it is written.
    let canonical = match std::fs::canonicalize(path) {
        Ok(value) => value,
        Err(_) => match path.parent().and_then(|parent| std::fs::canonicalize(parent).ok()) {
            Some(parent) => path
                .file_name()
                .map(|name| parent.join(name))
                .unwrap_or_else(|| path.to_path_buf()),
            None => path.to_path_buf(),
        },
    };
    if !canonical.is_absolute() {
        return Err("Only absolute paths can be granted".into());
    }
    if !app.fs_scope().is_allowed(&canonical)
        && !canonical.parent().map(|p| app.fs_scope().is_allowed(p)).unwrap_or(false)
    {
        return Err("Choose this file in Annotate Studio first".into());
    }
    let mut grants = read_grants(state);
    if grants.insert(canonical.clone()) {
        write_grants(state, &grants)?;
    }
    Ok(())
}

/// Ensure `path` was chosen in the app (now or in a previous session).
pub fn ensure_external_access(
    app: &AppHandle,
    state: &AppState,
    path: &Path,
) -> Result<(), String> {
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    if app.fs_scope().is_allowed(&canonical) {
        return Ok(());
    }
    let allowed = read_grants(state);
    if allowed.contains(&canonical)
        || canonical
            .parent()
            .map(|parent| allowed.contains(parent))
            .unwrap_or(false)
    {
        return Ok(());
    }
    Err(format!(
        "Choose this file in Annotate Studio before using it: {}",
        path.display()
    ))
}

/// Read-only variant: an unavailable path is simply reported as missing rather
/// than failing the command (refresh keeps unavailable files in the library).
pub fn external_read_allowed(app: &AppHandle, state: &AppState, path: &Path) -> bool {
    ensure_external_access(app, state, path).is_ok()
}
