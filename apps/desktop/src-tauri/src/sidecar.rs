use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[cfg(unix)]
use std::os::unix::process::CommandExt;

use serde::Serialize;

/// What the shell does after a sidecar process exits on its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AfterCrash {
    Restart,
    Stop,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalReport {
    pub running: bool,
    pub url: String,
    pub log_path: String,
    pub error: String,
    pub ledger_message: String,
}

/// Ledger URL and API key for the sidecar. Empty fields are left unset.
pub struct LedgerConnection {
    pub base_url: String,
    pub api_key: String,
}

/// Shared with the process that must stop the sidecar on quit.
pub struct Control {
    pub stop: Arc<AtomicBool>,
    pub pid: Arc<Mutex<Option<u32>>>,
    pub error: Arc<Mutex<String>>,
    pub url: Mutex<String>,
    pub log_path: Mutex<String>,
    pub token: Mutex<String>,
}

impl Control {
    pub fn new() -> Self {
        Self {
            stop: Arc::new(AtomicBool::new(false)),
            pid: Arc::new(Mutex::new(None)),
            error: Arc::new(Mutex::new(String::new())),
            url: Mutex::new(String::new()),
            log_path: Mutex::new(String::new()),
            token: Mutex::new(String::new()),
        }
    }
}

/// Restarts a crashed sidecar at most three times, then stops.
pub fn after_crash(restarts_already: u32) -> AfterCrash {
    if restarts_already >= 3 {
        AfterCrash::Stop
    } else {
        AfterCrash::Restart
    }
}

/// Asks the supervise loop to stop, signals the child, and waits until it exits.
pub fn request_stop(control: &Control) {
    control.stop.store(true, Ordering::SeqCst);
    let pid = *control.pid.lock().unwrap_or_else(|err| err.into_inner());
    if let Some(pid) = pid {
        signal_term(pid);
        wait_until_stopped(pid, Duration::from_secs(5));
    }
}

/// Blocks SIGTERM and SIGINT on this thread so a waiter can collect them.
#[cfg(unix)]
pub fn block_quit_signals() {
    unsafe {
        let mut set: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut set);
        libc::sigaddset(&mut set, libc::SIGTERM);
        libc::sigaddset(&mut set, libc::SIGINT);
        libc::pthread_sigmask(libc::SIG_BLOCK, &set, std::ptr::null_mut());
    }
}

/// Waits until the shell receives SIGTERM or SIGINT.
#[cfg(unix)]
pub fn wait_quit_signal() {
    unsafe {
        let mut set: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut set);
        libc::sigaddset(&mut set, libc::SIGTERM);
        libc::sigaddset(&mut set, libc::SIGINT);
        let mut signal = 0;
        libc::sigwait(&set, &mut signal);
    }
}

/**
 * Runs `spawn` until the process stays up, the stop flag is set, or three
 * restarts have been used. The error names the log file and not the token.
 */
pub fn supervise(
    mut spawn: impl FnMut() -> Result<Child, String>,
    log_path: &Path,
    stop: &AtomicBool,
    pid_slot: &Mutex<Option<u32>>,
) -> Result<(), String> {
    let mut restarts = 0u32;
    loop {
        if stop.load(Ordering::SeqCst) {
            return Ok(());
        }
        let mut child = spawn()?;
        {
            let mut slot = pid_slot.lock().unwrap_or_else(|err| err.into_inner());
            *slot = Some(child.id());
        }
        let _status = child
            .wait()
            .map_err(|_| "The local backend could not be watched".to_string())?;
        {
            let mut slot = pid_slot.lock().unwrap_or_else(|err| err.into_inner());
            *slot = None;
        }
        if stop.load(Ordering::SeqCst) {
            return Ok(());
        }
        note(log_path, "sidecar exited");
        match after_crash(restarts) {
            AfterCrash::Restart => {
                restarts += 1;
            }
            AfterCrash::Stop => {
                return Err(format!(
                    "The local backend stopped. Log: {}",
                    log_path.display()
                ));
            }
        }
    }
}

/// Picks a free loopback port, starts the sidecar, and waits until health answers.
pub async fn launch(
    data_dir: &Path,
    token: &str,
    control: &Control,
    ledger: &LedgerConnection,
    resource_dir: Option<&Path>,
) -> Result<LocalReport, String> {
    control.stop.store(false, Ordering::SeqCst);
    *control.token.lock().unwrap_or_else(|err| err.into_inner()) = token.to_string();
    {
        let url = control.url.lock().unwrap_or_else(|err| err.into_inner());
        let error = control.error.lock().unwrap_or_else(|err| err.into_inner());
        if !url.is_empty() && error.is_empty() {
            return Ok(LocalReport {
                running: true,
                url: url.clone(),
                log_path: display_log(control),
                error: String::new(),
                ledger_message: String::new(),
            });
        }
    }
    *control.error.lock().unwrap_or_else(|err| err.into_inner()) = String::new();
    std::fs::create_dir_all(data_dir.join("pglite"))
        .map_err(|_| "The local data folder could not be created".to_string())?;
    std::fs::create_dir_all(data_dir.join("documents"))
        .map_err(|_| "The local data folder could not be created".to_string())?;
    let logs = data_dir.join("logs");
    std::fs::create_dir_all(&logs)
        .map_err(|_| "The local data folder could not be created".to_string())?;
    let log_path = logs.join("sidecar.log");
    *control
        .log_path
        .lock()
        .unwrap_or_else(|err| err.into_inner()) = log_path.display().to_string();
    let port = free_port()?;
    let url = format!("http://127.0.0.1:{port}");
    let runtime = resolve_backend(resource_dir)?;
    let mut prepared = backend_command(&runtime);
    prepare_child_command(&mut prepared);
    let command = Arc::new(Mutex::new(prepared));
    {
        let mut command = command.lock().unwrap_or_else(|err| err.into_inner());
        command
            .env("LOCAL_HOST", "127.0.0.1")
            .env("LOCAL_PORT", port.to_string())
            .env("LOCAL_TOKEN", token)
            .env("LOCAL_DATA_DIR", data_dir.join("pglite"));
        if !ledger.base_url.is_empty() {
            command.env("BIGCAPITAL_BASE_URL", &ledger.base_url);
        }
        if !ledger.api_key.is_empty() {
            command.env("BIGCAPITAL_API_KEY", &ledger.api_key);
        }
        command.current_dir(&runtime.cwd).stdin(Stdio::null());
    }
    let command_thread = Arc::clone(&command);
    let log_for_thread = log_path.clone();
    let stop = Arc::clone(&control.stop);
    let pid = Arc::clone(&control.pid);
    let error_slot = Arc::clone(&control.error);
    std::thread::spawn(move || {
        let result = supervise(
            || spawn_child(&command_thread, &log_for_thread),
            &log_for_thread,
            &stop,
            &pid,
        );
        if let Err(message) = result {
            *error_slot.lock().unwrap_or_else(|err| err.into_inner()) = message;
        }
    });
    match wait_healthy(&url, token, &control.error).await {
        Ok(()) => {
            *control.url.lock().unwrap_or_else(|err| err.into_inner()) = url.clone();
            Ok(LocalReport {
                running: true,
                url,
                log_path: log_path.display().to_string(),
                error: String::new(),
                ledger_message: String::new(),
            })
        }
        Err(message) => {
            request_stop(control);
            let logged = control
                .error
                .lock()
                .unwrap_or_else(|err| err.into_inner())
                .clone();
            let error = if logged.is_empty() {
                format!("{message} Log: {}", log_path.display())
            } else {
                logged
            };
            let error = public_error(error, token, &ledger.api_key);
            *control.error.lock().unwrap_or_else(|err| err.into_inner()) = error.clone();
            Ok(LocalReport {
                running: false,
                url: String::new(),
                log_path: log_path.display().to_string(),
                error,
                ledger_message: String::new(),
            })
        }
    }
}

/// 32 random bytes, hex encoded. The value is not written to the config file.
pub fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| "A local token could not be created".to_string())?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn spawn_child(command: &Mutex<Command>, log_path: &Path) -> Result<Child, String> {
    let log = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|_| "The sidecar log could not be opened".to_string())?;
    let mut command = command.lock().unwrap_or_else(|err| err.into_inner());
    command
        .stdout(Stdio::from(log.try_clone().map_err(|_| {
            "The sidecar log could not be opened".to_string()
        })?))
        .stderr(Stdio::from(log));
    command
        .spawn()
        .map_err(|_| "The local backend could not be started".to_string())
}

fn public_error(message: String, token: &str, api_key: &str) -> String {
    let key = api_key.trim();
    if message.contains(token) || (!key.is_empty() && message.contains(key)) {
        return "The local backend did not start.".to_string();
    }
    message
}

fn display_log(control: &Control) -> String {
    control
        .log_path
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .clone()
}

fn free_port() -> Result<u16, String> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|_| "A loopback port could not be opened".to_string())?;
    let port = listener
        .local_addr()
        .map_err(|_| "A loopback port could not be opened".to_string())?
        .port();
    drop(listener);
    Ok(port)
}

/// Node binary, backend entry, and working directory for the sidecar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackendRuntime {
    pub program: PathBuf,
    pub script: Option<PathBuf>,
    pub cwd: PathBuf,
}

/// Finds the packed backend first, then the checkout. Paths are absolute.
pub fn resolve_backend(resource_dir: Option<&Path>) -> Result<BackendRuntime, String> {
    if let Ok(configured) = std::env::var("TALLYHAND_LOCAL_BACKEND") {
        let path = PathBuf::from(configured.trim());
        if path.as_os_str().is_empty() {
            return Err("The local backend is not built".to_string());
        }
        let node = node_binary(resource_dir);
        if path.extension().and_then(|ext| ext.to_str()) == Some("js") {
            let cwd = path
                .parent()
                .and_then(|dir| dir.parent())
                .unwrap_or(path.as_path())
                .to_path_buf();
            return Ok(BackendRuntime {
                program: node,
                script: Some(path),
                cwd,
            });
        }
        return Ok(BackendRuntime {
            program: path.clone(),
            script: None,
            cwd: path
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| PathBuf::from(".")),
        });
    }
    if let Some(runtime) = packed_backend(resource_dir) {
        return Ok(runtime);
    }
    if let Some(runtime) = checkout_backend(resource_dir) {
        return Ok(runtime);
    }
    Err("The local backend is not built".to_string())
}

fn backend_command(runtime: &BackendRuntime) -> Command {
    let mut command = Command::new(&runtime.program);
    if let Some(script) = &runtime.script {
        command.arg(script);
    }
    command
}

/// Puts the sidecar in its own process group. On Linux it also asks the
/// kernel to SIGTERM the child if the shell dies without a clean quit.
fn prepare_child_command(command: &mut Command) {
    #[cfg(unix)]
    {
        command.process_group(0);
    }
    #[cfg(target_os = "linux")]
    unsafe {
        command.pre_exec(|| {
            if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM) != 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let _ = command;
}

fn packed_backend(resource_dir: Option<&Path>) -> Option<BackendRuntime> {
    let root = resource_dir?.join("local-backend");
    let node = root.join("bin").join("node");
    let script = root.join("app").join("dist").join("main.js");
    if node.is_file() && script.is_file() {
        Some(BackendRuntime {
            program: node,
            script: Some(script),
            cwd: root.join("app"),
        })
    } else {
        None
    }
}

fn checkout_backend(resource_dir: Option<&Path>) -> Option<BackendRuntime> {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let package = manifest.join("../../../packages/local-backend");
    let script = package.join("dist").join("main.js");
    if !script.is_file() {
        return None;
    }
    Some(BackendRuntime {
        program: node_binary(resource_dir),
        script: Some(script),
        cwd: package,
    })
}

fn node_binary(resource_dir: Option<&Path>) -> PathBuf {
    if let Some(runtime) = packed_backend(resource_dir) {
        return runtime.program;
    }
    let packed = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("local-backend")
        .join("bin")
        .join("node");
    if packed.is_file() {
        packed
    } else {
        PathBuf::from("node")
    }
}

async fn wait_healthy(base: &str, token: &str, error: &Mutex<String>) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|_| "The health check could not start".to_string())?;
    let url = format!("{base}/api/health");
    for _ in 0..60 {
        let existing = error.lock().unwrap_or_else(|err| err.into_inner()).clone();
        if !existing.is_empty() {
            return Err(existing);
        }
        if let Ok(response) = client.get(&url).bearer_auth(token).send().await {
            if response.status() == reqwest::StatusCode::OK {
                return Ok(());
            }
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    Err("The local backend did not answer".to_string())
}

fn note(log_path: &Path, line: &str) {
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
    {
        let _ = writeln!(file, "{line}");
    }
}

fn signal_term(pid: u32) {
    let _ = Command::new("kill")
        .args(["-TERM", &pid.to_string()])
        .stderr(Stdio::null())
        .status();
}

fn signal_kill(pid: u32) {
    let _ = Command::new("kill")
        .args(["-KILL", &pid.to_string()])
        .stderr(Stdio::null())
        .status();
}

fn pid_alive(pid: u32) -> bool {
    Command::new("kill")
        .args(["-0", &pid.to_string()])
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

fn wait_until_stopped(pid: u32, timeout: Duration) {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if !pid_alive(pid) {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    signal_kill(pid);
    let kill_start = Instant::now();
    while kill_start.elapsed() < Duration::from_secs(1) {
        if !pid_alive(pid) {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU32;

    #[test]
    fn packed_backend_wins_over_the_checkout() {
        let root = std::env::temp_dir().join(format!("tallyhand-backend-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let node = root.join("local-backend").join("bin").join("node");
        let script = root
            .join("local-backend")
            .join("app")
            .join("dist")
            .join("main.js");
        std::fs::create_dir_all(node.parent().unwrap()).unwrap();
        std::fs::create_dir_all(script.parent().unwrap()).unwrap();
        std::fs::write(&node, "node").unwrap();
        std::fs::write(&script, "main").unwrap();
        let runtime = resolve_backend(Some(&root)).unwrap();
        assert_eq!(runtime.program, node);
        assert_eq!(runtime.script.as_deref(), Some(script.as_path()));
        assert_eq!(runtime.cwd, root.join("local-backend").join("app"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn checkout_lookup_does_not_use_a_relative_cwd_path() {
        let expected = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../../packages/local-backend/dist/main.js");
        if !expected.is_file() {
            return;
        }
        let runtime = resolve_backend(None).unwrap();
        let script = runtime.script.expect("checkout backend");
        assert!(script.is_absolute());
        assert!(runtime.cwd.is_absolute());
        assert!(!script.starts_with("packages"));
        assert_eq!(script, expected);
    }

    #[test]
    fn three_restarts_then_stop() {
        assert_eq!(after_crash(0), AfterCrash::Restart);
        assert_eq!(after_crash(1), AfterCrash::Restart);
        assert_eq!(after_crash(2), AfterCrash::Restart);
        assert_eq!(after_crash(3), AfterCrash::Stop);
    }

    #[test]
    fn a_crashed_sidecar_restarts_at_most_three_times() {
        let dir = std::env::temp_dir().join(format!("tallyhand-sidecar-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("sidecar.log");
        let token = "loopback-token-marker";
        let starts = AtomicU32::new(0);
        let result = supervise(
            || {
                starts.fetch_add(1, Ordering::SeqCst);
                let mut command = Command::new("sh");
                command.arg("-c").arg("exit 1");
                command.env("LOCAL_TOKEN", token);
                command.spawn().map_err(|err| err.to_string())
            },
            &log,
            &AtomicBool::new(false),
            &Mutex::new(None),
        );
        let error = result.expect_err("the sidecar should stop");
        assert_eq!(starts.load(Ordering::SeqCst), 4);
        assert!(error.contains(&log.display().to_string()));
        assert!(!error.contains(token));
        let text = std::fs::read_to_string(&log).unwrap_or_default();
        assert!(text.contains("sidecar exited"));
        assert!(!text.contains(token));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn quit_does_not_count_as_a_crash() {
        let dir =
            std::env::temp_dir().join(format!("tallyhand-sidecar-quit-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("sidecar.log");
        let stop = Arc::new(AtomicBool::new(false));
        let pid = Arc::new(Mutex::new(None));
        let starts = Arc::new(AtomicU32::new(0));
        let stop_thread = Arc::clone(&stop);
        let pid_thread = Arc::clone(&pid);
        let starts_thread = Arc::clone(&starts);
        let log_thread = log.clone();
        let handle = std::thread::spawn(move || {
            supervise(
                || {
                    starts_thread.fetch_add(1, Ordering::SeqCst);
                    let mut command = Command::new("sleep");
                    command.arg("30");
                    command.spawn().map_err(|err| err.to_string())
                },
                &log_thread,
                &stop_thread,
                &pid_thread,
            )
        });
        for _ in 0..50 {
            if pid.lock().unwrap().is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        stop.store(true, Ordering::SeqCst);
        if let Some(child) = *pid.lock().unwrap() {
            signal_term(child);
        }
        let result = handle.join().expect("supervise thread");
        assert!(result.is_ok());
        assert_eq!(starts.load(Ordering::SeqCst), 1);
        let text = std::fs::read_to_string(&log).unwrap_or_default();
        assert!(!text.contains("sidecar exited"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn request_stop_waits_until_the_child_exits() {
        let dir =
            std::env::temp_dir().join(format!("tallyhand-sidecar-wait-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("sidecar.log");
        let control = Control::new();
        let stop = Arc::clone(&control.stop);
        let pid = Arc::clone(&control.pid);
        let log_thread = log.clone();
        let handle = std::thread::spawn(move || {
            supervise(
                || {
                    let mut command = Command::new("sleep");
                    command.arg("30");
                    command.spawn().map_err(|err| err.to_string())
                },
                &log_thread,
                &stop,
                &pid,
            )
        });
        let mut child = None;
        for _ in 0..50 {
            child = *control.pid.lock().unwrap();
            if child.is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let child = child.expect("sidecar pid");
        request_stop(&control);
        assert!(!pid_alive(child));
        let result = handle.join().expect("supervise thread");
        assert!(result.is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
