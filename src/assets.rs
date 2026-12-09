use std::borrow::Cow;

use anyhow::Result;
use gpui::{AssetSource, SharedString};

/// Embedded SVG icon assets for window controls and shell UI.
pub struct AppAssets;

impl AssetSource for AppAssets {
    fn load(&self, path: &str) -> Result<Option<Cow<'static, [u8]>>> {
        let bytes: Option<&'static [u8]> = match path {
            "icons/minus.svg" => Some(include_bytes!("../public/icons/minus.svg")),
            "icons/square.svg" => Some(include_bytes!("../public/icons/square.svg")),
            "icons/copy.svg" => Some(include_bytes!("../public/icons/copy.svg")),
            "icons/x.svg" => Some(include_bytes!("../public/icons/x.svg")),
            "icons/panel-left.svg" => Some(include_bytes!("../public/icons/panel-left.svg")),
            _ => None,
        };
        Ok(bytes.map(Cow::Borrowed))
    }

    fn list(&self, _path: &str) -> Result<Vec<SharedString>> {
        Ok(vec![
            "icons/minus.svg".into(),
            "icons/square.svg".into(),
            "icons/copy.svg".into(),
            "icons/x.svg".into(),
            "icons/panel-left.svg".into(),
        ])
    }
}
