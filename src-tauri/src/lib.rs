mod brain;

use std::path::PathBuf;

use brain::{BrainIndex, ConversationDetail, UserProfile};

#[tauri::command]
async fn get_brain_index() -> BrainIndex {
    tauri::async_runtime::spawn_blocking(|| {
        let antigravity_dir = brain::default_antigravity_dir();
        let brain_dir = brain::default_brain_dir()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "Not found".to_string());
        let projects = antigravity_dir
            .as_deref()
            .map(brain::discover_projects)
            .unwrap_or_default();
        let user_profile = brain::load_user_profile();

        BrainIndex {
            brain_dir,
            projects,
            user_profile,
        }
    })
    .await
    .unwrap_or(BrainIndex {
        brain_dir: "Error".to_string(),
        projects: Vec::new(),
        user_profile: UserProfile::default(),
    })
}

#[tauri::command]
async fn load_conversation_detail(conv_path: String) -> ConversationDetail {
    tauri::async_runtime::spawn_blocking(move || {
        brain::load_conversation_detail(&PathBuf::from(conv_path))
    })
    .await
    .unwrap_or_default()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_brain_index,
            load_conversation_detail
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
