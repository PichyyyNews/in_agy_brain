use std::path::PathBuf;
use std::sync::Arc;

use gpui::{
    Context, Image, ImageFormat, ImageSource, InteractiveElement, IntoElement, ObjectFit,
    ParentElement, Render, StatefulInteractiveElement, Styled, StyledImage, Window,
    WindowControlArea, div, img, prelude::FluentBuilder, px, svg,
};

use crate::brain;
use crate::theme::ZincDark;

const APP_TITLEBAR_ICON_PNG: &[u8] = include_bytes!("../public/icon_nobg.png");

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
            "icons/copy.svg"
        } else {
            "icons/square.svg"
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
                    .justify_between()
                    .h_full()
                    .when(self.sidebar_open, |el| el.w(px(240.0)))
                    .pl(if cfg!(target_os = "macos") {
                        px(76.0)
                    } else {
                        px(14.0)
                    })
                    .pr(px(10.0))
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(px(8.0))
                            .window_control_area(WindowControlArea::Drag)
                            .child(
                                img(ImageSource::Image(self.titlebar_logo.clone()))
                                    .size(px(20.0))
                                    .object_fit(ObjectFit::Contain),
                            )
                            .child(
                                div()
                                    .text_sm()
                                    .font_weight(gpui::FontWeight::SEMIBOLD)
                                    .text_color(ZincDark::text_primary())
                                    .child("Inagy"),
                            ),
                    )
                    .child(
                        div()
                            .id("toggle-sidebar")
                            .flex()
                            .items_center()
                            .justify_center()
                            .size(px(26.0))
                            .rounded(px(6.0))
                            .text_color(ZincDark::text_secondary())
                            .hover(|s| {
                                s.bg(ZincDark::bg_elevated())
                                    .text_color(ZincDark::text_primary())
                            })
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.sidebar_open = !this.sidebar_open;
                                cx.notify();
                            }))
                            .child(
                                svg()
                                    .path("icons/panel-left.svg")
                                    .size(px(15.0))
                                    .text_color(ZincDark::text_secondary()),
                            ),
                    ),
            )
            .child(
                div()
                    .flex_1()
                    .h_full()
                    .flex()
                    .flex_row()
                    .items_center()
                    .gap(px(6.0))
                    .px(px(12.0))
                    .window_control_area(WindowControlArea::Drag)
                    .child(
                        div()
                            .text_xs()
                            .text_color(ZincDark::text_muted())
                            .child("in_agy_brain"),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(ZincDark::text_muted())
                            .child("/"),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(ZincDark::text_secondary())
                            .child("Antigravity Brain"),
                    ),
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
                                .child(
                                    svg()
                                        .path("icons/minus.svg")
                                        .size(px(14.0))
                                        .text_color(ZincDark::text_secondary()),
                                ),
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
                                .child(
                                    svg()
                                        .path(max_icon)
                                        .size(px(13.0))
                                        .text_color(ZincDark::text_secondary()),
                                ),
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
                                .child(
                                    svg()
                                        .path("icons/x.svg")
                                        .size(px(14.0))
                                        .text_color(ZincDark::text_secondary()),
                                ),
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
            .when(self.sidebar_open, |el| {
                el.rounded_tl(px(12.0))
                    .border_t_1()
                    .border_l_1()
                    .border_color(ZincDark::border())
            })
            .when(!self.sidebar_open, |el| {
                el.border_t_1().border_color(ZincDark::border())
            })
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
                    .when(self.sidebar_open, |el| el.child(self.render_sidebar()))
                    .child(self.render_main_content()),
            )
    }
}
