//! Optional system-browser sign-in. The callback is `{scheme}://auth/callback`.
//! The scheme is configured from the product name in lowercase.

use std::process::{Command, Stdio};

use url::Url;

/// Builds `{scheme}://auth/callback` for a lowercase scheme.
pub fn callback_url(scheme: &str) -> Result<String, String> {
    if !valid_scheme(scheme) {
        return Err("The sign-in scheme is not allowed".to_string());
    }
    Ok(format!("{scheme}://auth/callback"))
}

/// Scheme declared for the desktop deep-link plugin.
pub fn configured_scheme() -> Result<String, String> {
    let value: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json"))
        .map_err(|_| "The desktop config could not be read".to_string())?;
    let scheme = value["plugins"]["deep-link"]["desktop"]["schemes"][0]
        .as_str()
        .unwrap_or("");
    callback_url(scheme)?;
    Ok(scheme.to_string())
}

/// Accepts only the configured scheme and the `auth/callback` path.
/// The query is not returned, logged, or copied into an error.
pub fn accept_callback(expected_scheme: &str, raw: &str) -> Result<(), String> {
    let url = Url::parse(raw).map_err(|_| "The sign-in link was not recognised".to_string())?;
    let host_and_path =
        url.host_str() == Some("auth") && (url.path() == "/callback" || url.path() == "/callback/");
    let full_path = url.path() == "/auth/callback";
    if url.scheme() != expected_scheme || !(host_and_path || full_path) {
        return Err("The sign-in link was not recognised".to_string());
    }
    Ok(())
}

/// Browser URL for the server sign-in page, after health has succeeded.
pub fn browser_sign_in_target(server: &str, scheme: &str) -> Result<String, String> {
    let callback = callback_url(scheme)?;
    let mut url = crate::origin::app_url(server)?;
    url.set_path("/sign-in");
    url.query_pairs_mut().append_pair("callback", &callback);
    Ok(url.to_string())
}

/// Page the webview opens when the callback arrives. The callback query is not added.
pub fn return_url(server: &str) -> Result<Url, String> {
    crate::origin::app_url(server)
}

/// Opens the system browser. The URL is not included in the error.
pub fn open_browser(url: &str) -> Result<(), String> {
    browser_command(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "The browser could not be opened".to_string())?;
    Ok(())
}

fn valid_scheme(scheme: &str) -> bool {
    let bytes = scheme.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 32
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

fn browser_command(url: &str) -> Command {
    if cfg!(target_os = "windows") {
        let mut command = Command::new("cmd");
        command.args(["/C", "start", "", url]);
        command
    } else if cfg!(target_os = "macos") {
        let mut command = Command::new("open");
        command.arg(url);
        command
    } else {
        let mut command = Command::new("xdg-open");
        command.arg(url);
        command
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn callback_uses_the_given_scheme_and_path() {
        assert_eq!(callback_url("example").unwrap(), "example://auth/callback");
        assert!(callback_url("Example").is_err());
        let scheme = configured_scheme().unwrap();
        assert_eq!(
            callback_url(&scheme).unwrap(),
            format!("{scheme}://auth/callback")
        );
    }

    #[test]
    fn another_scheme_or_path_is_rejected_without_echoing_the_query() {
        let secret = "callback-secret-marker";
        let rejected = [
            format!("https://evil.example/auth/callback?code={secret}"),
            format!("example://other/callback?code={secret}"),
            format!("other://auth/callback?code={secret}"),
        ];
        for raw in &rejected {
            let err = accept_callback("example", raw).unwrap_err();
            assert_eq!(err, "The sign-in link was not recognised");
            assert!(!err.contains(secret));
        }
        accept_callback("example", &format!("example://auth/callback?code={secret}")).unwrap();
        accept_callback("example", "example:///auth/callback").unwrap();
    }

    #[test]
    fn browser_url_points_at_sign_in_and_the_return_url_has_no_query() {
        let target = browser_sign_in_target("http://127.0.0.1:3316/ignored", "example").unwrap();
        assert!(target.starts_with("http://127.0.0.1:3316/sign-in?callback="));
        assert!(target.contains("example"));
        assert!(target.contains("auth"));
        let back = return_url("http://127.0.0.1:3316/sign-in?code=hidden").unwrap();
        assert_eq!(back.as_str(), "http://127.0.0.1:3316/");
        assert!(back.query().is_none());
    }
}
