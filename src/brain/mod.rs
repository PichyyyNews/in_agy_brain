use std::path::PathBuf;

/// Returns the default Antigravity brain directory for the current OS
/// (`~/.gemini/antigravity/brain` on macOS/Linux, `%USERPROFILE%\.gemini\antigravity\brain` on Windows).
pub fn default_brain_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".gemini").join("antigravity").join("brain"))
}

/// Counts conversation directories currently present in the brain directory.
pub fn count_conversations(brain_dir: &PathBuf) -> usize {
    std::fs::read_dir(brain_dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter(|entry| entry.path().is_dir())
                .count()
        })
        .unwrap_or(0)
}
