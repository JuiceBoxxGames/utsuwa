//! Runs the packaged frontend in two real webviews. No test commands or
//! initialization scripts are linked into the distributed application.
#[path = "../src/recovery.rs"]
mod recovery;
use std::{path::PathBuf, thread, time::Duration};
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

// The optional rollback test uses the released frontend on this same isolated
// origin. Only its two pages and immutable JS, CSS and font files are needed.
fn release_assets(
    root: &std::path::Path,
    uri: &tauri::http::Uri,
) -> Option<(Vec<u8>, &'static str)> {
    if uri.query() == Some("v0.23.1") {
        let page = match uri.path() {
            "/app/settings/data" => "app/settings/data.html",
            "/app/settings/persona" => "app/settings/persona.html",
            _ => return None,
        };
        return Some((std::fs::read(root.join(page)).ok()?, "text/html"));
    }
    let relative = uri.path().strip_prefix("/_app/immutable/")?;
    let mime = match relative.rsplit_once('.')?.1 {
        "js" => "text/javascript",
        "css" => "text/css",
        "woff2" => "font/woff2",
        _ => return None,
    };
    let assets = root.join("_app/immutable").canonicalize().ok()?;
    let file = assets.join(relative).canonicalize().ok()?;
    if !file.starts_with(assets) {
        return None;
    }
    Some((std::fs::read(file).ok()?, mime))
}

fn main() {
    // Earlier macOS versions lack per-profile WebKit storage. Never let the
    // destructive rollback fixture fall back to the default data store.
    #[cfg(target_os = "macos")]
    {
        let version = std::process::Command::new("/usr/bin/sw_vers")
            .arg("-productVersion")
            .output()
            .expect("Cannot verify WebKit profile support");
        assert!(
            String::from_utf8_lossy(&version.stdout)
                .split('.')
                .next()
                .and_then(|v| v.parse::<u32>().ok())
                .is_some_and(|major| major >= 14),
            "The isolated profile test requires macOS 14 or newer"
        );
    }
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
    let release_dir = std::env::var_os("UTSUWA_TEST_RELEASE").map(PathBuf::from);
    if let Some(dir) = &release_dir {
        assert!(
            dir.join("app/settings/persona.html").is_file(),
            "Build v0.23.1 before the rollback check"
        );
    }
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
            let rollback = release_dir.is_some();
            let first_run = rollback && std::env::var_os("UTSUWA_TEST_FIRST_RUN").is_some();
            let legacy = !rollback && std::env::var_os("UTSUWA_TEST_PERSONAS").is_some();
            for label in ["main", "overlay"] {
                if rollback && label == "overlay" {
                    continue;
                }
                let script = format!(
                    "(() => {{const surface='{label}', rollback={rollback}, legacy={legacy}, firstRun={first_run};\n{seed}\n{scenario}\n}})();"
                );
                let builder =
                    WebviewWindowBuilder::new(app, label, WebviewUrl::App("robots.txt".into()))
                        .title("Utsuwa disposable profile test")
                        .visible(label == "main" && std::env::var_os("GITHUB_ACTIONS").is_some())
                        .background_throttling(
                            tauri::utils::config::BackgroundThrottlingPolicy::Throttle,
                        )
                        .inner_size(1050., 800.)
                        .initialization_script(script);
                let builder = if let Some(root) = release_dir.clone() {
                    builder.on_web_resource_request(move |request, response| {
                        if let Some((data, kind)) = release_assets(&root, request.uri()) {
                            *response.body_mut() = data.into();
                            response.headers_mut().insert(tauri::http::header::CONTENT_TYPE, tauri::http::HeaderValue::from_static(kind));
                        }
                    })
                } else {
                    builder
                };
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
