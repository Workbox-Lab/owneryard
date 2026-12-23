mod backup;
mod deeplink;
mod health;
mod ledger;
mod local_books;
mod ollama;
mod origin;
mod secrets;
mod sidecar;
mod store;
mod update;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use health::HealthReport;
use secrets::Vault;
use store::{ConnectionFile, Mode};
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::webview::PageLoadEvent;
use tauri::{
    ipc::CapabilityBuilder, AppHandle, Manager, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_updater::UpdaterExt;
use url::Url;

const OFFLINE_JS: &str = include_str!("../scripts/offline.js");
const SNAPSHOT_JS: &str = include_str!("../scripts/snapshot.js");

struct AppState {
    path: PathBuf,
    inner: Mutex<ConnectionFile>,
}

struct SecretState {
    inner: Mutex<Vault>,
}

struct ShellHome {
    url: Mutex<Url>,
    captured: AtomicBool,
}

impl AppState {
    fn lock(&self) -> std::sync::MutexGuard<'_, ConnectionFile> {
        self.inner.lock().unwrap_or_else(|err| err.into_inner())
    }

    fn persist(&self, file: &ConnectionFile) -> Result<(), String> {
        store::save(&self.path, file)
    }
}

impl SecretState {
    fn lock(&self) -> std::sync::MutexGuard<'_, Vault> {
        self.inner.lock().unwrap_or_else(|err| err.into_inner())
    }
}

/// Starts the desktop shell. Local mode starts a loopback sidecar.
pub fn run() {
    #[cfg(unix)]
    sidecar::block_quit_signals();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            check_health,
            load_connection,
            choose_local,
            start_local,
            local_list_proposals,
            local_create_proposal,
            local_approve_proposal,
            local_read_audit,
            detect_ollama,
            load_local_models,
            save_local_models,
            probe_ollama_model,
            open_server,
            cache_snapshot,
            secrets_get,
            secrets_set,
            secrets_delete,
            secrets_status,
            secrets_unlock,
            begin_browser_sign_in,
            check_update,
            install_update,
            load_update_channel,
            save_update_channel
        ])
        .setup(|app| {
            let path = config_file(app.handle())?;
            let loaded = store::load(&path);
            app.manage(AppState {
                path: path.clone(),
                inner: Mutex::new(loaded),
            });
            let dir = path
                .parent()
                .map(std::path::Path::to_path_buf)
                .ok_or("The config folder is missing")?;
            let service = app.config().identifier.clone();
            let mut vault = secrets::open_vault(&dir, &service);
            if !vault.locked() {
                let _ = secrets::ensure_master_key(&mut vault);
            }
            app.manage(SecretState {
                inner: Mutex::new(vault),
            });
            app.manage(sidecar::Control::new());
            #[cfg(unix)]
            watch_quit_signals(app.handle().clone());
            register_scheme(app.handle());
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Tallyhand")
                    .inner_size(1100.0, 800.0)
                    .initialization_script(OFFLINE_JS)
                    .build()?;
            let home = window
                .url()
                .map_err(|_| "The shell URL is missing".to_string())?;
            app.manage(ShellHome {
                url: Mutex::new(home),
                captured: AtomicBool::new(false),
            });
            install_menu(app.handle(), &window)?;
            let handle = app.handle().clone();
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    accept_deep_link(&handle, url.as_str());
                }
            }
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    accept_deep_link(&handle, url.as_str());
                }
            });
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            if let Some(home) = webview.try_state::<ShellHome>() {
                if !home.captured.swap(true, Ordering::SeqCst) {
                    *home.url.lock().unwrap_or_else(|err| err.into_inner()) = payload.url().clone();
                }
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
        .build(tauri::generate_context!())
        .expect("the desktop shell stopped");
    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(control) = app.try_state::<sidecar::Control>() {
                sidecar::request_stop(&control);
            }
        }
    });
}

#[cfg(test)]
mod script_tests {
    #[test]
    fn registered_commands_have_no_secret_list() {
        let source = include_str!("../build.rs");
        assert!(source.contains("secrets_get"));
        assert!(source.contains("secrets_set"));
        assert!(source.contains("secrets_delete"));
        assert!(!source.contains("secrets_list"));
    }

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
async fn start_local(
    app: AppHandle,
    state: State<'_, AppState>,
    secrets: State<'_, SecretState>,
    control: State<'_, sidecar::Control>,
) -> Result<sidecar::LocalReport, String> {
    {
        let mut file = state.lock();
        file.mode = Mode::Local;
        state.persist(&file)?;
    }
    let token = loopback_token(&secrets)?;
    let data = data_dir(&app)?;
    let api_key = bigcapital_api_key(&secrets);
    let prep = ledger::prepare(&data, &api_key).await;
    let resources = app.path().resource_dir().ok();
    let mut report = match sidecar::launch(
        &data,
        &token,
        &control,
        &sidecar::LedgerConnection {
            base_url: prep.base_url.clone(),
            api_key: prep.api_key.clone(),
        },
        resources.as_deref(),
    )
    .await
    {
        Ok(report) => report,
        Err(message) => sidecar::LocalReport {
            running: false,
            url: String::new(),
            log_path: String::new(),
            error: message,
            ledger_message: String::new(),
        },
    };
    report.ledger_message = prep.message;
    Ok(report)
}

#[tauri::command]
async fn detect_ollama() -> ollama::OllamaReport {
    ollama::detect().await
}

#[tauri::command]
async fn load_local_models(app: AppHandle) -> Result<ollama::LocalModels, String> {
    let path = models_file(&app)?;
    let saved = ollama::load_models(&path);
    let report = ollama::detect().await;
    if !report.reachable {
        return Ok(saved);
    }
    Ok(ollama::defaults(&report.models, &saved))
}

#[tauri::command]
async fn save_local_models(
    app: AppHandle,
    choice: ollama::LocalModels,
) -> Result<ollama::LocalModels, String> {
    let report = ollama::detect().await;
    if !report.reachable {
        return Err(ollama::missing_message());
    }
    let accepted = ollama::accept_choice(&report.models, &choice)?;
    let path = models_file(&app)?;
    ollama::save_models(&path, &accepted)?;
    Ok(accepted)
}

#[tauri::command]
async fn probe_ollama_model(model: String) -> Result<ollama::ProbeReport, String> {
    ollama::probe(&model).await
}

#[tauri::command]
fn load_update_channel(app: AppHandle) -> Result<String, String> {
    let path = updater_path(&app)?;
    let file = update::load_update_file(&path);
    Ok(match file.channel {
        update::Channel::Stable => "stable".to_string(),
        update::Channel::Beta => "beta".to_string(),
    })
}

#[tauri::command]
fn save_update_channel(app: AppHandle, channel: String) -> Result<String, String> {
    let parsed = update::parse_channel(&channel)?;
    let path = updater_path(&app)?;
    let mut file = update::load_update_file(&path);
    file.channel = parsed;
    update::save_update_file(&path, &file)?;
    load_update_channel(app)
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<update::UpdateReport, String> {
    let pubkey = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|value| value.get("pubkey"))
        .and_then(|value| value.as_str())
        .unwrap_or("");
    if let Err(message) = update::configured_pubkey(pubkey) {
        return Ok(update::UpdateReport {
            available: false,
            version: String::new(),
            message,
        });
    }
    let path = updater_path(&app)?;
    let mut file = update::load_update_file(&path);
    let now = unix_now();
    if !update::should_check(file.last_check_unix, now, true) {
        return Ok(update::UpdateReport {
            available: false,
            version: String::new(),
            message: String::new(),
        });
    }
    file.last_check_unix = now;
    update::save_update_file(&path, &file)?;
    match plugin_check(&app, file.channel).await {
        Ok(Some(version)) => Ok(update::UpdateReport {
            available: true,
            version,
            message: "Update available → Restart to update".to_string(),
        }),
        Ok(None) => Ok(update::UpdateReport {
            available: false,
            version: String::new(),
            message: "No signed update is available.".to_string(),
        }),
        Err(_) => Ok(update::UpdateReport {
            available: false,
            version: String::new(),
            message: update::missing_feed_message(),
        }),
    }
}

#[tauri::command]
async fn install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    control: State<'_, sidecar::Control>,
) -> Result<update::UpdateReport, String> {
    let pubkey = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|value| value.get("pubkey"))
        .and_then(|value| value.as_str())
        .unwrap_or("");
    update::configured_pubkey(pubkey)?;
    let mode = state.lock().mode.clone();
    if mode == Mode::Local {
        let url = control
            .url
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clone();
        let token = control
            .token
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clone();
        if url.is_empty() || token.is_empty() {
            return Err(
                "The local backend did not report idle, so the update was not installed."
                    .to_string(),
            );
        }
        update::wait_until_idle(&url, &token, 200).await?;
        sidecar::request_stop(&control);
        let data = data_dir(&app)?;
        if let Err(message) = backup::backup_local(&data) {
            return Err(message);
        }
    }
    let channel = update::load_update_file(&updater_path(&app)?).channel;
    let updater = updater_for(&app, channel)?;
    let Some(pending) = updater
        .check()
        .await
        .map_err(|_| update::missing_feed_message())?
    else {
        return Err("No signed update is available.".to_string());
    };
    pending
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|_| "The update signature was rejected.".to_string())?;
    app.restart();
}

async fn plugin_check(app: &AppHandle, channel: update::Channel) -> Result<Option<String>, String> {
    let updater = updater_for(app, channel)?;
    match updater.check().await {
        Ok(Some(update)) => Ok(Some(update.version)),
        Ok(None) => Ok(None),
        Err(_) => Err(update::missing_feed_message()),
    }
}

fn updater_for(
    app: &AppHandle,
    channel: update::Channel,
) -> Result<tauri_plugin_updater::Updater, String> {
    let endpoint =
        Url::parse(&update::feed_url(channel)).map_err(|_| update::missing_feed_message())?;
    app.updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|_| update::missing_feed_message())?
        .build()
        .map_err(|_| update::missing_key_message())
}

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

fn updater_path(app: &AppHandle) -> Result<PathBuf, String> {
    let config = config_file(app)?;
    let dir = config
        .parent()
        .ok_or_else(|| "The config folder is missing".to_string())?;
    Ok(update::update_file(dir))
}

fn bigcapital_api_key(secrets: &SecretState) -> String {
    let mut vault = secrets.lock();
    match vault.get("bigcapital-api-key") {
        Ok(value) => value,
        Err(_) => String::new(),
    }
}

fn loopback_token(secrets: &SecretState) -> Result<String, String> {
    let mut vault = secrets.lock();
    if let Ok(token) = vault.get("local-token") {
        if !token.is_empty() {
            return Ok(token);
        }
    }
    let token = sidecar::random_token()?;
    let _ = vault.set("local-token", &token);
    Ok(token)
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("TALLYHAND_DESKTOP_DATA") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    app.path()
        .app_data_dir()
        .map_err(|_| "The data folder is missing".to_string())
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
fn secrets_status(state: State<'_, SecretState>) -> secrets::SecretsStatus {
    state.lock().status()
}

#[tauri::command]
fn secrets_unlock(state: State<'_, SecretState>, passphrase: String) -> Result<(), String> {
    let mut vault = state.lock();
    vault.unlock(&passphrase).map_err(secrets::public_message)?;
    secrets::ensure_master_key(&mut vault).map_err(secrets::public_message)?;
    Ok(())
}

#[tauri::command]
fn secrets_get(state: State<'_, SecretState>, name: String) -> Result<String, String> {
    state.lock().get(&name).map_err(secrets::public_message)
}

#[tauri::command]
fn secrets_set(state: State<'_, SecretState>, name: String, secret: String) -> Result<(), String> {
    state
        .lock()
        .set(&name, &secret)
        .map_err(secrets::public_message)
}

#[tauri::command]
fn secrets_delete(state: State<'_, SecretState>, name: String) -> Result<(), String> {
    state.lock().delete(&name).map_err(secrets::public_message)
}

#[tauri::command]
async fn begin_browser_sign_in(
    state: State<'_, AppState>,
    url: String,
    name: String,
) -> Result<(), String> {
    let _plan = health::plan_connect(&url).await?;
    let scheme = deeplink::configured_scheme()?;
    let target = deeplink::browser_sign_in_target(&url, &scheme)?;
    {
        let mut file = state.lock();
        let _pattern = store::activate(&mut file, &url, &name)?;
        state.persist(&file)?;
    }
    deeplink::open_browser(&target)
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

fn register_scheme(app: &AppHandle) {
    #[cfg(target_os = "linux")]
    if let Ok(scheme) = deeplink::configured_scheme() {
        if let Err(err) = app.deep_link().register(scheme) {
            eprintln!("deep link scheme was not registered: {err}");
        }
    }
    let _ = app;
}

/// Brings the webview back to the saved server. The callback query is dropped.
fn accept_deep_link(app: &AppHandle, raw: &str) {
    let Ok(scheme) = deeplink::configured_scheme() else {
        return;
    };
    if deeplink::accept_callback(&scheme, raw).is_err() {
        return;
    }
    let (pattern, server) = {
        let state = app.state::<AppState>();
        let file = state.lock();
        (file.allowed_pattern.clone(), file.active_server())
    };
    let Some(server) = server else {
        return;
    };
    if let Some(pattern) = pattern {
        let _ = grant_origin(app, &pattern);
    }
    let Ok(target) = deeplink::return_url(&server) else {
        return;
    };
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.navigate(target);
    }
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
    if let Some(home) = app.try_state::<ShellHome>() {
        return Ok(home
            .url
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clone());
    }
    if let Some(dev) = app.config().build.dev_url.clone() {
        return Ok(dev);
    }
    Err("The shell URL is missing".to_string())
}

/// Stops the sidecar on SIGTERM or SIGINT, then asks Tauri to exit.
#[cfg(unix)]
fn watch_quit_signals(app: AppHandle) {
    std::thread::spawn(move || {
        sidecar::wait_quit_signal();
        if let Some(control) = app.try_state::<sidecar::Control>() {
            sidecar::request_stop(&control);
        }
        app.exit(0);
    });
}

fn local_endpoint(control: &sidecar::Control) -> Result<(String, String), String> {
    let url = control
        .url
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .clone();
    let token = control
        .token
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .clone();
    if url.is_empty() || token.is_empty() {
        return Err("The local backend is not running".to_string());
    }
    Ok((url, token))
}

#[tauri::command]
async fn local_list_proposals(
    control: State<'_, sidecar::Control>,
) -> Result<Vec<local_books::LocalProposal>, String> {
    let (url, token) = local_endpoint(&control)?;
    local_books::list_proposals(&url, &token).await
}

#[tauri::command]
async fn local_create_proposal(
    control: State<'_, sidecar::Control>,
    kind: String,
    total_minor: i64,
) -> Result<local_books::LocalProposal, String> {
    let (url, token) = local_endpoint(&control)?;
    local_books::create_proposal(&url, &token, &kind, total_minor).await
}

#[tauri::command]
async fn local_approve_proposal(
    control: State<'_, sidecar::Control>,
    id: String,
    preview_hash: String,
) -> Result<local_books::LocalProposal, String> {
    let (url, token) = local_endpoint(&control)?;
    local_books::approve_proposal(&url, &token, &id, &preview_hash).await
}

#[tauri::command]
async fn local_read_audit(
    control: State<'_, sidecar::Control>,
) -> Result<local_books::LocalAudit, String> {
    let (url, token) = local_endpoint(&control)?;
    local_books::read_audit(&url, &token).await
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

fn models_file(app: &AppHandle) -> Result<PathBuf, String> {
    let config = config_file(app)?;
    let dir = config
        .parent()
        .ok_or_else(|| "The config folder is missing".to_string())?;
    Ok(dir.join("local-models.json"))
}
