use gpui::{Rgba, rgb, rgba};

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

    /// Ultra-subtle hairline border (white at ~6% opacity)
    pub fn border() -> Rgba {
        rgba(0xffffff0f)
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

    /// Subtle accent for user messages
    pub fn accent_blue() -> Rgba {
        rgb(0x60a5fa)
    }

    /// Subtle accent for thinking blocks
    pub fn accent_amber() -> Rgba {
        rgb(0xfbbf24)
    }

    /// Subtle accent for tool calls
    pub fn accent_emerald() -> Rgba {
        rgb(0x34d399)
    }
}
