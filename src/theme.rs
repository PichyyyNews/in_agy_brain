use gpui::{Rgba, rgb};

/// Clean Zinc dark theme tokens inspired by the Antigravity shell.
#[allow(dead_code)]
pub struct ZincDark;

impl ZincDark {
    /// Unified shell color for Titlebar and Left Sidebar
    pub fn bg_shell() -> Rgba {
        rgb(0x161619)
    }

    /// zinc-950: main content canvas
    pub fn bg_base() -> Rgba {
        rgb(0x09090b)
    }

    /// zinc-900: elevated card surface
    pub fn bg_surface() -> Rgba {
        rgb(0x18181b)
    }

    /// zinc-800: active item & hover surface
    pub fn bg_elevated() -> Rgba {
        rgb(0x27272a)
    }

    /// hairline borders (softer lighter zinc)
    pub fn border() -> Rgba {
        rgb(0x34343b)
    }

    /// zinc-100: primary foreground text
    pub fn text_primary() -> Rgba {
        rgb(0xf4f4f5)
    }

    /// zinc-400: secondary text
    pub fn text_secondary() -> Rgba {
        rgb(0xa1a1aa)
    }

    /// zinc-500: muted labels & placeholders
    pub fn text_muted() -> Rgba {
        rgb(0x71717a)
    }

    /// Close button hover destructive red
    pub fn danger_hover() -> Rgba {
        rgb(0xdc2626)
    }
}
