use std::collections::HashMap;
use std::path::Path;

use rusqlite::{Connection, OpenFlags};

#[derive(Clone, Debug)]
pub struct DbConversationMeta {
    pub title: String,
    pub workspace_name: String,
    pub last_modified: String,
    pub step_count: usize,
}

/// Reads conversation metadata (title, workspace, timestamp, step count) from
/// `~/.gemini/antigravity/conversation_summaries.db` in read-only mode.
pub fn load_summaries_from_db(antigravity_dir: &Path) -> HashMap<String, DbConversationMeta> {
    let mut map = HashMap::new();
    let db_path = antigravity_dir.join("conversation_summaries.db");
    if !db_path.exists() {
        return map;
    }

    let Ok(conn) = Connection::open_with_flags(
        &db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    ) else {
        return map;
    };

    let Ok(mut stmt) = conn.prepare(
        "SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris
         FROM conversation_summaries",
    ) else {
        return map;
    };

    let Ok(rows) = stmt.query_map([], |row| {
        let id: String = row.get(0)?;
        let title: String = row.get(1)?;
        let preview: String = row.get(2)?;
        let step_count: i64 = row.get(3)?;
        let last_modified: String = row.get(4)?;
        let workspace_uris: String = row.get(5)?;
        Ok((id, title, preview, step_count, last_modified, workspace_uris))
    }) else {
        return map;
    };

    for row in rows.flatten() {
        let (id, title, preview, step_count, last_modified, workspace_uris) = row;
        let display_title = pick_title(&title, &preview, &id);
        let workspace_name = parse_workspace_name(&workspace_uris);

        map.insert(
            id,
            DbConversationMeta {
                title: display_title,
                workspace_name,
                last_modified,
                step_count: step_count.max(0) as usize,
            },
        );
    }

    map
}

fn pick_title(title: &str, preview: &str, id: &str) -> String {
    let candidate = if !title.trim().is_empty() {
        title.trim()
    } else if !preview.trim().is_empty() {
        preview.trim()
    } else {
        id
    };

    let single_line = candidate.lines().next().unwrap_or(candidate).trim();
    if single_line.chars().count() > 56 {
        let truncated: String = single_line.chars().take(55).collect();
        format!("{truncated}…")
    } else {
        single_line.to_string()
    }
}

fn parse_workspace_name(workspace_uris_json: &str) -> String {
    let Ok(uris) = serde_json::from_str::<Vec<String>>(workspace_uris_json) else {
        return "Other".to_string();
    };
    let Some(first) = uris.first() else {
        return "Other".to_string();
    };
    let decoded = percent_decode(first);
    let trimmed = decoded.trim_end_matches(['/', '\\']);
    let segment = trimmed
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim();

    if segment.is_empty() {
        "Other".to_string()
    } else {
        segment.to_string()
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3])
            && let Ok(val) = u8::from_str_radix(hex, 16)
        {
            out.push(val);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}
