fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "check_health",
            "load_connection",
            "choose_local",
            "start_local",
            "detect_ollama",
            "load_local_models",
            "save_local_models",
            "probe_ollama_model",
            "open_server",
            "cache_snapshot",
            "secrets_get",
            "secrets_set",
            "secrets_delete",
            "secrets_status",
            "secrets_unlock",
            "begin_browser_sign_in",
            "check_update",
            "install_update",
            "load_update_channel",
            "save_update_channel",
        ]),
    ))
    .expect("failed to run tauri-build");
}
