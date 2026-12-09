use std::path::PathBuf;
use std::sync::Arc;

use gpui::{
    Context, Div, Image, ImageFormat, ImageSource, InteractiveElement, IntoElement, ObjectFit,
    ParentElement, Render, Rgba, StatefulInteractiveElement, Styled, StyledImage, Window,
    WindowControlArea, div, img, prelude::FluentBuilder, px,
};
use lucide_icons::Icon;

use crate::brain;
use crate::theme::ZincDark;

const APP_TITLEBAR_ICON_PNG: &[u8] = include_bytes!("../public/icon_nobg.png");

fn lucide_icon(icon: Icon, size_px: f32, color: Rgba) -> Div {
    div()
        .font_family("lucide")
        .text_size(px(size_px))
        .line_height(px(size_px))
        .text_color(color)
        .child(char::from(icon).to_string())
}

/// Root view for the Inagy Antigravity Brain Viewer application.
pub struct BrainViewerApp {
    brain_dir: Option<PathBuf>,
    conversation_count: usize,
    titlebar_logo: Arc<Image>,
    sidebar_open: bool,
}

impl BrainViewerApp {
    /// Creates a new root view and performs initial cross-platform brain directory discovery.
    pub fn new() -> Self {
        let brain_dir = brain::default_brain_dir();
        let conversation_count = brain_dir
            .as_ref()
            .map(brain::count_conversations)
            .unwrap_or(0);
        let titlebar_logo = Arc::new(Image::from_bytes(
            ImageFormat::Png,
            APP_TITLEBAR_ICON_PNG.to_vec(),
        ));

        Self {
            brain_dir,
            conversation_count,
            titlebar_logo,
            sidebar_open: true,
        }
    }

    fn render_titlebar(&self, window: &Window, cx: &mut Context<Self>) -> impl IntoElement {
        let is_maximized = window.is_maximized();
        let max_icon = if is_maximized {
            Icon::Copy
        } else {
            Icon::Square
        };

        div()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .h(px(40.0))
            .w_full()
            .bg(ZincDark::bg_shell())
            .child(
                div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .h_full()
                    .pl(if cfg!(target_os = "macos") {
                        px(76.0)
                    } else {
                        px(10.0)
                    })
                    .gap(px(8.0))
                    .child(
                        div()
                            .id("brand-menu")
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(px(5.0))
                            .px(px(7.0))
                            .py(px(4.0))
                            .rounded(px(8.0))
                            .hover(|s| s.bg(ZincDark::bg_elevated()))
                            .child(
                                img(ImageSource::Image(self.titlebar_logo.clone()))
                                    .size(px(18.0))
                                    .object_fit(ObjectFit::Contain),
                            )
                            .child(lucide_icon(
                                Icon::ChevronDown,
                                12.0,
                                ZincDark::text_secondary(),
                            )),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(px(2.0))
                            .child(
                                div()
                                    .id("toggle-sidebar")
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(28.0))
                                    .rounded(px(6.0))
                                    .hover(|s| s.bg(ZincDark::bg_elevated()))
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        this.sidebar_open = !this.sidebar_open;
                                        cx.notify();
                                    }))
                                    .child(lucide_icon(
                                        Icon::PanelLeft,
                                        15.0,
                                        ZincDark::text_secondary(),
                                    )),
                            )
                            .child(
                                div()
                                    .id("nav-back")
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(28.0))
                                    .rounded(px(6.0))
                                    .hover(|s| s.bg(ZincDark::bg_elevated()))
                                    .child(lucide_icon(
                                        Icon::ArrowLeft,
                                        15.0,
                                        ZincDark::text_secondary(),
                                    )),
                            )
                            .child(
                                div()
                                    .id("nav-forward")
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(28.0))
                                    .rounded(px(6.0))
                                    .hover(|s| s.bg(ZincDark::bg_elevated()))
                                    .child(lucide_icon(
                                        Icon::ArrowRight,
                                        15.0,
                                        ZincDark::text_muted(),
                                    )),
                            )
                            .child(
                                div()
                                    .id("nav-search")
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(28.0))
                                    .rounded(px(6.0))
                                    .hover(|s| s.bg(ZincDark::bg_elevated()))
                                    .child(lucide_icon(
                                        Icon::Search,
                                        15.0,
                                        ZincDark::text_secondary(),
                                    )),
                            ),
                    ),
            )
            .child(
                div()
                    .flex_1()
                    .h_full()
                    .window_control_area(WindowControlArea::Drag),
            )
            .when(!cfg!(target_os = "macos"), |el| {
                el.child(
                    div()
                        .flex()
                        .flex_row()
                        .items_center()
                        .h_full()
                        .child(
                            div()
                                .id("win-min")
                                .flex()
                                .items_center()
                                .justify_center()
                                .w(px(42.0))
                                .h_full()
                                .hover(|s| s.bg(ZincDark::bg_elevated()))
                                .window_control_area(WindowControlArea::Min)
                                .on_click(|_, window, _| window.minimize_window())
                                .child(lucide_icon(
                                    Icon::Minus,
                                    14.0,
                                    ZincDark::text_secondary(),
                                )),
                        )
                        .child(
                            div()
                                .id("win-max")
                                .flex()
                                .items_center()
                                .justify_center()
                                .w(px(42.0))
                                .h_full()
                                .hover(|s| s.bg(ZincDark::bg_elevated()))
                                .window_control_area(WindowControlArea::Max)
                                .on_click(|_, window, _| window.zoom_window())
                                .child(lucide_icon(max_icon, 13.0, ZincDark::text_secondary())),
                        )
                        .child(
                            div()
                                .id("win-close")
                                .flex()
                                .items_center()
                                .justify_center()
                                .w(px(44.0))
                                .h_full()
                                .hover(|s| s.bg(ZincDark::danger_hover()))
                                .window_control_area(WindowControlArea::Close)
                                .on_click(|_, window, _| window.remove_window())
                                .child(lucide_icon(Icon::X, 14.0, ZincDark::text_secondary())),
                        ),
                )
            })
    }

    fn render_sidebar(&self) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .w(px(240.0))
            .h_full()
            .bg(ZincDark::bg_shell())
            .px(px(10.0))
            .py(px(8.0))
            .gap(px(16.0))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(4.0))
                    .child(
                        div()
                            .px(px(10.0))
                            .py(px(4.0))
                            .text_xs()
                            .font_weight(gpui::FontWeight::MEDIUM)
                            .text_color(ZincDark::text_muted())
                            .child("Projects"),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .justify_between()
                            .px(px(10.0))
                            .py(px(7.0))
                            .rounded(px(8.0))
                            .bg(ZincDark::bg_elevated())
                            .text_xs()
                            .font_weight(gpui::FontWeight::MEDIUM)
                            .text_color(ZincDark::text_primary())
                            .child("Conversations")
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(ZincDark::text_secondary())
                                    .child(format!("{}", self.conversation_count)),
                            ),
                    ),
            )
    }

    fn render_main_content(&self) -> impl IntoElement {
        let path_label = self
            .brain_dir
            .as_ref()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "Not found".to_string());

        div()
            .flex_1()
            .h_full()
            .flex()
            .flex_col()
            .bg(ZincDark::bg_base())
            .rounded(px(12.0))
            .border_1()
            .border_color(ZincDark::border())
            .p(px(24.0))
            .gap(px(16.0))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(6.0))
                    .p(px(16.0))
                    .rounded_lg()
                    .bg(ZincDark::bg_surface())
                    .border_1()
                    .border_color(ZincDark::border())
                    .child(
                        div()
                            .text_xs()
                            .font_weight(gpui::FontWeight::MEDIUM)
                            .text_color(ZincDark::text_secondary())
                            .child("Brain Directory"),
                    )
                    .child(
                        div()
                            .text_sm()
                            .text_color(ZincDark::text_primary())
                            .child(path_label),
                    ),
            )
            .child(
                div()
                    .flex_1()
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded_lg()
                    .border_1()
                    .border_color(ZincDark::border())
                    .text_sm()
                    .text_color(ZincDark::text_muted())
                    .child("Select a conversation to inspect thoughts, transcripts, and artifacts."),
            )
    }
}

impl Render for BrainViewerApp {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .size_full()
            .font_family("Google Sans")
            .bg(ZincDark::bg_shell())
            .text_color(ZincDark::text_primary())
            .child(self.render_titlebar(window, cx))
            .child(
                div()
                    .flex_1()
                    .w_full()
                    .flex()
                    .flex_row()
                    .pr(px(10.0))
                    .pb(px(10.0))
                    .when(self.sidebar_open, |el| el.child(self.render_sidebar()))
                    .when(!self.sidebar_open, |el| {
                        el.child(div().w(px(10.0)).h_full().bg(ZincDark::bg_shell()))
                    })
                    .child(self.render_main_content()),
            )
    }
}
