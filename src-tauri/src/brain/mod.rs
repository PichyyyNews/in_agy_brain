mod db;
mod loader;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

pub use loader::load_conversation_detail;

/// Top-level index returned to the frontend.
#[derive(Clone, Debug, Serialize)]
pub struct BrainIndex {
    pub brain_dir: String,
    pub projects: Vec<ProjectGroup>,
}

/// A project/workspace group shown in the sidebar.
#[derive(Clone, Debug, Serialize)]
pub struct ProjectGroup {
    pub name: String,
    pub conversations: Vec<ConversationSummary>,
}

/// Summary metadata for a single Antigravity conversation.
#[derive(Clone, Debug, Serialize)]
pub struct ConversationSummary {
    pub id: String,
    pub title: String,
    pub workspace_name: String,
    pub short_time: String,
    pub sort_key: String,
    pub step_count: usize,
    pub path: PathBuf,
}

/// Full loaded detail for a selected conversation.
#[derive(Clone, Debug, Default, Serialize)]
pub struct ConversationDetail {
    pub steps: Vec<TimelineStep>,
    pub artifacts: Vec<ArtifactFile>,
    pub raw_lines: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct TimelineStep {
    pub step_index: usize,
    pub source: String,
    pub step_type: String,
    pub status: String,
    pub created_at: String,
    pub model: Option<String>,
    pub input_tokens: Option<u64>,
    pub cache_read_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub thinking: Option<String>,
    pub content: String,
    pub tool_calls: Vec<ToolCallItem>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ToolCallItem {
    pub name: String,
    pub payload_pretty: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct ArtifactFile {
    pub name: String,
    pub relative_path: String,
    pub content: String,
}

/// Returns `~/.gemini/antigravity` on macOS/Linux/Windows.
pub fn default_antigravity_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".gemini").join("antigravity"))
}

/// Returns the default Antigravity brain directory (`~/.gemini/antigravity/brain`).
pub fn default_brain_dir() -> Option<PathBuf> {
    default_antigravity_dir().map(|d| d.join("brain"))
}

/// Scans `brain/` and `conversation_summaries.db` and returns conversations grouped by Project.
pub fn discover_projects(antigravity_dir: &Path) -> Vec<ProjectGroup> {
    let brain_dir = antigravity_dir.join("brain");
    let db_meta = db::load_summaries_from_db(antigravity_dir);

    let mut grouped: BTreeMap<String, Vec<ConversationSummary>> = BTreeMap::new();

    if let Ok(entries) = std::fs::read_dir(&brain_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let id = entry.file_name().to_string_lossy().into_owned();
            if id == "tempmediaStorage" || id.starts_with('.') {
                continue;
            }

            let summary = if let Some(meta) = db_meta.get(&id) {
                ConversationSummary {
                    id: id.clone(),
                    title: meta.title.clone(),
                    workspace_name: meta.workspace_name.clone(),
                    short_time: format_short_time(&meta.last_modified),
                    sort_key: meta.last_modified.clone(),
                    step_count: meta.step_count,
                    path,
                }
            } else {
                ConversationSummary {
                    id: id.clone(),
                    title: id.chars().take(12).collect(),
                    workspace_name: "Other".to_string(),
                    short_time: String::new(),
                    sort_key: String::new(),
                    step_count: 0,
                    path,
                }
            };

            grouped
                .entry(summary.workspace_name.clone())
                .or_default()
                .push(summary);
        }
    }

    let mut projects: Vec<ProjectGroup> = grouped
        .into_iter()
        .map(|(name, mut conversations)| {
            conversations.sort_by(|a, b| b.sort_key.cmp(&a.sort_key));
            ProjectGroup {
                name,
                conversations,
            }
        })
        .collect();

    // Sort projects by their most recently updated conversation (newest project first).
    projects.sort_by(|a, b| {
        let a_latest = a.conversations.first().map(|c| c.sort_key.as_str()).unwrap_or("");
        let b_latest = b.conversations.first().map(|c| c.sort_key.as_str()).unwrap_or("");
        b_latest.cmp(a_latest)
    });

    projects
}

fn format_short_time(iso: &str) -> String {
    // Expected e.g. "2026-04-19 01:29:01.643513+00:00" or "2026-12-09T19:08:36Z"
    if iso.len() >= 10 {
        iso[5..10].to_string()
    } else {
        String::new()
    }
}
