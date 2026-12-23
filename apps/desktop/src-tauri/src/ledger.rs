use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use std::os::unix::fs::OpenOptionsExt;

/// Published server image. The compose file must name this tag.
pub const PINNED_SERVER_IMAGE: &str = "bigcapitalhq/server:v0.25.52";

/// Published web image. The compose file must name this tag.
pub const PINNED_WEBAPP_IMAGE: &str = "bigcapitalhq/webapp:v0.25.52";

const PROJECT: &str = "tallyhand-local";

static PREPARE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DockerStatus {
    Missing,
    Stopped,
    Denied,
    Present,
}

/// What local mode should tell the sidecar about the ledger.
pub struct LedgerPrep {
    pub message: String,
    pub base_url: String,
    pub api_key: String,
}

/// Docker is not installed, or the configured binary is not there.
pub fn missing_docker_message() -> &'static str {
    "Docker is not available, so the local ledger cannot start. Connect to a server. This computer does not switch to a file ledger."
}

/// The binary exists and `docker info` failed.
pub fn docker_stopped_message() -> &'static str {
    "Docker is not running, so the local ledger cannot start. Connect to a server. This computer does not switch to a file ledger."
}

/// The binary exists and the daemon refused this account.
pub fn docker_denied_message() -> &'static str {
    "Docker is installed but this account cannot use it, so the local ledger cannot start. Connect to a server. This computer does not switch to a file ledger."
}

/**
 * `docker info` against one binary. A path that is not a file is missing.
 * A name with no directory is looked up on `PATH`.
 */
pub fn inspect_docker(bin: &Path) -> DockerStatus {
    let looked_up = bin.is_absolute() || bin.components().count() > 1;
    if looked_up && !bin.is_file() {
        return DockerStatus::Missing;
    }
    match Command::new(bin)
        .arg("info")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
    {
        Ok(output) if output.status.success() => DockerStatus::Present,
        Ok(output) => {
            let err = String::from_utf8_lossy(&output.stderr).to_ascii_lowercase();
            if err.contains("permission denied") {
                DockerStatus::Denied
            } else {
                DockerStatus::Stopped
            }
        }
        Err(_) => DockerStatus::Missing,
    }
}

/// The compose file is the pinned publish, with no auto-update service.
pub fn compose_is_pinned(text: &str) -> Result<(), String> {
    if !text.contains(PINNED_SERVER_IMAGE) || !text.contains(PINNED_WEBAPP_IMAGE) {
        return Err(
            "The Bigcapital compose file is not pinned to v0.25.52, so it was not started."
                .to_string(),
        );
    }
    let lower = text.to_ascii_lowercase();
    let floating_image = text.lines().any(|line| {
        let trimmed = line.trim();
        trimmed.starts_with("image:") && trimmed.contains(":latest")
    });
    if lower.contains("watchtower") || floating_image {
        return Err(
            "The Bigcapital compose file includes an auto-update service, so it was not started."
                .to_string(),
        );
    }
    Ok(())
}

/// Arguments for `docker compose up -d` of the pinned file.
pub fn compose_args(compose: &Path, env_file: &Path) -> Vec<String> {
    vec![
        "compose".to_string(),
        "--env-file".to_string(),
        env_file.display().to_string(),
        "-f".to_string(),
        compose.display().to_string(),
        "-p".to_string(),
        PROJECT.to_string(),
        "up".to_string(),
        "-d".to_string(),
    ]
}

/// Runs the compose command and appends its output to the log.
pub fn run_compose(bin: &Path, args: &[String], log: &Path) -> Result<(), String> {
    if let Some(parent) = log.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|_| "The ledger log could not be opened".to_string())?;
    }
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log)
        .map_err(|_| "The ledger log could not be opened".to_string())?;
    let status = Command::new(bin)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::from(file.try_clone().map_err(|_| {
            "The ledger log could not be opened".to_string()
        })?))
        .stderr(Stdio::from(file))
        .status()
        .map_err(|_| "Docker could not be started".to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("Docker compose did not start".to_string())
    }
}

/// Generated ledger env, or the one already stored for this data folder.
pub struct LedgerEnvFile {
    pub path: PathBuf,
    pub url: String,
}

/// Writes a private env file. A second call keeps the same passwords and port.
pub fn write_env(data_dir: &Path) -> Result<LedgerEnvFile, String> {
    let directory = data_dir.join("ledger");
    std::fs::create_dir_all(&directory)
        .map_err(|_| "The local ledger folder could not be created".to_string())?;
    let path = directory.join("bigcapital.env");
    if let Ok(existing) = std::fs::read_to_string(&path) {
        if let Some(file) = reuse_env(&path, &existing) {
            return Ok(file);
        }
    }
    let port = free_port()?;
    let ssl = free_port()?;
    let url = format!("http://127.0.0.1:{port}");
    let body = format!(
        "DB_USER=bigcapital\nDB_PASSWORD={password}\nDB_ROOT_PASSWORD={root}\nSYSTEM_DB_NAME=bigcapital_system\nTENANT_DB_NAME_PERFIX=bigcapital_tenant_\nAPP_JWT_SECRET={jwt}\nCLICKHOUSE_PASSWORD={clickhouse}\nCLICKHOUSE_USER=default\nCLICKHOUSE_DATABASE=bigcapital_analytics\nGARAGE_ACCESS_KEY_ID={garage_key}\nGARAGE_SECRET_ACCESS_KEY={garage_secret}\nS3_BUCKET=bigcapital\nS3_REGION=af-south-1\nBIGCAPITAL_PROXY_BIND=127.0.0.1\nPUBLIC_PROXY_PORT={port}\nPUBLIC_PROXY_SSL_PORT={ssl}\nBIGCAPITAL_PUBLIC_URL={url}\nBIGCAPITAL_ENV_FILE={file}\n",
        password = random_secret()?,
        root = random_secret()?,
        jwt = random_secret()?,
        clickhouse = random_secret()?,
        garage_key = random_secret()?,
        garage_secret = random_secret()?,
        file = path.display(),
    );
    let mut options = OpenOptions::new();
    options.create(true).write(true).truncate(true).mode(0o600);
    let mut file = options
        .open(&path)
        .map_err(|_| "The local ledger environment could not be written".to_string())?;
    file.write_all(body.as_bytes())
        .map_err(|_| "The local ledger environment could not be written".to_string())?;
    Ok(LedgerEnvFile { path, url })
}

/**
 * Detects Docker and, when it is running, starts the pinned compose.
 * A missing or stopped Docker engine leaves the sidecar without a ledger URL.
 */
pub async fn prepare(data_dir: &Path, api_key: &str) -> LedgerPrep {
    let _guard = PREPARE.lock().await;
    let bin = docker_binary();
    match inspect_docker(&bin) {
        DockerStatus::Missing => return idle(missing_docker_message()),
        DockerStatus::Stopped => return idle(docker_stopped_message()),
        DockerStatus::Denied => return idle(docker_denied_message()),
        DockerStatus::Present => {}
    }
    let Some(compose) = find_compose() else {
        return idle(
            "The pinned Bigcapital compose file is not on this computer, so the local ledger cannot start.",
        );
    };
    let text = match std::fs::read_to_string(&compose) {
        Ok(text) => text,
        Err(_) => {
            return idle(
                "The pinned Bigcapital compose file could not be read, so the local ledger cannot start.",
            );
        }
    };
    if let Err(message) = compose_is_pinned(&text) {
        return idle(&message);
    }
    let env_file = match write_env(data_dir) {
        Ok(file) => file,
        Err(message) => return idle(&message),
    };
    let log = data_dir.join("logs").join("ledger.log");
    let args = compose_args(&compose, &env_file.path);
    if let Err(message) = run_compose(&bin, &args, &log) {
        return idle(&format!("{message} Log: {}", log.display()));
    }
    let ready = wait_http(&env_file.url, wait_secs()).await;
    if !ready {
        return idle(&format!(
            "The local ledger did not answer at {}. Log: {}",
            env_file.url,
            log.display()
        ));
    }
    let mut message = format!("The local ledger is up at {}.", env_file.url);
    if api_key.trim().is_empty() {
        message.push_str(" Save the ledger API key before approving the setup proposal.");
    }
    LedgerPrep {
        message: scrub(&message, api_key),
        base_url: env_file.url,
        api_key: api_key.to_string(),
    }
}

fn idle(message: &str) -> LedgerPrep {
    LedgerPrep {
        message: message.to_string(),
        base_url: String::new(),
        api_key: String::new(),
    }
}

fn scrub(message: &str, secret: &str) -> String {
    let trimmed = secret.trim();
    if trimmed.is_empty() {
        return message.to_string();
    }
    message.replace(trimmed, "[redacted]")
}

fn docker_binary() -> PathBuf {
    match std::env::var("TALLYHAND_DOCKER_BIN") {
        Ok(path) if !path.trim().is_empty() => PathBuf::from(path.trim()),
        _ => PathBuf::from("docker"),
    }
}

fn find_compose() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(configured) = std::env::var("TALLYHAND_BIGCAPITAL_COMPOSE") {
        let trimmed = configured.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let mut dir = Some(cwd.as_path());
        while let Some(current) = dir {
            candidates.push(current.join("docker/compose.bigcapital.yml"));
            dir = current.parent();
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../docker/compose.bigcapital.yml"),
    );
    candidates.into_iter().find(|path| path.is_file())
}

fn reuse_env(path: &Path, text: &str) -> Option<LedgerEnvFile> {
    let values = parse_env(text);
    if values.get("BIGCAPITAL_PROXY_BIND")? != "127.0.0.1" {
        return None;
    }
    if values.get("BIGCAPITAL_ENV_FILE")? != &path.display().to_string() {
        return None;
    }
    let port: u16 = values.get("PUBLIC_PROXY_PORT")?.parse().ok()?;
    Some(LedgerEnvFile {
        path: path.to_path_buf(),
        url: format!("http://127.0.0.1:{port}"),
    })
}

fn parse_env(text: &str) -> BTreeMap<String, String> {
    let mut values = BTreeMap::new();
    for line in text.lines() {
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        if !key.is_empty() {
            values.insert(key.to_string(), value.to_string());
        }
    }
    values
}

fn random_secret() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|_| "A local secret could not be created".to_string())?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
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

fn wait_secs() -> u64 {
    std::env::var("TALLYHAND_LEDGER_WAIT_SECS")
        .ok()
        .and_then(|value| value.trim().parse().ok())
        .filter(|value| *value > 0)
        .unwrap_or(180)
}

async fn wait_http(url: &str, seconds: u64) -> bool {
    let client = match reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2))
        .build()
    {
        Ok(client) => client,
        Err(_) => return false,
    };
    for _ in 0..seconds.max(1) {
        if let Ok(response) = client.get(url).send().await {
            if response.status().as_u16() < 500 {
                return true;
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    false
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    #[test]
    fn the_repo_compose_is_pinned_and_has_no_watchtower() {
        let compose = find_compose().expect("compose file");
        let text = std::fs::read_to_string(&compose).unwrap();
        assert!(compose_is_pinned(&text).is_ok());
        assert!(text.contains(PINNED_SERVER_IMAGE));
        assert!(text.contains(PINNED_WEBAPP_IMAGE));
        assert!(text.contains("BIGCAPITAL_PROXY_BIND:-0.0.0.0"));
        assert!(!text.to_ascii_lowercase().contains("watchtower"));
        assert!(!text.to_ascii_lowercase().contains("beancount"));
        assert!(compose_is_pinned("image: example:latest\nwatchtower").is_err());
    }

    #[test]
    fn inspect_agrees_with_docker_info() {
        let info_ok = Command::new("docker")
            .arg("info")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|status| status.success())
            .unwrap_or(false);
        let status = inspect_docker(Path::new("docker"));
        if info_ok {
            assert_eq!(status, DockerStatus::Present);
        } else {
            assert_ne!(status, DockerStatus::Present);
        }
    }

    #[test]
    fn missing_docker_does_not_offer_another_ledger() {
        let message = missing_docker_message();
        assert!(message.contains("Docker is not available"));
        assert!(message.contains("Connect to a server"));
        assert!(!message.to_ascii_lowercase().contains("beancount"));
        assert_eq!(
            inspect_docker(Path::new("/no/such/tallyhand-docker")),
            DockerStatus::Missing
        );
        let stopped = docker_stopped_message();
        assert!(stopped.contains("Docker is not running"));
        assert!(!stopped.to_ascii_lowercase().contains("beancount"));
        let denied = docker_denied_message();
        assert!(denied.contains("cannot use it"));
        assert!(!denied.to_ascii_lowercase().contains("beancount"));
    }

    #[test]
    fn compose_up_uses_the_pinned_file_on_loopback() {
        let dir = std::env::temp_dir().join(format!(
            "tallyhand-ledger-compose-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("docker");
        let args_path = dir.join("args");
        std::fs::write(
            &script,
            format!(
                "#!/bin/sh\nprintf '%s\\n' \"$*\" >> '{}'\nexit 0\n",
                args_path.display()
            ),
        )
        .unwrap();
        let _ = std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755));
        assert_eq!(inspect_docker(&script), DockerStatus::Present);
        let env = write_env(&dir).unwrap();
        assert!(env.url.starts_with("http://127.0.0.1:"));
        let compose = find_compose().unwrap();
        let args = compose_args(&compose, &env.path);
        let joined = args.join(" ");
        assert!(joined.contains("compose"));
        assert!(joined.contains(" up "));
        assert!(joined.ends_with(" -d") || joined.contains(" -d"));
        assert!(joined.contains("tallyhand-local"));
        assert!(joined.contains("compose.bigcapital.yml"));
        assert!(!joined.to_ascii_lowercase().contains("beancount"));
        assert!(!joined.to_ascii_lowercase().contains("watchtower"));
        run_compose(&script, &args, &dir.join("logs").join("ledger.log")).unwrap();
        let recorded = std::fs::read_to_string(&args_path).unwrap();
        assert!(recorded.contains("compose"));
        assert!(recorded.contains("up"));
        assert!(recorded.contains("-d"));
        assert!(recorded.contains("tallyhand-local"));
        assert!(recorded.contains("compose.bigcapital.yml"));
        let env_text = std::fs::read_to_string(&env.path).unwrap();
        assert!(env_text.contains("BIGCAPITAL_PROXY_BIND=127.0.0.1"));
        let port = env.url.rsplit(':').next().unwrap();
        assert!(env_text.contains(&format!("PUBLIC_PROXY_PORT={port}")));
        assert!(!env_text.to_ascii_lowercase().contains("beancount"));
        let mode = std::fs::metadata(&env.path).unwrap().permissions().mode() & 0o077;
        assert_eq!(mode, 0);
        let again = write_env(&dir).unwrap();
        assert_eq!(again.url, env.url);
        let again_text = std::fs::read_to_string(&again.path).unwrap();
        let password = env_text
            .lines()
            .find(|line| line.starts_with("DB_PASSWORD="))
            .unwrap();
        assert!(again_text.lines().any(|line| line == password));
        let stopped = dir.join("stopped");
        std::fs::write(&stopped, "#!/bin/sh\nexit 1\n").unwrap();
        let _ = std::fs::set_permissions(&stopped, std::fs::Permissions::from_mode(0o755));
        assert_eq!(inspect_docker(&stopped), DockerStatus::Stopped);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn an_http_answer_counts_as_started() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for _ in 0..8 {
                let Ok((mut stream, _)) = listener.accept() else {
                    return;
                };
                let mut buf = [0u8; 1024];
                let _ = std::io::Read::read(&mut stream, &mut buf);
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                );
            }
        });
        let url = format!("http://127.0.0.1:{port}/");
        assert!(wait_http(&url, 5).await);
    }
}
