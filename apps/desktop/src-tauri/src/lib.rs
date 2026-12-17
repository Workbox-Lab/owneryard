mod health;
mod origin;
mod store;

use std::path::PathBuf;
use std::sync::Mutex;

use health::HealthReport;
use store::{ConnectionFile, Mode};
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::webview::PageLoadEvent;
use tauri::{
    ipc::CapabilityBuilder, AppHandle, Manager, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use url::Url;

const OFFLINE_JS: &str = include_str!("../scripts/offline.js");
const SNAPSHOT_JS: &str = include_str!("../scripts/snapshot.js");

struct AppState {
    path: PathBuf,
    inner: Mutex<ConnectionFile>,
}

impl AppState {
    fn lock(&self) -> std::sync::MutexGuard<'_, ConnectionFile> {
        self.inner.lock().unwrap_or_else(|err| err.into_inner())
    }

    fn persist(&self, file: &ConnectionFile) -> Result<(), String> {
        store::save(&self.path, file)
    }
}

/// Starts the desktop shell. Connect mode is the only mode that opens a server.
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            check_health,
            load_connection,
            choose_local,
            open_server,
            cache_snapshot
        ])
        .setup(|app| {
            let path = config_file(app.handle())?;
            let loaded = store::load(&path);
            app.manage(AppState {
                path,
                inner: Mutex::new(loaded),
            });
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Tallyhand")
                    .inner_size(1100.0, 800.0)
                    .initialization_script(OFFLINE_JS)
                    .build()?;
            install_menu(app.handle(), &window)?;
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            let state = webview.state::<AppState>();
            let server = state.lock().active_server();
            let Some(server) = server else {
                return;
            };
            if !origin::origin_allowed(payload.url().as_str(), &server) {
                return;
            }
            let _ = webview.eval(SNAPSHOT_JS);
        })
        .run(tauri::generate_context!())
        .expect("the desktop shell stopped");
}

#[cfg(test)]
mod script_tests {
    #[test]
    fn offline_script_disables_approve_and_propose() {
        let script = include_str!("../scripts/offline.js");
        assert!(script.contains("offline"));
        assert!(script.contains("approve"));
        assert!(script.contains("propose"));
        assert!(script.contains("\"send\""));
        assert!(script.contains("disabled"));
    }
}

#[tauri::command]
async fn check_health(url: String) -> Result<HealthReport, String> {
    health::fetch_health(&url).await
}

#[tauri::command]
fn load_connection(state: State<'_, AppState>) -> ConnectionFile {
    state.lock().clone()
}

#[tauri::command]
fn choose_local(state: State<'_, AppState>) -> Result<ConnectionFile, String> {
    let mut file = state.lock();
    file.mode = Mode::Local;
    state.persist(&file)?;
    Ok(file.clone())
}

#[tauri::command]
async fn open_server(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    url: String,
    name: String,
) -> Result<(), String> {
    let plan = health::plan_connect(&url).await?;
    let pattern = {
        let mut file = state.lock();
        let pattern = store::activate(&mut file, &url, &name)?;
        state.persist(&file)?;
        pattern
    };
    grant_origin(&app, &pattern)?;
    window
        .navigate(plan.navigate)
        .map_err(|_| "The server page could not be opened".to_string())?;
    Ok(())
}

#[tauri::command]
fn cache_snapshot(
    window: WebviewWindow,
    state: State<'_, AppState>,
    screens: Vec<store::CachedScreen>,
) -> Result<(), String> {
    let current = window.url().map_err(|_| "origin denied".to_string())?;
    let mut file = state.lock();
    store::remember(&mut file, screens, current.as_str())?;
    state.persist(&file)?;
    Ok(())
}

/// Remote capability for the active server only. The local shell is excluded.
fn grant_origin(app: &AppHandle, pattern: &str) -> Result<(), String> {
    let id: String = pattern
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .collect();
    let capability = CapabilityBuilder::new(format!("connect-{id}"))
        .window("main")
        .local(false)
        .remote(pattern.to_string())
        .permission("allow-cache-snapshot");
    match app.add_capability(capability) {
        Ok(()) => Ok(()),
        Err(err) => {
            let text = err.to_string();
            if text.to_lowercase().contains("already") {
                Ok(())
            } else {
                Err(text)
            }
        }
    }
}

fn install_menu(app: &AppHandle, window: &WebviewWindow) -> tauri::Result<()> {
    let servers = MenuItem::with_id(app, "servers", "Servers", true, None::<&str>)?;
    let connection = Submenu::with_items(app, "Connection", true, &[&servers])?;
    let menu = Menu::with_items(app, &[&connection])?;
    window.set_menu(menu)?;
    let target = window.clone();
    app.on_menu_event(move |_app, event| {
        if event.id() == "servers" {
            let _ = show_shell(&target);
        }
    });
    Ok(())
}

/// Returns to the local shell without giving that command to the remote page.
fn show_shell(window: &WebviewWindow) -> Result<(), String> {
    let mut url = shell_url(&window.app_handle())?;
    url.query_pairs_mut().append_pair("stay", "1");
    window
        .navigate(url)
        .map_err(|_| "The server list could not be opened".to_string())
}

fn shell_url(app: &AppHandle) -> Result<Url, String> {
    if let Some(dev) = app.config().build.dev_url.clone() {
        return Ok(dev);
    }
    Url::parse("http://tauri.localhost/").map_err(|_| "The shell URL is missing".to_string())
}

fn config_file(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("TALLYHAND_DESKTOP_CONFIG") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed).join("connection.json"));
        }
    }
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|_| "The config folder is missing".to_string())?;
    Ok(dir.join("connection.json"))
}
