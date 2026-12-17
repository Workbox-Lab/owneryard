fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "check_health",
            "load_connection",
            "choose_local",
            "open_server",
            "cache_snapshot",
        ]),
    ))
    .expect("failed to run tauri-build");
}
