use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};

/// Stable channel feed. No release is published from this milestone.
pub const STABLE_FEED: &str =
    "https://github.com/Workbox-Lab/owneryard/releases/latest/download/latest.json";

/// Beta channel feed. Opt in from the desktop settings screen.
pub const BETA_FEED: &str =
    "https://github.com/Workbox-Lab/owneryard/releases/download/updater-beta/latest.json";

const CHECK_EVERY: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    Stable,
    Beta,
}

impl Default for Channel {
    fn default() -> Self {
        Self::Stable
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFile {
    pub channel: Channel,
    pub last_check_unix: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReport {
    pub available: bool,
    pub version: String,
    pub message: String,
}

pub fn feed_for(channel: Channel) -> &'static str {
    match channel {
        Channel::Stable => STABLE_FEED,
        Channel::Beta => BETA_FEED,
    }
}

/// Local fixture feed for tests. Production checks use the channel feed.
pub fn feed_url(channel: Channel) -> String {
    if let Ok(url) = std::env::var("TALLYHAND_UPDATE_FEED") {
        let trimmed = url.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    feed_for(channel).to_string()
}

pub fn parse_channel(value: &str) -> Result<Channel, String> {
    match value {
        "stable" => Ok(Channel::Stable),
        "beta" => Ok(Channel::Beta),
        _ => Err("The update channel must be stable or beta.".to_string()),
    }
}

pub fn load_update_file(path: &Path) -> UpdateFile {
    let Ok(text) = fs::read_to_string(path) else {
        return UpdateFile::default();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

pub fn save_update_file(path: &Path, file: &UpdateFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "The config folder could not be created")?;
    }
    let text =
        serde_json::to_string_pretty(file).map_err(|_| "The update settings could not be saved")?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|_| "The update settings could not be saved")?;
    fs::rename(&tmp, path).map_err(|_| "The update settings could not be saved")?;
    Ok(())
}

pub fn missing_key_message() -> String {
    "The update key is not configured, so no update was installed.".to_string()
}

pub fn missing_feed_message() -> String {
    "The update feed is unavailable, so no update was installed.".to_string()
}

pub fn busy_message() -> String {
    "A proposal commit is still running. The update will wait.".to_string()
}

/// Verifies one artifact. A changed file or signature is rejected.
/// The install path uses the updater plugin, which performs the same check.
#[cfg_attr(not(test), allow(dead_code))]
pub fn verify_artifact(pubkey: &str, artifact: &[u8], signature: &str) -> Result<(), String> {
    let key = decode_public_key(pubkey)?;
    let sig = decode_signature(signature)?;
    key.verify(artifact, &sig, true)
        .or_else(|_| key.verify(artifact, &sig, false))
        .map_err(|_| "The update signature was rejected.".to_string())
}

/// Reads the configured public key. An empty key fails closed.
pub fn configured_pubkey(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(missing_key_message());
    }
    decode_public_key(trimmed)?;
    Ok(trimmed.to_string())
}

pub fn should_check(last_check_unix: u64, now_unix: u64, launch: bool) -> bool {
    launch || now_unix.saturating_sub(last_check_unix) >= CHECK_EVERY.as_secs()
}

/// Polls the local backend until no proposal commit is running.
pub async fn wait_until_idle(base: &str, token: &str, attempts: u32) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|_| "The local backend idle check could not start".to_string())?;
    let url = format!("{base}/api/idle");
    for _ in 0..attempts {
        let response = client
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| {
                "The local backend did not report idle, so the update was not installed."
                    .to_string()
            })?;
        if response.status() != reqwest::StatusCode::OK {
            return Err(
                "The local backend did not report idle, so the update was not installed."
                    .to_string(),
            );
        }
        let body: serde_json::Value = response.json().await.map_err(|_| {
            "The local backend did not report idle, so the update was not installed.".to_string()
        })?;
        if body.get("idle").and_then(serde_json::Value::as_bool) == Some(true) {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Err(busy_message())
}

pub fn update_file(config_dir: &Path) -> PathBuf {
    config_dir.join("updater.json")
}

fn decode_public_key(pubkey: &str) -> Result<PublicKey, String> {
    let text = decode_text(pubkey);
    if let Ok(key) = PublicKey::decode(&text) {
        return Ok(key);
    }
    let line = text
        .lines()
        .find(|line| !line.starts_with("untrusted comment:") && !line.trim().is_empty())
        .unwrap_or("");
    PublicKey::from_base64(line.trim()).map_err(|_| missing_key_message())
}

#[cfg_attr(not(test), allow(dead_code))]
fn decode_signature(signature: &str) -> Result<Signature, String> {
    let text = decode_text(signature);
    Signature::decode(&text).map_err(|_| "The update signature was rejected.".to_string())
}

fn decode_text(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.contains("untrusted comment:") {
        return trimmed.to_string();
    }
    match base64::engine::general_purpose::STANDARD.decode(trimmed) {
        Ok(bytes) => String::from_utf8(bytes).unwrap_or_else(|_| trimmed.to_string()),
        Err(_) => trimmed.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::{
        configured_pubkey, feed_for, missing_feed_message, missing_key_message, parse_channel,
        should_check, verify_artifact, wait_until_idle, Channel,
    };
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::thread;

    #[test]
    fn channels_select_separate_feeds() {
        assert_eq!(parse_channel("stable").unwrap(), Channel::Stable);
        assert_eq!(parse_channel("beta").unwrap(), Channel::Beta);
        assert!(parse_channel("nightly").is_err());
        assert!(feed_for(Channel::Stable).contains("/releases/latest/download/latest.json"));
        assert!(feed_for(Channel::Beta).contains("updater-beta"));
        assert!(should_check(0, 10, true));
        assert!(!should_check(100, 100 + 60, false));
        assert!(should_check(100, 100 + 24 * 60 * 60, false));
    }

    #[test]
    fn missing_prerequisites_fail_closed() {
        let err = configured_pubkey("").unwrap_err();
        assert_eq!(err, missing_key_message());
        assert!(missing_key_message().contains("not configured"));
        assert!(missing_feed_message().contains("unavailable"));
    }

    #[test]
    fn a_signed_fixture_verifies_and_a_tampered_one_does_not() {
        let dir = std::env::temp_dir().join(format!("tallyhand-sign-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let key = dir.join("test.key");
        let tauri = tauri_bin();
        let generated = Command::new(&tauri)
            .args([
                "signer",
                "generate",
                "-w",
                key.to_str().unwrap(),
                "-p",
                "",
                "--ci",
                "-f",
            ])
            .output()
            .expect("tauri signer generate");
        assert!(
            generated.status.success(),
            "{}",
            String::from_utf8_lossy(&generated.stderr)
        );
        let artifact = dir.join("artifact.bin");
        std::fs::write(&artifact, b"version-n-plus-one").unwrap();
        let secret = std::fs::read_to_string(&key).unwrap();
        let signed = Command::new(&tauri)
            .args(["signer", "sign", artifact.to_str().unwrap()])
            .env("TAURI_SIGNING_PRIVATE_KEY", secret)
            .env("TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "")
            .output()
            .expect("tauri signer sign");
        assert!(
            signed.status.success(),
            "{}",
            String::from_utf8_lossy(&signed.stderr)
        );
        let pubkey = std::fs::read_to_string(dir.join("test.key.pub")).unwrap();
        let signature = std::fs::read_to_string(dir.join("artifact.bin.sig")).unwrap();
        let bytes = std::fs::read(&artifact).unwrap();
        verify_artifact(&pubkey, &bytes, &signature).unwrap();
        let tampered = b"version-n-plus-one-tampered";
        assert!(verify_artifact(&pubkey, tampered, &signature).is_err());
        let mut bad_sig = signature.clone();
        bad_sig.push('A');
        assert!(verify_artifact(&pubkey, &bytes, &bad_sig).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn install_waits_while_a_commit_job_is_running() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let hits = Arc::new(AtomicUsize::new(0));
        let seen = Arc::clone(&hits);
        thread::spawn(move || {
            for _ in 0..8 {
                let Ok((mut stream, _)) = listener.accept() else {
                    return;
                };
                let mut buf = [0u8; 1024];
                let _ = stream.read(&mut buf);
                let count = seen.fetch_add(1, Ordering::SeqCst);
                let body = if count < 2 {
                    r#"{"idle":false}"#
                } else {
                    r#"{"idle":true}"#
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        let base = format!("http://127.0.0.1:{port}");
        wait_until_idle(&base, "token", 20).await.unwrap();
        assert!(hits.load(Ordering::SeqCst) >= 3);
    }

    #[tokio::test]
    async fn a_silent_backend_refuses_the_update() {
        let error = wait_until_idle("http://127.0.0.1:1", "token", 1)
            .await
            .unwrap_err();
        assert!(error.contains("was not installed"));
    }

    fn tauri_bin() -> PathBuf {
        let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
        let local = manifest.join("../node_modules/.bin/tauri");
        if local.is_file() {
            local
        } else {
            PathBuf::from("tauri")
        }
    }
}
