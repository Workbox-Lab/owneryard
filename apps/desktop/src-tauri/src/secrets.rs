//! OS keychain, with a passphrase file when Secret Service is absent.
//!
//! JavaScript can get, set, and delete a named secret. It cannot list them.
//! Names and error text are recorded. Secret values are not.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::Argon2;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::Serialize;
use zeroize::Zeroizing;

const MASTER_KEY_NAME: &str = "master-key";
const MAGIC: &[u8] = b"THV1";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const HEADER_LEN: usize = 4 + SALT_LEN + NONCE_LEN;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum StoreKind {
    SecretService,
    File,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretsStatus {
    pub kind: StoreKind,
    pub locked: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretError {
    PassphraseRequired,
    PassphraseTooShort,
    BadPassphrase,
    NotFound,
    InvalidName,
    Empty,
    Unavailable,
    Corrupt,
}

/// Text safe to show or log. It never includes the secret or the passphrase.
pub fn public_message(err: SecretError) -> String {
    match err {
        SecretError::PassphraseRequired => "A passphrase is required".to_string(),
        SecretError::PassphraseTooShort => "Use a passphrase of at least 8 characters".to_string(),
        SecretError::BadPassphrase => "The passphrase did not unlock the saved secrets".to_string(),
        SecretError::NotFound => "No secret with that name".to_string(),
        SecretError::InvalidName => "The secret name is not allowed".to_string(),
        SecretError::Empty => "The secret is empty".to_string(),
        SecretError::Unavailable => "The secret store is not available".to_string(),
        SecretError::Corrupt => "The saved secrets could not be read".to_string(),
    }
}

/// Picks Secret Service when it initialised, unless the file store is forced.
pub fn choose_kind(force_file: bool, service_ok: bool) -> StoreKind {
    if force_file || !service_ok {
        StoreKind::File
    } else {
        StoreKind::SecretService
    }
}

/// True when `TALLYHAND_SECRETS_STORE=file`. Used so the file store can be
/// tested on a machine that also has Secret Service.
pub fn force_file_store() -> bool {
    std::env::var("TALLYHAND_SECRETS_STORE").ok().as_deref() == Some("file")
}

/// True when Secret Service can store and delete a probe entry.
/// A running daemon with no usable default collection is treated as absent.
pub fn secret_service_ready() -> bool {
    if keyring::v1::Entry::store_status().is_err() {
        return false;
    }
    let Ok(entry) = keyring::v1::Entry::new("com.tallyhand.desktop.probe", "store") else {
        return false;
    };
    if entry.set_password("ok").is_err() {
        return false;
    }
    let ok = matches!(entry.get_password().as_deref(), Ok("ok"));
    let _ = entry.delete_credential();
    ok
}

/// Opens the keychain, or a locked file vault beside the app config.
pub fn open_vault(dir: &Path, service: &str) -> Vault {
    if choose_kind(force_file_store(), secret_service_ready()) == StoreKind::File {
        Vault::File(FileVault::new(dir.join("secrets.vault")))
    } else {
        Vault::Service(ServiceStore::new(service))
    }
}

/// Creates the local master key on first use. The value stays in the vault.
pub fn ensure_master_key(vault: &mut Vault) -> Result<(), SecretError> {
    if vault.locked() {
        return Err(SecretError::PassphraseRequired);
    }
    match vault.get(MASTER_KEY_NAME) {
        Ok(_) => Ok(()),
        Err(SecretError::NotFound) => {
            let key = random_master_key()?;
            vault.set(MASTER_KEY_NAME, &key)
        }
        Err(err) => Err(err),
    }
}

pub enum Vault {
    Service(ServiceStore),
    File(FileVault),
}

impl Vault {
    pub fn status(&self) -> SecretsStatus {
        match self {
            Self::Service(_) => SecretsStatus {
                kind: StoreKind::SecretService,
                locked: false,
            },
            Self::File(vault) => SecretsStatus {
                kind: StoreKind::File,
                locked: vault.locked(),
            },
        }
    }

    pub fn locked(&self) -> bool {
        self.status().locked
    }

    #[cfg(test)]
    pub fn log(&self) -> &str {
        match self {
            Self::Service(store) => store.log(),
            Self::File(vault) => vault.log(),
        }
    }

    /// Unlocks the file vault. Secret Service is already open.
    pub fn unlock(&mut self, passphrase: &str) -> Result<(), SecretError> {
        match self {
            Self::Service(_) => Ok(()),
            Self::File(vault) => vault.unlock(passphrase),
        }
    }

    pub fn get(&mut self, name: &str) -> Result<String, SecretError> {
        match self {
            Self::Service(store) => store.get(name),
            Self::File(vault) => vault.get(name),
        }
    }

    pub fn set(&mut self, name: &str, secret: &str) -> Result<(), SecretError> {
        match self {
            Self::Service(store) => store.set(name, secret),
            Self::File(vault) => vault.set(name, secret),
        }
    }

    pub fn delete(&mut self, name: &str) -> Result<(), SecretError> {
        match self {
            Self::Service(store) => store.delete(name),
            Self::File(vault) => vault.delete(name),
        }
    }
}

pub struct ServiceStore {
    service: String,
    log: String,
}

impl ServiceStore {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
            log: String::new(),
        }
    }

    #[cfg(test)]
    pub fn log(&self) -> &str {
        &self.log
    }

    pub fn get(&mut self, name: &str) -> Result<String, SecretError> {
        self.note("get");
        let entry = self.entry(name)?;
        entry.get_password().map_err(map_keyring)
    }

    pub fn set(&mut self, name: &str, secret: &str) -> Result<(), SecretError> {
        self.note("set");
        check_secret(secret)?;
        let entry = self.entry(name)?;
        entry.set_password(secret).map_err(map_keyring)
    }

    pub fn delete(&mut self, name: &str) -> Result<(), SecretError> {
        self.note("delete");
        let entry = self.entry(name)?;
        entry.delete_credential().map_err(map_keyring)
    }

    fn entry(&self, name: &str) -> Result<keyring::v1::Entry, SecretError> {
        check_name(name)?;
        keyring::v1::Entry::new(&self.service, name).map_err(map_keyring)
    }

    fn note(&mut self, action: &str) {
        self.log.push_str(action);
        self.log.push('\n');
    }
}

pub struct FileVault {
    path: PathBuf,
    key: Option<[u8; 32]>,
    salt: Option<[u8; SALT_LEN]>,
    log: String,
}

impl FileVault {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            key: None,
            salt: None,
            log: String::new(),
        }
    }

    #[cfg(test)]
    pub fn log(&self) -> &str {
        &self.log
    }

    pub fn locked(&self) -> bool {
        self.key.is_none()
    }

    /// Derives a key from the passphrase. Creates the file on first use.
    pub fn unlock(&mut self, passphrase: &str) -> Result<(), SecretError> {
        self.note("unlock");
        if passphrase.chars().count() < 8 {
            return Err(SecretError::PassphraseTooShort);
        }
        let existing = read_optional(&self.path)?;
        if let Some(bytes) = existing {
            let salt = salt_of(&bytes)?;
            let key = derive(passphrase, &salt)?;
            decrypt(&key, &bytes)?;
            self.key = Some(key);
            self.salt = Some(salt);
            return Ok(());
        }
        let salt = random_array::<SALT_LEN>()?;
        let key = derive(passphrase, &salt)?;
        self.key = Some(key);
        self.salt = Some(salt);
        self.write_map(&BTreeMap::new())
    }

    pub fn get(&mut self, name: &str) -> Result<String, SecretError> {
        self.note("get");
        check_name(name)?;
        let map = self.load_map()?;
        map.get(name).cloned().ok_or(SecretError::NotFound)
    }

    pub fn set(&mut self, name: &str, secret: &str) -> Result<(), SecretError> {
        self.note("set");
        check_name(name)?;
        check_secret(secret)?;
        let mut map = self.load_map()?;
        map.insert(name.to_string(), secret.to_string());
        self.write_map(&map)
    }

    pub fn delete(&mut self, name: &str) -> Result<(), SecretError> {
        self.note("delete");
        check_name(name)?;
        let mut map = self.load_map()?;
        if map.remove(name).is_none() {
            return Err(SecretError::NotFound);
        }
        self.write_map(&map)
    }

    fn load_map(&self) -> Result<BTreeMap<String, String>, SecretError> {
        let key = self.key.ok_or(SecretError::PassphraseRequired)?;
        let bytes = read_optional(&self.path)?.ok_or(SecretError::Corrupt)?;
        let plain = decrypt(&key, &bytes)?;
        serde_json::from_slice(&plain).map_err(|_| SecretError::Corrupt)
    }

    fn write_map(&self, map: &BTreeMap<String, String>) -> Result<(), SecretError> {
        let key = self.key.ok_or(SecretError::PassphraseRequired)?;
        let salt = self.salt.ok_or(SecretError::PassphraseRequired)?;
        let nonce = random_array::<NONCE_LEN>()?;
        let plain = Zeroizing::new(serde_json::to_vec(map).map_err(|_| SecretError::Corrupt)?);
        let cipher = encrypt(&key, &nonce, &plain)?;
        let mut bytes = Vec::with_capacity(HEADER_LEN + cipher.len());
        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&salt);
        bytes.extend_from_slice(&nonce);
        bytes.extend_from_slice(&cipher);
        write_private(&self.path, &bytes)
    }

    fn note(&mut self, action: &str) {
        self.log.push_str(action);
        self.log.push('\n');
    }
}

fn check_name(name: &str) -> Result<(), SecretError> {
    let bytes = name.as_bytes();
    let ok = !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'-' || *byte == b'_');
    if ok {
        Ok(())
    } else {
        Err(SecretError::InvalidName)
    }
}

fn check_secret(secret: &str) -> Result<(), SecretError> {
    if secret.is_empty() {
        Err(SecretError::Empty)
    } else if secret.len() > 4096 {
        Err(SecretError::InvalidName)
    } else {
        Ok(())
    }
}

fn map_keyring(err: keyring::v1::Error) -> SecretError {
    match err {
        keyring::v1::Error::NoEntry => SecretError::NotFound,
        _ => SecretError::Unavailable,
    }
}

fn derive(passphrase: &str, salt: &[u8; SALT_LEN]) -> Result<[u8; 32], SecretError> {
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(passphrase.as_bytes(), salt, &mut key)
        .map_err(|_| SecretError::Unavailable)?;
    Ok(key)
}

fn encrypt(key: &[u8; 32], nonce: &[u8; NONCE_LEN], plain: &[u8]) -> Result<Vec<u8>, SecretError> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    cipher
        .encrypt(Nonce::from_slice(nonce), plain)
        .map_err(|_| SecretError::Unavailable)
}

fn decrypt(key: &[u8; 32], bytes: &[u8]) -> Result<Zeroizing<Vec<u8>>, SecretError> {
    if bytes.len() < HEADER_LEN || &bytes[..4] != MAGIC {
        return Err(SecretError::Corrupt);
    }
    let nonce = &bytes[4 + SALT_LEN..HEADER_LEN];
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let plain = cipher
        .decrypt(Nonce::from_slice(nonce), &bytes[HEADER_LEN..])
        .map_err(|_| SecretError::BadPassphrase)?;
    Ok(Zeroizing::new(plain))
}

fn salt_of(bytes: &[u8]) -> Result<[u8; SALT_LEN], SecretError> {
    if bytes.len() < HEADER_LEN || &bytes[..4] != MAGIC {
        return Err(SecretError::Corrupt);
    }
    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&bytes[4..4 + SALT_LEN]);
    Ok(salt)
}

fn random_master_key() -> Result<String, SecretError> {
    let bytes = random_array::<32>()?;
    Ok(STANDARD.encode(bytes))
}

fn random_array<const N: usize>() -> Result<[u8; N], SecretError> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| SecretError::Unavailable)?;
    Ok(bytes)
}

fn read_optional(path: &Path) -> Result<Option<Vec<u8>>, SecretError> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(SecretError::Corrupt),
    }
}

fn write_private(path: &Path, bytes: &[u8]) -> Result<(), SecretError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| SecretError::Unavailable)?;
    }
    let tmp = path.with_extension("vault.tmp");
    fs::write(&tmp, bytes).map_err(|_| SecretError::Unavailable)?;
    restrict(&tmp);
    fs::rename(&tmp, path).map_err(|_| SecretError::Unavailable)?;
    restrict(path);
    Ok(())
}

fn restrict(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    let _ = path;
}

/// Searches a directory the way the keychain check does.
#[cfg(test)]
pub fn grep_absent(dir: &Path, needle: &str) -> Result<(), String> {
    let output = std::process::Command::new("grep")
        .args(["-R", "-F", "--binary-files=text", needle])
        .arg(dir)
        .output()
        .map_err(|_| "grep could not run".to_string())?;
    let found = String::from_utf8_lossy(&output.stdout);
    if found.trim().is_empty() {
        Ok(())
    } else {
        Err("grep found a secret in logs or config".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(name);
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn file_store_is_used_when_secret_service_is_absent() {
        assert_eq!(choose_kind(false, false), StoreKind::File);
        assert_eq!(choose_kind(true, true), StoreKind::File);
        assert_eq!(choose_kind(false, true), StoreKind::SecretService);
    }

    #[test]
    fn passphrase_file_round_trip_and_grep() {
        let dir = scratch("tallyhand-m25-file");
        let secret = "plain-secret-m25-7c1e9a-do-not-log";
        let passphrase = "correct-horse-battery";
        let mut vault = Vault::File(FileVault::new(dir.join("secrets.vault")));
        assert!(vault.locked());
        assert_eq!(
            vault.set("session", secret).unwrap_err(),
            SecretError::PassphraseRequired
        );
        vault.unlock(passphrase).unwrap();
        vault.set("session", secret).unwrap();
        assert_eq!(vault.get("session").unwrap(), secret);
        ensure_master_key(&mut vault).unwrap();
        let master = vault.get(MASTER_KEY_NAME).unwrap();
        assert_eq!(STANDARD.decode(&master).unwrap().len(), 32);
        vault.delete("session").unwrap();
        assert_eq!(vault.get("session").unwrap_err(), SecretError::NotFound);
        fs::write(dir.join("connection.json"), "{\"mode\":\"unset\"}\n").unwrap();
        fs::write(dir.join("app.log"), vault.log()).unwrap();
        grep_absent(&dir, secret).unwrap();
        grep_absent(&dir, passphrase).unwrap();
        grep_absent(&dir, &master).unwrap();
        let again = FileVault::new(dir.join("secrets.vault"));
        let mut reopened = Vault::File(again);
        assert_eq!(
            reopened.unlock("wrong-passphrase").unwrap_err(),
            SecretError::BadPassphrase
        );
        reopened.unlock(passphrase).unwrap();
        assert_eq!(reopened.get(MASTER_KEY_NAME).unwrap(), master);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn public_errors_do_not_include_a_secret() {
        let secret = "plain-secret-m25-7c1e9a-do-not-log";
        let errors = [
            SecretError::PassphraseRequired,
            SecretError::PassphraseTooShort,
            SecretError::BadPassphrase,
            SecretError::NotFound,
            SecretError::InvalidName,
            SecretError::Empty,
            SecretError::Unavailable,
            SecretError::Corrupt,
        ];
        for err in errors {
            assert!(!public_message(err).contains(secret));
        }
    }

    #[test]
    fn secret_service_round_trip_when_present() {
        if !secret_service_ready() {
            eprintln!("secret service unavailable; file fallback is tested separately");
            return;
        }
        let service = "com.tallyhand.desktop.m25-probe";
        let secret = "ss-probe-value-not-in-files";
        let mut store = ServiceStore::new(service);
        let _ = store.delete("probe");
        store.set("probe", secret).expect("set");
        assert_eq!(store.get("probe").expect("get"), secret);
        store.delete("probe").expect("delete");
        assert_eq!(store.get("probe").unwrap_err(), SecretError::NotFound);
        let dir = scratch("tallyhand-m25-ss");
        fs::write(dir.join("connection.json"), "{\"mode\":\"unset\"}\n").unwrap();
        fs::write(dir.join("app.log"), store.log()).unwrap();
        grep_absent(&dir, secret).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }
}
