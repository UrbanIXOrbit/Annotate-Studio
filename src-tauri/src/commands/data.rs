use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;

use crate::analytics::StudyStats;
use crate::state::AppState;
use crate::storage::{read_json, read_json_or_default, read_json_strict, write_json};

#[tauri::command]
pub fn get_data_dir(state: State<'_, AppState>) -> String {
    state.workspace.root().to_string_lossy().into_owned()
}

#[tauri::command(async)]
pub fn load_workspace_scopes(state: State<'_, AppState>) -> Result<Value, String> {
    let path = &state.paths.workspace_scopes;
    // A missing file is a fresh install. An unreadable or corrupt file must be
    // reported so the renderer never mistakes it for one and overwrites it.
    if !path.exists() {
        return Ok(Value::Null);
    }
    let data = std::fs::read(path)
        .map_err(|error| format!("Could not read workspace scopes: {error}"))?;
    if data.iter().all(|byte| byte.is_ascii_whitespace()) {
        return Ok(Value::Null);
    }
    match serde_json::from_slice::<Value>(&data) {
        Ok(value) if value.is_object() => Ok(value),
        Ok(_) => Err("Workspace scopes are not an object".into()),
        Err(error) => {
            crate::storage::quarantine(path);
            Err(format!("Workspace scopes could not be parsed: {error}"))
        }
    }
}

#[tauri::command(async)]
pub fn save_workspace_scopes(state: State<'_, AppState>, scopes: Value) -> Result<(), String> {
    if !scopes.is_object() {
        return Err("Workspace scopes must be an object".into());
    }
    write_json(&state.paths.workspace_scopes, &scopes)
}

/// Drop malformed text-cache entries so a hand-edited or half-written cache
/// cannot put bogus documents into search results. Derived `searchText` fields
/// are rebuilt on the JS side, so they are stripped here to keep the file small.
fn sanitize_text_cache(value: Value) -> Value {
    let mut out = serde_json::Map::new();
    let Some(map) = value.as_object() else {
        return Value::Object(out);
    };
    for (path, entry) in map {
        let Some(object) = entry.as_object() else { continue };
        let Some(key) = object.get("key").and_then(Value::as_str) else { continue };
        let Some(doc) = object.get("doc").and_then(Value::as_object) else { continue };
        let Some(text) = doc.get("text").and_then(Value::as_str) else { continue };
        let Some(title) = doc.get("title").and_then(Value::as_str) else { continue };
        let Some(kind) = doc.get("kind").and_then(Value::as_str) else { continue };
        // File text is only ever indexed as one of these three kinds.
        if key.is_empty() || path.is_empty() || !matches!(kind, "pdf" | "book" | "note") {
            continue;
        }
        let mut clean = json!({ "path": path, "kind": kind, "title": title, "text": text });
        if let Some(meta) = doc.get("meta").and_then(Value::as_str) {
            if !meta.is_empty() {
                clean["meta"] = json!(meta);
            }
        }
        out.insert(path.clone(), json!({ "key": key, "doc": clean }));
    }
    Value::Object(out)
}

#[tauri::command(async)]
pub fn load_text_cache(state: State<'_, AppState>) -> Result<Value, String> {
    let stored = read_json_strict(&state.paths.text_cache)?.unwrap_or(Value::Null);
    Ok(sanitize_text_cache(stored))
}

#[tauri::command(async)]
pub fn save_text_cache(state: State<'_, AppState>, cache: Value) -> Result<(), String> {
    write_json(&state.paths.text_cache, &sanitize_text_cache(cache))
}

#[tauri::command(async)]
pub fn load_canvas_state(state: State<'_, AppState>) -> Result<Value, String> {
    Ok(read_json_strict(&state.paths.canvas_state)?.unwrap_or(Value::Null))
}

#[tauri::command(async)]
pub fn save_canvas_state(state: State<'_, AppState>, canvas: Value) -> Result<(), String> {
    if !canvas.is_object() {
        return Err("Canvas state must be an object".into());
    }
    write_json(&state.paths.canvas_state, &canvas)
}

#[tauri::command(async)]
pub fn load_settings(state: State<'_, AppState>) -> Result<Value, String> {
    if let Some(settings) = read_json::<Value>(&state.paths.settings).filter(Value::is_object) {
        return Ok(settings);
    }
    let legacy = read_json::<Value>(&state.paths.canvas_state)
        .and_then(|canvas| canvas.get("settings").cloned())
        .filter(Value::is_object);
    Ok(legacy.unwrap_or(Value::Null))
}

#[tauri::command(async)]
pub fn save_settings(state: State<'_, AppState>, settings: Value) -> Result<(), String> {
    if !settings.is_object() {
        return Err("Settings must be an object".into());
    }
    write_json(&state.paths.settings, &settings)
}

#[tauri::command(async)]
pub fn load_exams(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    Ok(read_json_strict(&state.paths.exams)?.unwrap_or_default())
}

#[tauri::command(async)]
pub fn save_exams(state: State<'_, AppState>, exams: Vec<Value>) -> Result<(), String> {
    write_json(&state.paths.exams, &exams)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CollectionEntry {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default = "default_review_period")]
    pub review_period_days: f64,
}

fn default_review_period() -> f64 {
    1.0
}

#[tauri::command(async)]
pub fn load_collections(state: State<'_, AppState>) -> Result<Vec<CollectionEntry>, String> {
    Ok(read_json_or_default(&state.paths.collections))
}

#[tauri::command(async)]
pub fn save_collections(
    state: State<'_, AppState>,
    collections: Vec<CollectionEntry>,
) -> Result<(), String> {
    write_json(&state.paths.collections, &collections)
}

/// A session id is a file name, so only plain id characters are accepted.
fn session_id_of(value: &Value) -> Option<String> {
    let id = value.get("id")?.as_str()?;
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return None;
    }
    Some(id.to_string())
}

fn session_file(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.json"))
}

fn load_sessions(dir: &Path, legacy: &Path, strict: bool) -> Result<Vec<Value>, String> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(|entry| entry.ok())
                .map(|entry| entry.path())
                .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
                .collect()
        })
        .unwrap_or_default();
    if !files.is_empty() {
        files.sort();
        let mut sessions = Vec::new();
        for file in files {
            if let Some(value) = read_json::<Value>(&file) {
                if value.is_object() {
                    sessions.push(value);
                }
            }
        }
        return Ok(sessions);
    }
    // One-time migration from the legacy single-file format.
    let legacy_sessions: Vec<Value> = if strict {
        read_json_strict(legacy)?.unwrap_or_default()
    } else {
        read_json_or_default(legacy)
    };
    if legacy.exists() && !legacy_sessions.is_empty() {
        let mut written = 0;
        for session in &legacy_sessions {
            if let Some(id) = session_id_of(session) {
                if write_json(&session_file(dir, &id), session).is_ok() {
                    written += 1;
                }
            }
        }
        if written > 0 {
            let _ = std::fs::rename(legacy, legacy.with_extension("json.migrated"));
        }
    }
    Ok(legacy_sessions)
}

fn save_session(dir: &Path, session: &Value) -> Result<(), String> {
    let id = session_id_of(session).ok_or_else(|| "Session has no usable id".to_string())?;
    write_json(&session_file(dir, &id), session)
}

fn delete_session(dir: &Path, id: &str) -> Result<(), String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Ok(());
    }
    match std::fs::remove_file(session_file(dir, id)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete session {id}: {e}")),
    }
}

#[tauri::command(async)]
pub fn load_chat_sessions(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    load_sessions(&state.paths.chat_sessions_dir, &state.paths.chat_sessions, true)
}

#[tauri::command(async)]
pub fn save_chat_sessions(state: State<'_, AppState>, sessions: Vec<Value>) -> Result<(), String> {
    write_json(&state.paths.chat_sessions, &sessions)
}

#[tauri::command(async)]
pub fn save_chat_session(state: State<'_, AppState>, session: Value) -> Result<(), String> {
    save_session(&state.paths.chat_sessions_dir, &session)
}

#[tauri::command(async)]
pub fn delete_chat_session(state: State<'_, AppState>, id: String) -> Result<(), String> {
    delete_session(&state.paths.chat_sessions_dir, &id)
}

#[tauri::command(async)]
pub fn load_motivation_sessions(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    load_sessions(&state.paths.motivation_sessions_dir, &state.paths.motivation_sessions, false)
}

#[tauri::command(async)]
pub fn save_motivation_sessions(
    state: State<'_, AppState>,
    sessions: Vec<Value>,
) -> Result<(), String> {
    write_json(&state.paths.motivation_sessions, &sessions)
}

#[tauri::command(async)]
pub fn save_motivation_session(state: State<'_, AppState>, session: Value) -> Result<(), String> {
    save_session(&state.paths.motivation_sessions_dir, &session)
}

#[tauri::command(async)]
pub fn delete_motivation_session(state: State<'_, AppState>, id: String) -> Result<(), String> {
    delete_session(&state.paths.motivation_sessions_dir, &id)
}

#[tauri::command(async)]
pub fn log_study_activity(
    state: State<'_, AppState>,
    activity_type: String,
    label: String,
    duration_seconds: u64,
    metadata: Option<String>,
) -> Result<(), String> {
    let settings = crate::storage::read_json::<serde_json::Value>(&state.paths.settings);
    let tracking = settings
        .as_ref()
        .and_then(|value| value.get("trackStudyActivity"))
        .and_then(|value| value.as_bool())
        .unwrap_or(true);
    if !tracking {
        return Ok(());
    }
    state
        .analytics
        .log(&activity_type, &label, duration_seconds, metadata)
}

#[tauri::command(async)]
pub fn get_study_stats(state: State<'_, AppState>) -> Result<StudyStats, String> {
    state.analytics.stats()
}

#[tauri::command(async)]
pub fn get_recent_activity(state: State<'_, AppState>) -> Result<Vec<crate::analytics::StudyActivity>, String> {
    state.analytics.recent(500)
}

#[tauri::command(async)]
pub fn clear_study_activity(state: State<'_, AppState>) -> Result<(), String> {
    state.analytics.clear()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_cache_keeps_valid_entries_and_drops_derived_fields() {
        let input = json!({
            "notes/a.pdf": {
                "key": "notes/a.pdf|2026-01-01|12|workspace",
                "doc": {
                    "path": "notes/a.pdf", "kind": "pdf", "title": "a", "text": "hello",
                    "meta": "tag", "searchText": "hello", "searchMeta": "tag"
                }
            },
            "broken": { "key": "", "doc": { "text": "x" } },
            "junk": 42,
        });
        let clean = sanitize_text_cache(input);
        let map = clean.as_object().unwrap();
        assert_eq!(map.len(), 1);
        let doc = map["notes/a.pdf"]["doc"].as_object().unwrap();
        assert_eq!(doc.get("text").and_then(Value::as_str), Some("hello"));
        assert_eq!(doc.get("meta").and_then(Value::as_str), Some("tag"));
        assert!(doc.get("searchText").is_none());
        assert!(doc.get("searchMeta").is_none());
    }

    #[test]
    fn text_cache_tolerates_non_objects() {
        assert!(sanitize_text_cache(Value::Null).as_object().unwrap().is_empty());
        assert!(sanitize_text_cache(json!([])).as_object().unwrap().is_empty());
    }

    #[test]
    fn legacy_sessions_migrate_to_per_session_files() {
        let root = std::env::temp_dir().join(format!("annotate-sessions-{}", uuid::Uuid::new_v4()));
        let dir = root.join("chat-sessions");
        let legacy = root.join("chat_sessions.json");
        std::fs::create_dir_all(&root).unwrap();
        write_json(&legacy, &json!([
            {"id": "aaa", "name": "One", "messages": []},
            {"id": "bad/id", "name": "Bad", "messages": []},
            {"id": "bbb", "name": "Two", "messages": []},
        ]))
        .unwrap();

        let loaded = load_sessions(&dir, &legacy, true).unwrap();
        assert_eq!(loaded.len(), 3);
        assert!(session_file(&dir, "aaa").is_file());
        assert!(session_file(&dir, "bbb").is_file());
        assert!(!legacy.exists());
        assert!(legacy.with_extension("json.migrated").is_file());

        // Second load comes from the per-session files only.
        let again = load_sessions(&dir, &legacy, true).unwrap();
        assert_eq!(again.len(), 2);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn per_session_save_and_delete_round_trip() {
        let root = std::env::temp_dir().join(format!("annotate-session-io-{}", uuid::Uuid::new_v4()));
        let dir = root.join("chat-sessions");
        save_session(&dir, &json!({"id": "s1", "name": "Kept", "messages": []})).unwrap();
        assert!(session_file(&dir, "s1").is_file());
        assert!(save_session(&dir, &json!({"name": "No id"})).is_err());
        delete_session(&dir, "s1").unwrap();
        assert!(!session_file(&dir, "s1").exists());
        delete_session(&dir, "s1").unwrap();
        delete_session(&dir, "../escape").unwrap();
        std::fs::remove_dir_all(&root).unwrap();
    }
}
