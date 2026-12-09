fn main() {
    #[cfg(target_os = "windows")]
    {
        println!("cargo:rerun-if-changed=public/icon.ico");
        let mut res = winres::WindowsResource::new();
        res.set_icon("public/icon.ico");
        res.compile().expect("failed to compile Windows icon resource");
    }
}
