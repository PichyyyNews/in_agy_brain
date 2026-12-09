use std::path::PathBuf;
use std::sync::Arc;

use gpui::{
    Context, Image, ImageFormat, ImageSource, InteractiveElement, IntoElement, ObjectFit,
    ParentElement, Render, StatefulInteractiveElement, Styled, StyledImage, Window,
    WindowControlArea, div, img, prelude::FluentBuilder, px, rgb,
};

use crate::brain;
use crate::theme::ZincDark;

const APP_ICON_PNG: &[u8] = include_bytes!("../public/icon.png");
const APP_TITLEBAR_ICON_PNG: &[u8] = include_bytes!("../public/icon_nobg.png");

/// Root view for the Inagy Antigravity Brain Viewer application.
pub struct BrainViewerApp {
    brain_dir: Option<PathBuf>,
    conversation_count: usize,
    logo: Arc<Image>,
    titlebar_logo: Arc<Image>,
}

impl BrainViewerApp {
    /// Creates a new root view and performs initial cross-platform brain directory discovery.
    pub fn new() -> Self {
        let brain_dir = brain::default_brain_dir();
        let conversation_count = brain_dir
            .as_ref()
            .map(brain::count_conversations)
            .unwrap_or(0);
        let logo = Arc::new(Image::from_bytes(ImageFormat::Png, APP_ICON_PNG.to_vec()));
        let titlebar_logo = Arc::new(Image::from_bytes(
            ImageFormat::Png,
            APP_TITLEBAR_ICON_PNG.to_vec(),
        ));

        Self {
            brain_dir,
            conversation_count,
            logo,
            titlebar_logo,
        }
    }

    fn render_titlebar(&self, window: &Window) -> impl IntoElement {
        let is_maximized = window.is_maximized();

        div()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .h(px(38.0))
            .w_full()
            .bg(ZincDark::bg_base())
            .border_b_1()
            .border_color(ZincDark::border())
            .child(
                div()
                    .flex_1()
                    .h_full()
                    .flex()
                    .flex_row()
                    .items_center()
                    .gap(px(8.0))
                    .pl(if cfg!(target_os = "macos") {
                        px(76.0)
                    } else {
                        px(12.0)
                    })
                    .window_control_area(WindowControlArea::Drag)
                    .child(
                        img(ImageSource::Image(self.titlebar_logo.clone()))
                            .size(px(18.0))
                            .object_fit(ObjectFit::Contain),
                    )
                    .child(
                        div()
                            .text_xs()
                            .font_weight(gpui::FontWeight::SEMIBOLD)
                            .text_color(ZincDark::text_secondary())
                            .child("Inagy"),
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
                                .w(px(44.0))
                                .h_full()
                                .text_xs()
                                .text_color(ZincDark::text_secondary())
                                .hover(|s| {
                                    s.bg(ZincDark::bg_elevated())
                                        .text_color(ZincDark::text_primary())
                                })
                                .window_control_area(WindowControlArea::Min)
                                .on_click(|_, window, _| window.minimize_window())
                                .child("—"),
                        )
                        .child(
                            div()
                                .id("win-max")
                                .flex()
                                .items_center()
                                .justify_center()
                                .w(px(44.0))
                                .h_full()
                                .text_xs()
                                .text_color(ZincDark::text_secondary())
                                .hover(|s| {
                                    s.bg(ZincDark::bg_elevated())
                                        .text_color(ZincDark::text_primary())
                                })
                                .window_control_area(WindowControlArea::Max)
                                .on_click(|_, window, _| window.zoom_window())
                                .child(if is_maximized { "❐" } else { "□" }),
                        )
                        .child(
                            div()
                                .id("win-close")
                                .flex()
                                .items_center()
                                .justify_center()
                                .w(px(46.0))
                                .h_full()
                                .text_sm()
                                .text_color(ZincDark::text_secondary())
                                .hover(|s| {
                                    s.bg(ZincDark::danger_hover()).text_color(rgb(0xffffff))
                                })
                                .window_control_area(WindowControlArea::Close)
                                .on_click(|_, window, _| window.remove_window())
                                .child("×"),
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
            .bg(ZincDark::bg_surface())
            .border_r_1()
            .border_color(ZincDark::border())
            .p(px(14.0))
            .gap(px(16.0))
            .child(
                div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .gap(px(10.0))
                    .pb(px(12.0))
                    .border_b_1()
                    .border_color(ZincDark::border())
                    .child(
                        img(ImageSource::Image(self.logo.clone()))
                            .size(px(30.0))
                            .rounded(px(7.0))
                            .object_fit(ObjectFit::Contain),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .child(
                                div()
                                    .text_base()
                                    .font_weight(gpui::FontWeight::BOLD)
                                    .text_color(ZincDark::text_primary())
                                    .child("Inagy"),
                            )
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(ZincDark::text_muted())
                                    .child("Antigravity Brain"),
                            ),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(6.0))
                    .child(
                        div()
                            .text_xs()
                            .font_weight(gpui::FontWeight::SEMIBOLD)
                            .text_color(ZincDark::text_muted())
                            .child("SESSIONS"),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .justify_between()
                            .px(px(10.0))
                            .py(px(8.0))
                            .rounded(px(6.0))
                            .bg(ZincDark::bg_elevated())
                            .text_sm()
                            .text_color(ZincDark::text_primary())
                            .child("Conversations")
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(ZincDark::text_badge())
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
            .p(px(24.0))
            .gap(px(16.0))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(6.0))
                    .p(px(16.0))
                    .rounded_md()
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
                    .rounded_md()
                    .border_1()
                    .border_color(ZincDark::border())
                    .text_sm()
                    .text_color(ZincDark::text_muted())
                    .child("Select a conversation to inspect thoughts, transcripts, and artifacts."),
            )
    }
}

impl Render for BrainViewerApp {
    fn render(&mut self, window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .size_full()
            .bg(ZincDark::bg_base())
            .text_color(ZincDark::text_primary())
            .child(self.render_titlebar(window))
            .child(
                div()
                    .flex_1()
                    .w_full()
                    .flex()
                    .flex_row()
                    .child(self.render_sidebar())
                    .child(self.render_main_content()),
            )
    }
}
