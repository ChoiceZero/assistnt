fn main() {
    // jarvis-cli says the version of the application, which is the one in package.json.
    println!("cargo:rerun-if-changed=../package.json");
    let package: serde_json::Value = serde_json::from_str(&std::fs::read_to_string("../package.json").expect("package.json")).expect("package.json");
    println!("cargo:rustc-env=JARVIS_VERSION={}", package["version"].as_str().expect("version"));
    // Listing the commands makes each one need a permission, granted in capabilities/main.json to our window alone.
    let commands = &[
        "host_state", "act", "cancel_agents", "cancel_chat", "power_failure", "allow_edits", "autostart", "pick_workspace", "add_app", "remove_app", "set_secret",
        "core_token", "sync_core", "find_programs", "start_infra", "stop_infra", "quit", "open_link", "opened_window", "dock_window", "save_export", "clear_computer", "ask_again",
    ];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands)))
        .expect("tauri-build");
}
