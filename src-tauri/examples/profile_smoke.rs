//! Runs the packaged frontend in two real webviews. No test commands or
//! initialization scripts are linked into the distributed application.
#[path = "../src/recovery.rs"]
mod recovery;
use std::{thread, time::Duration};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
fn probe_progress(message: String) {
    println!("profile test: {message}");
}

#[tauri::command]
async fn probe_done(
    app: tauri::AppHandle,
    error: String,
    token: tauri::State<'_, [u8; 16]>,
) -> Result<(), String> {
    let passed = error.is_empty();
    if !passed {
        eprintln!("profile test failed: {error}");
    }
    for window in app.webview_windows().values() {
        let _ = window.destroy();
    }
    #[cfg(target_os = "macos")]
    let _ = app.remove_profile(*token).await;
    #[cfg(not(target_os = "macos"))]
    let _ = token;
    if let Ok(dir) = app.path().app_local_data_dir() {
        if dir
            .file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with("com.utsuwa.profiletest."))
        {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
    if passed {
        println!("Native profile smoke test passed");
    }
    std::process::exit(if passed { 0 } else { 1 });
}

fn main() {
    assert!(
        !tauri::is_dev(),
        "Build with --features tauri/custom-protocol"
    );
    let mut context = tauri::generate_context!();
    let mut token = [0u8; 16];
    use ring::rand::{SecureRandom, SystemRandom};
    SystemRandom::new().fill(&mut token).unwrap();
    let test_id = format!("com.utsuwa.profiletest.{:032x}", u128::from_le_bytes(token));
    let config = context.config_mut();
    config.identifier = test_id.clone();
    config.app.windows.clear();
    config.build.dev_url = None;
    let seed = include_str!("../../tests/desktop/legacy-save.js");
    let scenario = include_str!("../../tests/desktop/profiles.js");
    thread::spawn(|| {
        thread::sleep(Duration::from_secs(150));
        eprintln!("Timed out waiting for native profile checks");
        std::process::exit(1);
    });
    tauri::Builder::default()
        .manage(token)
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            probe_progress,
            probe_done,
            recovery::profile_backup_write,
            recovery::profile_backup_read,
            recovery::profile_backup_finish,
            recovery::profile_backup_list,
            recovery::profile_backup_remove
        ])
        .setup(move |app| {
            assert_eq!(app.config().identifier, test_id);
            for label in ["main", "overlay"] {
                let script =
                    format!("(() => {{const surface='{label}';\n{seed}\n{scenario}\n}})();");
                let builder =
                    WebviewWindowBuilder::new(app, label, WebviewUrl::App("robots.txt".into()))
                        .title("Utsuwa disposable profile test")
                        .visible(label == "main" && std::env::var_os("GITHUB_ACTIONS").is_some())
                        .background_throttling(
                            tauri::utils::config::BackgroundThrottlingPolicy::Throttle,
                        )
                        .inner_size(1050., 800.)
                        .initialization_script(script);
                #[cfg(not(target_os = "macos"))]
                let builder =
                    builder.data_directory(app.path().app_local_data_dir()?.join("webview"));
                #[cfg(any(target_os = "macos", target_os = "windows"))]
                let builder = builder.profile_identifier(token);
                builder.build()?;
            }
            Ok(())
        })
        .build(context)
        .expect("failed to build disposable webviews")
        .run(|_, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                api.prevent_exit();
            }
        });
}
