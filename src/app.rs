use std::collections::HashSet;
use std::ops::Range;
use std::path::PathBuf;
use std::sync::Arc;

use gpui::{
    AnyElement, Context, Div, FocusHandle, Image, ImageFormat, ImageSource, InteractiveElement,
    IntoElement, KeyDownEvent, ListAlignment, ListState, ObjectFit, ParentElement, Render, Rgba,
    StatefulInteractiveElement, Styled, StyledImage, Window, WindowControlArea, div, img, list,
    prelude::FluentBuilder, px, uniform_list,
};
use lucide_icons::Icon;

use crate::brain::{
    self, ConversationDetail, ConversationSummary, ProjectGroup, TimelineStep,
};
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

#[derive(Clone, Copy, PartialEq, Eq)]
enum DetailTab {
    Timeline,
    Artifacts,
    RawLogs,
}

#[derive(Clone)]
enum SidebarRow {
    Project {
        name: String,
        count: usize,
        is_collapsed: bool,
    },
    Conversation {
        id: String,
        title: String,
        short_time: String,
    },
}

/// Root view for the Inagy Antigravity Brain Viewer application.
pub struct BrainViewerApp {
    brain_dir: Option<PathBuf>,
    projects: Vec<ProjectGroup>,
    collapsed_projects: HashSet<String>,
    sidebar_rows: Vec<SidebarRow>,
    selected_id: Option<String>,
    selected_summary: Option<ConversationSummary>,
    detail: Option<ConversationDetail>,
    timeline_list_state: ListState,
    active_tab: DetailTab,
    selected_artifact_idx: usize,
    expanded_tools: HashSet<(usize, usize)>,
    expanded_thinking: HashSet<usize>,
    expanded_content: HashSet<usize>,
    loading_detail: bool,
    history: Vec<String>,
    history_idx: Option<usize>,
    search_open: bool,
    search_query: String,
    focus_handle: FocusHandle,
    titlebar_logo: Arc<Image>,
    sidebar_open: bool,
}

impl BrainViewerApp {
    /// Creates a new root view and scans `~/.gemini/antigravity`.
    pub fn new(cx: &mut Context<Self>) -> Self {
        let antigravity_dir = brain::default_antigravity_dir();
        let brain_dir = brain::default_brain_dir();
        let projects = antigravity_dir
            .as_deref()
            .map(brain::discover_projects)
            .unwrap_or_default();

        let titlebar_logo = Arc::new(Image::from_bytes(
            ImageFormat::Png,
            APP_TITLEBAR_ICON_PNG.to_vec(),
        ));

        let mut app = Self {
            brain_dir,
            projects,
            collapsed_projects: HashSet::new(),
            sidebar_rows: Vec::new(),
            selected_id: None,
            selected_summary: None,
            detail: None,
            timeline_list_state: ListState::new(0, ListAlignment::Top, px(300.0)),
            active_tab: DetailTab::Timeline,
            selected_artifact_idx: 0,
            expanded_tools: HashSet::new(),
            expanded_thinking: HashSet::new(),
            expanded_content: HashSet::new(),
            loading_detail: false,
            history: Vec::new(),
            history_idx: None,
            search_open: false,
            search_query: String::new(),
            focus_handle: cx.focus_handle(),
            titlebar_logo,
            sidebar_open: true,
        };
        app.rebuild_sidebar_rows();
        app
    }

    fn rebuild_sidebar_rows(&mut self) {
        let query = self.search_query.trim().to_lowercase();
        let mut rows = Vec::new();

        for proj in &self.projects {
            let filtered: Vec<&ConversationSummary> = proj
                .conversations
                .iter()
                .filter(|c| {
                    query.is_empty()
                        || c.title.to_lowercase().contains(&query)
                        || proj.name.to_lowercase().contains(&query)
                        || c.id.to_lowercase().contains(&query)
                })
                .collect();

            if filtered.is_empty() {
                continue;
            }

            let is_collapsed = query.is_empty() && self.collapsed_projects.contains(&proj.name);
            rows.push(SidebarRow::Project {
                name: proj.name.clone(),
                count: filtered.len(),
                is_collapsed,
            });

            if !is_collapsed {
                for conv in filtered {
                    rows.push(SidebarRow::Conversation {
                        id: conv.id.clone(),
                        title: conv.title.clone(),
                        short_time: conv.short_time.clone(),
                    });
                }
            }
        }

        self.sidebar_rows = rows;
    }

    fn find_summary(&self, id: &str) -> Option<ConversationSummary> {
        for proj in &self.projects {
            if let Some(conv) = proj.conversations.iter().find(|c| c.id == id) {
                return Some(conv.clone());
            }
        }
        None
    }

    fn select_conversation(&mut self, id: String, push_history: bool, cx: &mut Context<Self>) {
        if self.selected_id.as_deref() == Some(id.as_str()) {
            return;
        }
        let Some(summary) = self.find_summary(&id) else {
            return;
        };

        let path = summary.path.clone();
        self.selected_id = Some(id.clone());
        self.selected_summary = Some(summary);
        self.detail = None;
        self.loading_detail = true;
        self.timeline_list_state = ListState::new(0, ListAlignment::Top, px(300.0));
        self.selected_artifact_idx = 0;
        self.expanded_tools.clear();
        self.expanded_thinking.clear();
        self.expanded_content.clear();

        if push_history {
            if let Some(idx) = self.history_idx {
                self.history.truncate(idx + 1);
            }
            self.history.push(id.clone());
            self.history_idx = Some(self.history.len() - 1);
        }

        cx.spawn(async move |this, cx| {
            let detail = cx
                .background_executor()
                .spawn(async move { brain::load_conversation_detail(&path) })
                .await;

            let _ = this.update(cx, |app, cx| {
                if app.selected_id.as_deref() == Some(id.as_str()) {
                    app.timeline_list_state =
                        ListState::new(detail.steps.len(), ListAlignment::Top, px(300.0));
                    app.detail = Some(detail);
                    app.loading_detail = false;
                    cx.notify();
                }
            });
        })
        .detach();

        cx.notify();
    }

    fn can_go_back(&self) -> bool {
        matches!(self.history_idx, Some(idx) if idx > 0)
    }

    fn can_go_forward(&self) -> bool {
        matches!(self.history_idx, Some(idx) if idx + 1 < self.history.len())
    }

    fn go_back(&mut self, cx: &mut Context<Self>) {
        if let Some(idx) = self.history_idx
            && idx > 0
        {
            let new_idx = idx - 1;
            self.history_idx = Some(new_idx);
            let id = self.history[new_idx].clone();
            self.select_conversation(id, false, cx);
        }
    }

    fn go_forward(&mut self, cx: &mut Context<Self>) {
        if let Some(idx) = self.history_idx
            && idx + 1 < self.history.len()
        {
            let new_idx = idx + 1;
            self.history_idx = Some(new_idx);
            let id = self.history[new_idx].clone();
            self.select_conversation(id, false, cx);
        }
    }

    fn handle_key_down(
        &mut self,
        event: &KeyDownEvent,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.search_open {
            return;
        }
        let key = event.keystroke.key.as_str();
        match key {
            "escape" => {
                self.search_open = false;
                self.search_query.clear();
                self.rebuild_sidebar_rows();
                cx.notify();
            }
            "backspace" => {
                self.search_query.pop();
                self.rebuild_sidebar_rows();
                cx.notify();
            }
            _ => {
                if let Some(ch) = &event.keystroke.key_char
                    && !event.keystroke.modifiers.control
                    && !event.keystroke.modifiers.alt
                    && !event.keystroke.modifiers.platform
                {
                    self.search_query.push_str(ch);
                    self.rebuild_sidebar_rows();
                    cx.notify();
                }
            }
        }
    }

    fn render_titlebar(&self, window: &Window, cx: &mut Context<Self>) -> impl IntoElement {
        let is_maximized = window.is_maximized();
        let max_icon = if is_maximized {
            Icon::Copy
        } else {
            Icon::Square
        };
        let back_color = if self.can_go_back() {
            ZincDark::text_secondary()
        } else {
            ZincDark::text_muted()
        };
        let forward_color = if self.can_go_forward() {
            ZincDark::text_secondary()
        } else {
            ZincDark::text_muted()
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
                                    .when(self.can_go_back(), |el| {
                                        el.hover(|s| s.bg(ZincDark::bg_elevated()))
                                    })
                                    .on_click(cx.listener(|this, _, _, cx| this.go_back(cx)))
                                    .child(lucide_icon(Icon::ArrowLeft, 15.0, back_color)),
                            )
                            .child(
                                div()
                                    .id("nav-forward")
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(28.0))
                                    .rounded(px(6.0))
                                    .when(self.can_go_forward(), |el| {
                                        el.hover(|s| s.bg(ZincDark::bg_elevated()))
                                    })
                                    .on_click(cx.listener(|this, _, _, cx| this.go_forward(cx)))
                                    .child(lucide_icon(Icon::ArrowRight, 15.0, forward_color)),
                            )
                            .child(
                                div()
                                    .id("nav-search")
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(28.0))
                                    .rounded(px(6.0))
                                    .when(self.search_open, |el| el.bg(ZincDark::bg_elevated()))
                                    .hover(|s| s.bg(ZincDark::bg_elevated()))
                                    .on_click(cx.listener(|this, _, window, cx| {
                                        this.search_open = !this.search_open;
                                        if this.search_open {
                                            this.sidebar_open = true;
                                            this.focus_handle.focus(window);
                                        } else {
                                            this.search_query.clear();
                                        }
                                        this.rebuild_sidebar_rows();
                                        cx.notify();
                                    }))
                                    .child(lucide_icon(
                                        Icon::Search,
                                        15.0,
                                        if self.search_open {
                                            ZincDark::text_primary()
                                        } else {
                                            ZincDark::text_secondary()
                                        },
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

    fn render_sidebar_row(&self, ix: usize, cx: &mut Context<Self>) -> AnyElement {
        match &self.sidebar_rows[ix] {
            SidebarRow::Project {
                name,
                count,
                is_collapsed,
            } => {
                let proj_name = name.clone();
                let folder_icon = if *is_collapsed {
                    Icon::Folder
                } else {
                    Icon::FolderOpen
                };

                div()
                    .id(("proj-row", ix))
                    .flex()
                    .flex_row()
                    .items_center()
                    .justify_between()
                    .h(px(28.0))
                    .w_full()
                    .px(px(8.0))
                    .rounded(px(6.0))
                    .hover(|s| s.bg(ZincDark::bg_elevated()))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this.collapsed_projects.contains(&proj_name) {
                            this.collapsed_projects.remove(&proj_name);
                        } else {
                            this.collapsed_projects.insert(proj_name.clone());
                        }
                        this.rebuild_sidebar_rows();
                        cx.notify();
                    }))
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(px(7.0))
                            .overflow_hidden()
                            .child(lucide_icon(folder_icon, 13.0, ZincDark::text_secondary()))
                            .child(
                                div()
                                    .text_xs()
                                    .font_weight(gpui::FontWeight::MEDIUM)
                                    .text_color(ZincDark::text_secondary())
                                    .child(name.clone()),
                            ),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(ZincDark::text_muted())
                            .child(format!("{count}")),
                    )
                    .into_any_element()
            }
            SidebarRow::Conversation {
                id,
                title,
                short_time,
            } => {
                let conv_id = id.clone();
                let is_selected = self.selected_id.as_deref() == Some(conv_id.as_str());

                div()
                    .id(("conv-row", ix))
                    .flex()
                    .flex_row()
                    .items_center()
                    .justify_between()
                    .gap(px(8.0))
                    .h(px(28.0))
                    .w_full()
                    .pl(px(22.0))
                    .pr(px(8.0))
                    .rounded(px(7.0))
                    .when(is_selected, |s| s.bg(ZincDark::bg_elevated()))
                    .hover(|s| s.bg(ZincDark::bg_elevated()))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.select_conversation(conv_id.clone(), true, cx);
                    }))
                    .child(
                        div()
                            .flex_1()
                            .overflow_hidden()
                            .whitespace_nowrap()
                            .text_ellipsis()
                            .text_xs()
                            .text_color(if is_selected {
                                ZincDark::text_primary()
                            } else {
                                ZincDark::text_secondary()
                            })
                            .child(title.clone()),
                    )
                    .when(!short_time.is_empty(), |s| {
                        s.child(
                            div()
                                .text_xs()
                                .text_color(ZincDark::text_muted())
                                .child(short_time.clone()),
                        )
                    })
                    .into_any_element()
            }
        }
    }

    fn render_sidebar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let row_count = self.sidebar_rows.len();

        div()
            .flex()
            .flex_col()
            .w(px(260.0))
            .h_full()
            .bg(ZincDark::bg_shell())
            .px(px(10.0))
            .py(px(6.0))
            .gap(px(8.0))
            .when(self.search_open, |el| {
                el.child(
                    div()
                        .flex()
                        .flex_row()
                        .items_center()
                        .gap(px(8.0))
                        .px(px(10.0))
                        .py(px(6.0))
                        .rounded(px(8.0))
                        .bg(ZincDark::bg_base())
                        .border_1()
                        .border_color(ZincDark::border())
                        .child(lucide_icon(Icon::Search, 13.0, ZincDark::text_muted()))
                        .child(
                            div()
                                .flex_1()
                                .text_xs()
                                .text_color(if self.search_query.is_empty() {
                                    ZincDark::text_muted()
                                } else {
                                    ZincDark::text_primary()
                                })
                                .child(if self.search_query.is_empty() {
                                    "Filter conversations…".to_string()
                                } else {
                                    self.search_query.clone()
                                }),
                        ),
                )
            })
            .child(
                div()
                    .px(px(8.0))
                    .text_xs()
                    .font_weight(gpui::FontWeight::MEDIUM)
                    .text_color(ZincDark::text_muted())
                    .child("Projects"),
            )
            .child(
                uniform_list(
                    "sidebar-list",
                    row_count,
                    cx.processor(|this, range: Range<usize>, _window, cx| {
                        range
                            .map(|ix| this.render_sidebar_row(ix, cx))
                            .collect()
                    }),
                )
                .flex_1()
                .h_full(),
            )
    }

    fn render_main_content(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let container = div()
            .flex_1()
            .h_full()
            .flex()
            .flex_col()
            .bg(ZincDark::bg_base())
            .rounded(px(12.0))
            .border_1()
            .border_color(ZincDark::border())
            .overflow_hidden();

        let Some(summary) = &self.selected_summary else {
            let path_label = self
                .brain_dir
                .as_ref()
                .map(|p| p.display().to_string())
                .unwrap_or_else(|| "Not found".to_string());

            return container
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
                        .child(
                            "Select a conversation from the sidebar to inspect thoughts, transcripts, and artifacts.",
                        ),
                );
        };

        let detail = self.detail.as_ref();
        let steps_count = detail.map(|d| d.steps.len()).unwrap_or(0);
        let artifacts_count = detail.map(|d| d.artifacts.len()).unwrap_or(0);
        let raw_count = detail.map(|d| d.raw_lines.len()).unwrap_or(0);

        container
            .child(self.render_detail_header(summary, steps_count, artifacts_count, raw_count, cx))
            .child(if self.loading_detail {
                div()
                    .flex_1()
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_sm()
                    .text_color(ZincDark::text_muted())
                    .child("Loading conversation…")
                    .into_any_element()
            } else {
                match self.active_tab {
                    DetailTab::Timeline => self.render_timeline_tab(detail, cx),
                    DetailTab::Artifacts => {
                        self.render_artifacts_tab(detail, cx).into_any_element()
                    }
                    DetailTab::RawLogs => self.render_raw_logs_tab(detail, cx),
                }
            })
    }

    fn render_detail_header(
        &self,
        summary: &ConversationSummary,
        steps_count: usize,
        artifacts_count: usize,
        raw_count: usize,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .gap(px(10.0))
            .px(px(20.0))
            .pt(px(16.0))
            .pb(px(12.0))
            .border_b_1()
            .border_color(ZincDark::border())
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(4.0))
                    .child(
                        div()
                            .text_base()
                            .font_weight(gpui::FontWeight::SEMIBOLD)
                            .text_color(ZincDark::text_primary())
                            .child(summary.title.clone()),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(px(8.0))
                            .text_xs()
                            .text_color(ZincDark::text_muted())
                            .child(summary.workspace_name.clone())
                            .child("·")
                            .child(summary.id.clone()),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .gap(px(6.0))
                    .child(self.render_tab_button(
                        "tab-timeline",
                        DetailTab::Timeline,
                        Icon::ListTree,
                        format!("Timeline ({steps_count})"),
                        cx,
                    ))
                    .child(self.render_tab_button(
                        "tab-artifacts",
                        DetailTab::Artifacts,
                        Icon::FileText,
                        format!("Artifacts ({artifacts_count})"),
                        cx,
                    ))
                    .child(self.render_tab_button(
                        "tab-raw",
                        DetailTab::RawLogs,
                        Icon::Terminal,
                        format!("Raw Logs ({raw_count})"),
                        cx,
                    )),
            )
    }

    fn render_tab_button(
        &self,
        id: &'static str,
        tab: DetailTab,
        icon: Icon,
        label: String,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let is_active = self.active_tab == tab;
        div()
            .id(id)
            .flex()
            .flex_row()
            .items_center()
            .gap(px(6.0))
            .px(px(10.0))
            .py(px(5.0))
            .rounded(px(7.0))
            .when(is_active, |el| el.bg(ZincDark::bg_elevated()))
            .hover(|s| s.bg(ZincDark::bg_elevated()))
            .on_click(cx.listener(move |this, _, _, cx| {
                this.active_tab = tab;
                cx.notify();
            }))
            .child(lucide_icon(
                icon,
                13.0,
                if is_active {
                    ZincDark::text_primary()
                } else {
                    ZincDark::text_muted()
                },
            ))
            .child(
                div()
                    .text_xs()
                    .font_weight(gpui::FontWeight::MEDIUM)
                    .text_color(if is_active {
                        ZincDark::text_primary()
                    } else {
                        ZincDark::text_secondary()
                    })
                    .child(label),
            )
    }

    fn render_timeline_tab(
        &self,
        detail: Option<&ConversationDetail>,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let steps_len = detail.map(|d| d.steps.len()).unwrap_or(0);

        if steps_len == 0 {
            return div()
                .flex_1()
                .flex()
                .items_center()
                .justify_center()
                .text_sm()
                .text_color(ZincDark::text_muted())
                .child("No transcript steps found in this conversation.")
                .into_any_element();
        }

        div()
            .flex_1()
            .w_full()
            .p(px(20.0))
            .child(
                list(
                    self.timeline_list_state.clone(),
                    cx.processor(|this, ix: usize, _window, cx| {
                        let Some(detail) = &this.detail else {
                            return div().into_any_element();
                        };
                        let Some(step) = detail.steps.get(ix) else {
                            return div().into_any_element();
                        };
                        div()
                            .pb(px(12.0))
                            .child(this.render_timeline_step(step, cx))
                            .into_any_element()
                    }),
                )
                .size_full(),
            )
            .into_any_element()
    }

    fn render_timeline_step(
        &self,
        step: &TimelineStep,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let is_user = step.step_type == "USER_INPUT";
        let badge_color = if is_user {
            ZincDark::accent_blue()
        } else if !step.tool_calls.is_empty() {
            ZincDark::accent_emerald()
        } else {
            ZincDark::text_secondary()
        };

        let token_summary = match (step.input_tokens, step.output_tokens) {
            (Some(i), Some(o)) => Some(format!("in {i} · out {o}")),
            _ => None,
        };

        let step_idx = step.step_index;
        let thinking_expanded = self.expanded_thinking.contains(&step_idx);

        div()
            .flex()
            .flex_col()
            .gap(px(8.0))
            .p(px(14.0))
            .rounded_lg()
            .bg(ZincDark::bg_surface())
            .border_1()
            .border_color(ZincDark::border())
            .child(
                div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .justify_between()
                    .gap(px(8.0))
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(px(8.0))
                            .child(
                                div()
                                    .text_xs()
                                    .font_weight(gpui::FontWeight::SEMIBOLD)
                                    .text_color(badge_color)
                                    .child(format!("#{} {}", step.step_index, step.step_type)),
                            )
                            .when_some(step.model.clone(), |el, model| {
                                el.child(
                                    div()
                                        .text_xs()
                                        .text_color(ZincDark::text_muted())
                                        .child(model),
                                )
                            }),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(px(8.0))
                            .when_some(token_summary, |el, ts| {
                                el.child(
                                    div()
                                        .text_xs()
                                        .text_color(ZincDark::text_muted())
                                        .child(ts),
                                )
                            })
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(ZincDark::text_muted())
                                    .child(step.created_at.clone()),
                            ),
                    ),
            )
            .when_some(step.thinking.clone(), |el, thinking| {
                el.child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(6.0))
                        .p(px(10.0))
                        .rounded(px(6.0))
                        .bg(ZincDark::bg_base())
                        .border_1()
                        .border_color(ZincDark::border())
                        .child(
                            div()
                                .id(("thinking-toggle", step_idx))
                                .flex()
                                .flex_row()
                                .items_center()
                                .justify_between()
                                .child(
                                    div()
                                        .flex()
                                        .flex_row()
                                        .items_center()
                                        .gap(px(6.0))
                                        .child(lucide_icon(
                                            Icon::Brain,
                                            13.0,
                                            ZincDark::accent_amber(),
                                        ))
                                        .child(
                                            div()
                                                .text_xs()
                                                .font_weight(gpui::FontWeight::MEDIUM)
                                                .text_color(ZincDark::accent_amber())
                                                .child("Thinking"),
                                        ),
                                )
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    if this.expanded_thinking.contains(&step_idx) {
                                        this.expanded_thinking.remove(&step_idx);
                                    } else {
                                        this.expanded_thinking.insert(step_idx);
                                    }
                                    cx.notify();
                                }))
                                .child(lucide_icon(
                                    if thinking_expanded {
                                        Icon::ChevronDown
                                    } else {
                                        Icon::ChevronRight
                                    },
                                    13.0,
                                    ZincDark::text_muted(),
                                )),
                        )
                        .when(thinking_expanded, |inner| {
                            inner.child(
                                div()
                                    .text_xs()
                                    .text_color(ZincDark::text_secondary())
                                    .child(thinking),
                            )
                        }),
                )
            })
            .when(!step.tool_calls.is_empty(), |el| {
                el.children(step.tool_calls.iter().enumerate().map(|(tc_idx, tc)| {
                    let key = (step_idx, tc_idx);
                    let is_open = self.expanded_tools.contains(&key);
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(6.0))
                        .p(px(10.0))
                        .rounded(px(6.0))
                        .bg(ZincDark::bg_base())
                        .border_1()
                        .border_color(ZincDark::border())
                        .child(
                            div()
                                .id(("tool-toggle", step_idx * 1000 + tc_idx))
                                .flex()
                                .flex_row()
                                .items_center()
                                .justify_between()
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    if this.expanded_tools.contains(&key) {
                                        this.expanded_tools.remove(&key);
                                    } else {
                                        this.expanded_tools.insert(key);
                                    }
                                    cx.notify();
                                }))
                                .child(
                                    div()
                                        .flex()
                                        .flex_row()
                                        .items_center()
                                        .gap(px(6.0))
                                        .child(lucide_icon(
                                            Icon::Wrench,
                                            13.0,
                                            ZincDark::accent_emerald(),
                                        ))
                                        .child(
                                            div()
                                                .text_xs()
                                                .font_weight(gpui::FontWeight::MEDIUM)
                                                .text_color(ZincDark::text_primary())
                                                .child(tc.name.clone()),
                                        ),
                                )
                                .child(lucide_icon(
                                    if is_open {
                                        Icon::ChevronDown
                                    } else {
                                        Icon::ChevronRight
                                    },
                                    13.0,
                                    ZincDark::text_muted(),
                                )),
                        )
                        .when(is_open, |inner| {
                            inner.child(
                                div()
                                    .text_xs()
                                    .text_color(ZincDark::text_secondary())
                                    .child(tc.payload_pretty.clone()),
                            )
                        })
                }))
            })
            .when(!step.content.is_empty(), |el| {
                let is_long = step.content.chars().count() > 1200;
                let content_expanded = self.expanded_content.contains(&step_idx);
                let display_text = if is_long && !content_expanded {
                    let truncated: String = step.content.chars().take(1200).collect();
                    format!("{truncated}…")
                } else {
                    step.content.clone()
                };

                el.child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(6.0))
                        .child(
                            div()
                                .text_sm()
                                .text_color(ZincDark::text_primary())
                                .child(display_text),
                        )
                        .when(is_long, |inner| {
                            inner.child(
                                div()
                                    .id(("content-toggle", step_idx))
                                    .text_xs()
                                    .text_color(ZincDark::accent_blue())
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        if this.expanded_content.contains(&step_idx) {
                                            this.expanded_content.remove(&step_idx);
                                        } else {
                                            this.expanded_content.insert(step_idx);
                                        }
                                        cx.notify();
                                    }))
                                    .child(if content_expanded {
                                        "Show less"
                                    } else {
                                        "Show full content"
                                    }),
                            )
                        }),
                )
            })
            .into_any_element()
    }

    fn render_artifacts_tab(
        &self,
        detail: Option<&ConversationDetail>,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let artifacts = detail.map(|d| d.artifacts.as_slice()).unwrap_or(&[]);
        if artifacts.is_empty() {
            return div()
                .flex_1()
                .flex()
                .items_center()
                .justify_center()
                .text_sm()
                .text_color(ZincDark::text_muted())
                .child("No artifacts or scratch files in this conversation.");
        }

        let active_idx = self.selected_artifact_idx.min(artifacts.len() - 1);
        let active_artifact = &artifacts[active_idx];

        div()
            .flex_1()
            .w_full()
            .flex()
            .flex_col()
            .p(px(20.0))
            .gap(px(12.0))
            .overflow_hidden()
            .child(
                div()
                    .flex()
                    .flex_row()
                    .flex_wrap()
                    .gap(px(6.0))
                    .children(artifacts.iter().enumerate().map(|(idx, art)| {
                        let is_selected = idx == active_idx;
                        div()
                            .id(("artifact-pill", idx))
                            .px(px(10.0))
                            .py(px(5.0))
                            .rounded(px(6.0))
                            .bg(if is_selected {
                                ZincDark::bg_elevated()
                            } else {
                                ZincDark::bg_surface()
                            })
                            .border_1()
                            .border_color(ZincDark::border())
                            .text_xs()
                            .text_color(if is_selected {
                                ZincDark::text_primary()
                            } else {
                                ZincDark::text_secondary()
                            })
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.selected_artifact_idx = idx;
                                cx.notify();
                            }))
                            .child(art.name.clone())
                    })),
            )
            .child(
                div()
                    .id("artifact-content-scroll")
                    .flex_1()
                    .w_full()
                    .overflow_y_scroll()
                    .p(px(16.0))
                    .rounded_lg()
                    .bg(ZincDark::bg_surface())
                    .border_1()
                    .border_color(ZincDark::border())
                    .text_sm()
                    .text_color(ZincDark::text_primary())
                    .child(active_artifact.content.clone()),
            )
    }

    fn render_raw_logs_tab(
        &self,
        detail: Option<&ConversationDetail>,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let lines_len = detail.map(|d| d.raw_lines.len()).unwrap_or(0);
        if lines_len == 0 {
            return div()
                .flex_1()
                .flex()
                .items_center()
                .justify_center()
                .text_sm()
                .text_color(ZincDark::text_muted())
                .child("No raw log lines available.")
                .into_any_element();
        }

        div()
            .flex_1()
            .w_full()
            .p(px(20.0))
            .child(
                uniform_list(
                    "raw-logs-list",
                    lines_len,
                    cx.processor(|this, range: Range<usize>, _window, _cx| {
                        let Some(detail) = &this.detail else {
                            return Vec::new();
                        };
                        range
                            .filter_map(|ix| {
                                detail.raw_lines.get(ix).map(|line| {
                                    let preview: String = line.chars().take(220).collect();
                                    div()
                                        .h(px(34.0))
                                        .w_full()
                                        .px(px(10.0))
                                        .flex()
                                        .items_center()
                                        .overflow_hidden()
                                        .border_b_1()
                                        .border_color(ZincDark::border())
                                        .text_xs()
                                        .text_color(ZincDark::text_secondary())
                                        .child(format!("[{}] {}", ix + 1, preview))
                                })
                            })
                            .collect()
                    }),
                )
                .size_full(),
            )
            .into_any_element()
    }
}

impl Render for BrainViewerApp {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .track_focus(&self.focus_handle)
            .on_key_down(cx.listener(Self::handle_key_down))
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
                    .overflow_hidden()
                    .flex()
                    .flex_row()
                    .pr(px(10.0))
                    .pb(px(10.0))
                    .when(self.sidebar_open, |el| el.child(self.render_sidebar(cx)))
                    .when(!self.sidebar_open, |el| {
                        el.child(div().w(px(10.0)).h_full().bg(ZincDark::bg_shell()))
                    })
                    .child(self.render_main_content(cx)),
            )
    }
}
