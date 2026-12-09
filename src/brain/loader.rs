use std::fs;
use std::path::Path;

use serde_json::Value;

use super::{ArtifactFile, ConversationDetail, TimelineStep, ToolCallItem};

/// Loads transcript steps, raw log lines, and artifacts for a single conversation directory.
pub fn load_conversation_detail(conv_dir: &Path) -> ConversationDetail {
    let transcript_path = conv_dir
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");

    let mut steps = Vec::new();
    let mut raw_lines = Vec::new();

    if let Ok(raw) = fs::read_to_string(&transcript_path) {
        for line in raw.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            raw_lines.push(trimmed.to_string());
            if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                steps.push(parse_step(&val));
            }
        }
    }

    let artifacts = load_artifacts(conv_dir);

    ConversationDetail {
        steps,
        artifacts,
        raw_lines,
    }
}

fn parse_step(val: &Value) -> TimelineStep {
    let step_index = val.get("step_index").and_then(Value::as_u64).unwrap_or(0) as usize;
    let source = val
        .get("source")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let step_type = val
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("UNKNOWN")
        .to_string();
    let status = val
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let created_at = val
        .get("created_at")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let model = val
        .get("model")
        .and_then(Value::as_str)
        .map(str::to_string);
    let input_tokens = val.get("input_tokens").and_then(Value::as_u64);
    let cache_read_tokens = val.get("cache_read_tokens").and_then(Value::as_u64);
    let output_tokens = val.get("output_tokens").and_then(Value::as_u64);

    let thinking = val
        .get("thinking")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let raw_content = val
        .get("content")
        .and_then(Value::as_str)
        .unwrap_or("");
    let content = if step_type == "USER_INPUT" {
        clean_user_request(raw_content)
    } else {
        raw_content.trim().to_string()
    };

    let tool_calls = val
        .get("tool_calls")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|tc| {
                    let name = tc
                        .get("name")
                        .or_else(|| tc.get("tool_name"))
                        .and_then(Value::as_str)
                        .unwrap_or("tool_call")
                        .to_string();
                    let pretty = serde_json::to_string_pretty(tc).unwrap_or_else(|_| tc.to_string());
                    ToolCallItem {
                        name,
                        payload_pretty: pretty,
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    TimelineStep {
        step_index,
        source,
        step_type,
        status,
        created_at,
        model,
        input_tokens,
        cache_read_tokens,
        output_tokens,
        thinking,
        content,
        tool_calls,
    }
}

fn clean_user_request(raw: &str) -> String {
    if let Some(start) = raw.find("<USER_REQUEST>") {
        let after = &raw[start + "<USER_REQUEST>".len()..];
        if let Some(end) = after.find("</USER_REQUEST>") {
            return after[..end].trim().to_string();
        }
    }
    raw.trim().to_string()
}

fn load_artifacts(conv_dir: &Path) -> Vec<ArtifactFile> {
    let mut artifacts = Vec::new();

    if let Ok(entries) = fs::read_dir(conv_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.ends_with(".md")
                    && let Ok(content) = fs::read_to_string(&path)
                {
                    artifacts.push(ArtifactFile {
                        name,
                        relative_path: entry.file_name().to_string_lossy().into_owned(),
                        content,
                    });
                }
            }
        }
    }

    let scratch_dir = conv_dir.join("scratch");
    if let Ok(entries) = fs::read_dir(&scratch_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file()
                && let Ok(content) = fs::read_to_string(&path)
            {
                let name = entry.file_name().to_string_lossy().into_owned();
                artifacts.push(ArtifactFile {
                    name: format!("scratch/{name}"),
                    relative_path: format!("scratch/{name}"),
                    content,
                });
            }
        }
    }

    artifacts.sort_by(|a, b| a.name.cmp(&b.name));
    artifacts
}
