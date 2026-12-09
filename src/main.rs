mod app;
mod assets;
mod brain;
mod theme;

use std::borrow::Cow;

use gpui::{
    App, AppContext, Application, Bounds, TitlebarOptions, WindowBounds, WindowOptions, point, px,
    size,
};

use crate::app::BrainViewerApp;
use crate::assets::AppAssets;

const GOOGLE_SANS_TTF: &[u8] = include_bytes!("../public/fonts/GoogleSans.ttf");

fn main() {
    Application::new()
        .with_assets(AppAssets)
        .run(|cx: &mut App| {
            let _ = cx
                .text_system()
                .add_fonts(vec![Cow::Borrowed(GOOGLE_SANS_TTF)]);

            let bounds = Bounds::centered(None, size(px(1080.0), px(720.0)), cx);
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                titlebar: Some(TitlebarOptions {
                    title: Some("Inagy".into()),
                    appears_transparent: true,
                    traffic_light_position: Some(point(px(12.0), px(12.0))),
                }),
                ..Default::default()
            };

            cx.open_window(options, |_, cx| cx.new(|_| BrainViewerApp::new()))
                .expect("failed to open main window");
        });
}
