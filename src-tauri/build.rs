fn main() {
    // Listing the commands makes each one need a permission, granted in capabilities/main.json to our window alone.
    let commands = &[
        "host_state", "act", "cancel_agents", "allow_edits", "autostart", "pick_workspace", "add_app", "remove_app", "set_secret",
        "core_token", "sync_core", "start_infra", "open_link", "save_export", "clear_computer", "ask_again",
    ];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands)))
        .expect("tauri-build");
}
