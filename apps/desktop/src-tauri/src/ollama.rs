use std::fs;
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Loopback address the desktop probes. Ollama is not bundled.
pub const OLLAMA_ORIGIN: &str = "http://127.0.0.1:11434";

const PROBE_TIMEOUT: Duration = Duration::from_secs(4);

/// One installed model and the capabilities Ollama reported for it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OllamaModel {
    pub name: String,
    pub chat: bool,
    pub vision: bool,
    pub tools: bool,
    pub transcribe: bool,
}

/// Result of asking the loopback Ollama daemon what is installed.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OllamaReport {
    pub reachable: bool,
    pub version: String,
    pub models: Vec<OllamaModel>,
}

/// Saved local routes. Empty means that role is unset.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalModels {
    pub chat: String,
    pub vision: String,
    pub transcribe: String,
    pub cheap: String,
}

/// Capability flags from one installed model. No completion is requested.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProbeReport {
    pub model: String,
    pub chat: bool,
    pub vision: bool,
    pub tools: bool,
    pub transcribe: bool,
}

/// Asks `http://127.0.0.1:11434` for its version and installed models.
pub async fn detect() -> OllamaReport {
    detect_at(OLLAMA_ORIGIN).await
}

/// Same probe against one origin. Tests use a stub. The shell uses loopback.
pub async fn detect_at(origin: &str) -> OllamaReport {
    let Some(version) = get_json(origin, "/api/version").await else {
        return OllamaReport {
            reachable: false,
            version: String::new(),
            models: Vec::new(),
        };
    };
    let version = version
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if version.is_empty() {
        return OllamaReport {
            reachable: false,
            version: String::new(),
            models: Vec::new(),
        };
    }
    let tags = get_json(origin, "/api/tags").await.unwrap_or(Value::Null);
    let names = model_names(&tags);
    let mut models = Vec::new();
    for name in names {
        let shown = show_model(origin, &name).await;
        models.push(model_from_show(&name, shown.as_ref()));
    }
    OllamaReport {
        reachable: true,
        version,
        models,
    }
}

/// Reads capabilities for one installed model. Does not pull or generate.
pub async fn probe(model: &str) -> Result<ProbeReport, String> {
    probe_at(OLLAMA_ORIGIN, model).await
}

/// Capability probe against one origin.
pub async fn probe_at(origin: &str, model: &str) -> Result<ProbeReport, String> {
    let name = model.trim();
    if name.is_empty() {
        return Err("Pick an installed model before probing.".to_string());
    }
    let report = detect_at(origin).await;
    if !report.reachable {
        return Err(missing_message());
    }
    if !report.models.iter().any(|item| item.name == name) {
        return Err(not_installed_message());
    }
    let shown = show_model(origin, name)
        .await
        .ok_or_else(|| "Ollama did not describe that model.".to_string())?;
    let flags = model_from_show(name, Some(&shown));
    Ok(ProbeReport {
        model: name.to_string(),
        chat: flags.chat,
        vision: flags.vision,
        tools: flags.tools,
        transcribe: flags.transcribe,
    })
}

/// Keeps saved names that are still installed. Fills empty roles from those models.
pub fn defaults(models: &[OllamaModel], saved: &LocalModels) -> LocalModels {
    let chat = keep_or_first(models, &saved.chat, |model| model.chat);
    let vision = keep_or_first(models, &saved.vision, |model| model.vision);
    let transcribe = keep_or_first(models, &saved.transcribe, |model| model.transcribe);
    let cheap = if installed(models, &saved.cheap) {
        saved.cheap.clone()
    } else {
        chat.clone()
    };
    LocalModels {
        chat,
        vision,
        transcribe,
        cheap,
    }
}

/// Rejects a name that is not in the installed list. Empty clears the role.
pub fn accept_choice(models: &[OllamaModel], choice: &LocalModels) -> Result<LocalModels, String> {
    for name in [
        choice.chat.as_str(),
        choice.vision.as_str(),
        choice.transcribe.as_str(),
        choice.cheap.as_str(),
    ] {
        if name.is_empty() {
            continue;
        }
        if !installed(models, name) {
            return Err(not_installed_message());
        }
    }
    Ok(LocalModels {
        chat: choice.chat.trim().to_string(),
        vision: choice.vision.trim().to_string(),
        transcribe: choice.transcribe.trim().to_string(),
        cheap: choice.cheap.trim().to_string(),
    })
}

pub fn load_models(path: &Path) -> LocalModels {
    let Ok(text) = fs::read_to_string(path) else {
        return LocalModels::default();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

pub fn save_models(path: &Path, models: &LocalModels) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "The config folder could not be created")?;
    }
    let text =
        serde_json::to_string_pretty(models).map_err(|_| "The local models could not be saved")?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|_| "The local models could not be saved")?;
    fs::rename(&tmp, path).map_err(|_| "The local models could not be saved")?;
    Ok(())
}

pub fn missing_message() -> String {
    "Ollama was not found at 127.0.0.1:11434. Install Ollama yourself from https://ollama.com/download, then check again. This app does not include an installer and does not download a model.".to_string()
}

pub fn not_installed_message() -> String {
    "That model is not installed. Pull it with Ollama, then pick it here. This app does not download a model and does not switch to a cloud provider.".to_string()
}

fn keep_or_first(
    models: &[OllamaModel],
    saved: &str,
    wanted: impl Fn(&OllamaModel) -> bool,
) -> String {
    if installed(models, saved) {
        return saved.to_string();
    }
    models
        .iter()
        .find(|model| wanted(model))
        .map(|model| model.name.clone())
        .unwrap_or_default()
}

fn installed(models: &[OllamaModel], name: &str) -> bool {
    let name = name.trim();
    !name.is_empty() && models.iter().any(|model| model.name == name)
}

fn model_names(tags: &Value) -> Vec<String> {
    let Some(list) = tags.get("models").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut names = Vec::new();
    for item in list {
        let name = item
            .get("name")
            .or_else(|| item.get("model"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if name.is_empty() || names.iter().any(|seen| seen == name) {
            continue;
        }
        names.push(name.to_string());
    }
    names
}

fn model_from_show(name: &str, shown: Option<&Value>) -> OllamaModel {
    let caps = shown
        .and_then(|body| body.get("capabilities"))
        .and_then(Value::as_array);
    let has = |flag: &str| {
        caps.is_some_and(|list| {
            list.iter()
                .any(|item| item.as_str().is_some_and(|value| value == flag))
        })
    };
    let chat = match caps {
        Some(_) => has("completion") || has("chat"),
        None => true,
    };
    OllamaModel {
        name: name.to_string(),
        chat,
        vision: has("vision"),
        tools: has("tools"),
        transcribe: has("audio") || has("transcription"),
    }
}

async fn get_json(origin: &str, path: &str) -> Option<Value> {
    let client = client().ok()?;
    let url = format!("{origin}{path}");
    let response = client.get(url).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.json().await.ok()
}

async fn show_model(origin: &str, name: &str) -> Option<Value> {
    let client = client().ok()?;
    let url = format!("{origin}/api/show");
    let response = client
        .post(url)
        .json(&json!({ "model": name }))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.json().await.ok()
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(PROBE_TIMEOUT)
        .build()
        .map_err(|_| "The Ollama check could not start".to_string())
}

#[cfg(test)]
mod tests {
    use super::{
        accept_choice, defaults, detect_at, load_models, missing_message, probe_at, save_models,
        LocalModels, OllamaModel,
    };
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    fn model(name: &str, vision: bool, transcribe: bool) -> OllamaModel {
        OllamaModel {
            name: name.to_string(),
            chat: true,
            vision,
            tools: false,
            transcribe,
        }
    }

    #[test]
    fn missing_copy_explains_install_and_does_not_offer_a_download() {
        let text = missing_message();
        assert!(text.contains("127.0.0.1:11434"));
        assert!(text.contains("Install Ollama yourself"));
        assert!(text.contains("does not include an installer"));
        assert!(text.contains("does not download a model"));
        assert!(!text.to_ascii_lowercase().contains("openai"));
        assert!(!text.to_ascii_lowercase().contains("anthropic"));
    }

    #[test]
    fn defaults_use_installed_models_only() {
        let models = vec![
            model("chat-local", false, false),
            model("see-local", true, false),
        ];
        let filled = defaults(&models, &LocalModels::default());
        assert_eq!(filled.chat, "chat-local");
        assert_eq!(filled.cheap, "chat-local");
        assert_eq!(filled.vision, "see-local");
        assert_eq!(filled.transcribe, "");
        let kept = defaults(
            &models,
            &LocalModels {
                chat: "see-local".to_string(),
                vision: "missing".to_string(),
                transcribe: String::new(),
                cheap: "gone".to_string(),
            },
        );
        assert_eq!(kept.chat, "see-local");
        assert_eq!(kept.vision, "see-local");
        assert_eq!(kept.cheap, "see-local");
        let empty = defaults(&[], &LocalModels::default());
        assert_eq!(empty, LocalModels::default());
    }

    #[test]
    fn a_cloud_model_name_is_rejected() {
        let models = vec![model("chat-local", false, false)];
        let rejected = accept_choice(
            &models,
            &LocalModels {
                chat: "gpt-cloud".to_string(),
                ..LocalModels::default()
            },
        );
        assert!(rejected
            .unwrap_err()
            .contains("does not switch to a cloud provider"));
        let saved = accept_choice(
            &models,
            &LocalModels {
                chat: "chat-local".to_string(),
                cheap: "chat-local".to_string(),
                ..LocalModels::default()
            },
        )
        .unwrap();
        assert_eq!(saved.chat, "chat-local");
    }

    #[test]
    fn saved_models_round_trip() {
        let dir = std::env::temp_dir().join(format!("tallyhand-ollama-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("local-models.json");
        let models = LocalModels {
            chat: "chat-local".to_string(),
            vision: String::new(),
            transcribe: String::new(),
            cheap: "chat-local".to_string(),
        };
        save_models(&path, &models).unwrap();
        assert_eq!(load_models(&path), models);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_probe_source_never_pulls_a_model() {
        let source = include_str!("ollama.rs");
        let production = source.split("#[cfg(test)]").next().unwrap();
        assert!(!production.contains("/api/pull"));
        assert!(!production.contains("openai.com"));
        assert!(!production.contains("anthropic.com"));
    }

    #[tokio::test]
    async fn a_closed_port_is_unreachable() {
        let report = detect_at("http://127.0.0.1:1").await;
        assert!(!report.reachable);
        assert!(report.models.is_empty());
        let probe = probe_at("http://127.0.0.1:1", "chat-local").await;
        assert!(probe.unwrap_err().contains("127.0.0.1:11434"));
    }

    #[tokio::test]
    async fn an_empty_daemon_lists_no_models() {
        let origin = stub(vec![
            ("GET /api/version", r#"{"version":"0.40.21"}"#),
            ("GET /api/tags", r#"{"models":[]}"#),
        ]);
        let report = detect_at(&origin).await;
        assert!(report.reachable);
        assert_eq!(report.version, "0.40.21");
        assert!(report.models.is_empty());
        let probe = probe_at(&origin, "chat-local").await;
        assert!(probe.unwrap_err().contains("not installed"));
    }

    #[tokio::test]
    async fn installed_models_are_listed_and_probed_without_a_pull() {
        let origin = stub(vec![
            ("GET /api/version", r#"{"version":"0.40.21"}"#),
            (
                "GET /api/tags",
                r#"{"models":[{"name":"see-local"},{"name":"chat-local"}]}"#,
            ),
            (
                "POST /api/show",
                r#"{"capabilities":["completion","vision","tools"]}"#,
            ),
        ]);
        let report = detect_at(&origin).await;
        assert_eq!(report.models.len(), 2);
        assert!(report.models.iter().all(|item| item.vision && item.tools));
        let probe = probe_at(&origin, "see-local").await.unwrap();
        assert!(probe.chat && probe.vision && probe.tools);
        assert!(!probe.transcribe);
    }

    #[tokio::test]
    async fn live_ollama_is_detected_when_it_answers() {
        let report = detect_at(super::OLLAMA_ORIGIN).await;
        if !report.reachable {
            assert!(
                std::env::var("OLLAMA_LIVE").ok().as_deref() != Some("1"),
                "Ollama did not answer at 127.0.0.1:11434"
            );
            return;
        }
        assert!(!report.version.is_empty());
        let again = detect_at(super::OLLAMA_ORIGIN).await;
        assert_eq!(again.version, report.version);
    }

    fn stub(routes: Vec<(&'static str, &'static str)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        thread::spawn(move || {
            for _ in 0..24 {
                let Ok((mut stream, _)) = listener.accept() else {
                    return;
                };
                let mut buf = [0u8; 2048];
                let read = stream.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..read]);
                let first = request.lines().next().unwrap_or("");
                let body = routes
                    .iter()
                    .find(|(route, _)| first.starts_with(route))
                    .map(|(_, body)| *body)
                    .unwrap_or("{}");
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        format!("http://127.0.0.1:{port}")
    }
}
