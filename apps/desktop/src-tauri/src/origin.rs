use url::Url;

/// Capability pattern for one server. The star covers paths, not other hosts.
pub fn remote_pattern(server: &str) -> Result<String, String> {
    let origin = origin_of(server)?;
    Ok(format!("{origin}/*"))
}

/// True when the page is the same scheme, host, and port as the server.
pub fn origin_allowed(page: &str, server: &str) -> bool {
    let Ok(pattern) = remote_pattern(server) else {
        return false;
    };
    pattern_covers(&pattern, page)
}

/// Matches `{origin}/*` the way a path-only URLPattern does.
pub fn pattern_covers(pattern: &str, page: &str) -> bool {
    let Some(origin) = pattern.strip_suffix("/*") else {
        return false;
    };
    if origin.contains('*') {
        return false;
    }
    page == origin || page.starts_with(&format!("{origin}/"))
}

/// `GET /api/health` on the server origin.
pub fn health_url(server: &str) -> Result<Url, String> {
    let mut url = origin_url(server)?;
    url.set_path("/api/health");
    Ok(url)
}

/// The web app root. Sign-in lives on this origin, after health succeeds.
pub fn app_url(server: &str) -> Result<Url, String> {
    origin_url(server)
}

fn origin_of(server: &str) -> Result<String, String> {
    let url = origin_url(server)?;
    let host = url.host_str().ok_or("The URL needs a host")?;
    match url.port() {
        Some(port) => Ok(format!("{}://{host}:{port}", url.scheme())),
        None => Ok(format!("{}://{host}", url.scheme())),
    }
}

fn origin_url(server: &str) -> Result<Url, String> {
    let trimmed = server.trim();
    let mut url = Url::parse(trimmed).map_err(|_| "Enter a full server URL".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("The URL must be http or https".to_string());
    }
    if url.host_str().is_none() {
        return Err("The URL needs a host".to_string());
    }
    let _ = url.set_username("");
    let _ = url.set_password(None);
    url.set_path("/");
    url.set_query(None);
    url.set_fragment(None);
    Ok(url)
}

/// Stable profile id for one origin.
pub fn profile_id(server: &str) -> Result<String, String> {
    let origin = origin_of(server)?;
    Ok(origin
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
        .collect())
}

/// Name shown in the switcher.
pub fn profile_name(server: &str, name: &str) -> String {
    let trimmed = name.trim();
    if !trimmed.is_empty() {
        return trimmed.chars().take(80).collect();
    }
    origin_url(server)
        .ok()
        .and_then(|url| url.host_str().map(ToString::to_string))
        .unwrap_or_else(|| server.chars().take(80).collect())
}

#[cfg(test)]
mod tests {
    use super::{origin_allowed, pattern_covers, remote_pattern};

    #[test]
    fn another_origin_is_denied() {
        let pattern = remote_pattern("http://127.0.0.1:3316/").unwrap();
        assert_eq!(pattern, "http://127.0.0.1:3316/*");
        assert!(pattern_covers(&pattern, "http://127.0.0.1:3316/sign-in"));
        assert!(origin_allowed(
            "http://127.0.0.1:3316/inbox",
            "http://127.0.0.1:3316"
        ));
        assert!(!origin_allowed(
            "http://127.0.0.1:9/",
            "http://127.0.0.1:3316"
        ));
        assert!(!origin_allowed(
            "https://127.0.0.1:3316/",
            "http://127.0.0.1:3316"
        ));
        assert!(!origin_allowed(
            "http://evil.example/inbox",
            "http://127.0.0.1:3316"
        ));
        assert!(!pattern.contains("*."));
    }
}
