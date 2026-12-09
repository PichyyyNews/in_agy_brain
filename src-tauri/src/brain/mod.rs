mod db;
mod loader;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

pub use loader::load_conversation_detail;

/// User profile extracted from local Antigravity / Gemini config.
#[derive(Clone, Debug, Serialize, Default)]
pub struct UserProfile {
    pub name: String,
    pub email: String,
    pub avatar_data_url: Option<String>,
}

/// Top-level index returned to the frontend.
#[derive(Clone, Debug, Serialize)]
pub struct BrainIndex {
    pub brain_dir: String,
    pub projects: Vec<ProjectGroup>,
    pub user_profile: UserProfile,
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

/// Loads local user profile (name, email, avatar PNG data URL) from `~/.gemini`.
pub fn load_user_profile() -> UserProfile {
    let Some(home) = dirs::home_dir() else {
        return UserProfile::default();
    };
    let gemini_dir = home.join(".gemini");
    let mut name = String::new();
    let mut email = String::new();

    // 1. Try Antigravity browser profile Preferences -> account_info[0]
    let prefs_path = gemini_dir
        .join("antigravity-browser-profile")
        .join("Default")
        .join("Preferences");
    if let Ok(raw) = std::fs::read_to_string(&prefs_path)
        && let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw)
        && let Some(first) = val
            .get("account_info")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
    {
        if let Some(full_name) = first.get("full_name").and_then(|v| v.as_str()) {
            name = full_name.trim().to_string();
        }
        if let Some(em) = first.get("email").and_then(|v| v.as_str()) {
            email = em.trim().to_string();
        }
    }

    // 2. Fallback to ~/.gemini/google_accounts.json
    if email.is_empty() {
        let ga_path = gemini_dir.join("google_accounts.json");
        if let Ok(raw) = std::fs::read_to_string(&ga_path)
            && let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw)
        {
            if let Some(active) = val.get("active").and_then(|v| v.as_str()) {
                email = active.trim().to_string();
            } else if let Some(old_first) = val
                .get("old")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.first())
                .and_then(|v| v.as_str())
            {
                email = old_first.trim().to_string();
            }
        }
    }

    if name.is_empty() && !email.is_empty() {
        name = email.split('@').next().unwrap_or("User").to_string();
    }
    if name.is_empty() {
        name = "User".to_string();
    }

    // 3. Load Google Profile Picture.png as base64 data URL
    let pic_path = gemini_dir
        .join("antigravity-browser-profile")
        .join("Default")
        .join("Google Profile Picture.png");
    let avatar_data_url = std::fs::read(&pic_path)
        .ok()
        .map(|bytes| format!("data:image/png;base64,{}", encode_base64(&bytes)));

    UserProfile {
        name,
        email,
        avatar_data_url,
    }
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = if chunk.len() > 1 { chunk[1] as usize } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as usize } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[(n >> 18) & 0x3f] as char);
        out.push(TABLE[(n >> 12) & 0x3f] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(n >> 6) & 0x3f] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[n & 0x3f] as char
        } else {
            '='
        });
    }
    out
}
