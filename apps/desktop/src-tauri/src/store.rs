use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::origin::{origin_allowed, profile_id, profile_name, remote_pattern};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Unset,
    Connect,
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub server_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CachedScreen {
    pub name: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionFile {
    pub mode: Mode,
    pub active_profile_id: Option<String>,
    pub profiles: Vec<Profile>,
    pub screens: Vec<CachedScreen>,
    pub allowed_pattern: Option<String>,
}

impl Default for ConnectionFile {
    fn default() -> Self {
        Self {
            mode: Mode::Unset,
            active_profile_id: None,
            profiles: Vec::new(),
            screens: Vec::new(),
            allowed_pattern: None,
        }
    }
}

impl ConnectionFile {
    pub fn active_server(&self) -> Option<String> {
        let id = self.active_profile_id.as_ref()?;
        self.profiles
            .iter()
            .find(|profile| &profile.id == id)
            .map(|profile| profile.server_url.clone())
    }
}

/// Saves a Connect profile and the single origin that may call native commands.
pub fn activate(file: &mut ConnectionFile, server: &str, name: &str) -> Result<String, String> {
    let pattern = remote_pattern(server)?;
    let id = profile_id(server)?;
    let profile = Profile {
        id: id.clone(),
        name: profile_name(server, name),
        server_url: crate::origin::app_url(server)?.to_string(),
    };
    file.profiles.retain(|item| item.id != id);
    if file.profiles.len() >= 20 {
        return Err("Too many saved servers".to_string());
    }
    file.profiles.push(profile);
    file.active_profile_id = Some(id);
    file.mode = Mode::Connect;
    file.allowed_pattern = Some(pattern.clone());
    Ok(pattern)
}

/// Stores read-only screens. Another origin is refused and nothing is written.
pub fn remember(
    file: &mut ConnectionFile,
    screens: Vec<CachedScreen>,
    page: &str,
) -> Result<(), String> {
    let Some(server) = file.active_server() else {
        return Err("origin denied".to_string());
    };
    if !origin_allowed(page, &server) {
        return Err("origin denied".to_string());
    }
    file.screens = screens
        .into_iter()
        .take(4)
        .map(|screen| CachedScreen {
            name: screen.name.chars().take(40).collect(),
            text: screen.text.chars().take(8_000).collect(),
        })
        .filter(|screen| !screen.name.is_empty())
        .collect();
    Ok(())
}

pub fn load(path: &Path) -> ConnectionFile {
    let Ok(text) = fs::read_to_string(path) else {
        return ConnectionFile::default();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

pub fn save(path: &Path, file: &ConnectionFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "The config folder could not be created")?;
    }
    let text = serde_json::to_string_pretty(file).map_err(|_| "The config could not be saved")?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|_| "The config could not be saved")?;
    fs::rename(&tmp, path).map_err(|_| "The config could not be saved")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{activate, remember, CachedScreen, ConnectionFile};

    #[test]
    fn saved_capability_is_only_the_configured_origin() {
        let mut file = ConnectionFile::default();
        let pattern = activate(&mut file, "http://127.0.0.1:3316", "Office").unwrap();
        assert_eq!(pattern, "http://127.0.0.1:3316/*");
        assert_eq!(file.allowed_pattern.as_deref(), Some(pattern.as_str()));
        let denied = remember(
            &mut file,
            vec![CachedScreen {
                name: "Inbox".to_string(),
                text: "pending".to_string(),
            }],
            "http://127.0.0.1:9/",
        );
        assert_eq!(denied.unwrap_err(), "origin denied");
        assert!(file.screens.is_empty());
        remember(
            &mut file,
            vec![CachedScreen {
                name: "Inbox".to_string(),
                text: "pending invoice".to_string(),
            }],
            "http://127.0.0.1:3316/inbox",
        )
        .unwrap();
        assert_eq!(file.screens[0].text, "pending invoice");
    }
}
