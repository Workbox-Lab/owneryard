use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// One local proposal as the shell shows it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalProposal {
    pub id: String,
    pub status: String,
    pub preview_hash: String,
    pub formatted: String,
    pub kind: String,
    pub ledger_ref: Option<String>,
}

/// Audit chain summary for the local books screen.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAudit {
    pub chain_valid: bool,
    pub kinds: Vec<String>,
}

/// Calls the loopback backend with the shell token. The token is not returned.
pub async fn list_proposals(base: &str, token: &str) -> Result<Vec<LocalProposal>, String> {
    let value = request(base, token, "GET", "/api/proposals", None).await?;
    serde_json::from_value(value).map_err(|_| "The local proposals could not be read".to_string())
}

pub async fn create_proposal(
    base: &str,
    token: &str,
    kind: &str,
    total_minor: i64,
) -> Result<LocalProposal, String> {
    let body = json!({
        "kind": kind,
        "totalMinor": total_minor,
        "preview": { "totalMinor": total_minor.to_string() },
        "ledgerPayload": { "local": true },
        "input": { "local": true }
    });
    let value = request(base, token, "POST", "/api/proposals", Some(body)).await?;
    serde_json::from_value(value).map_err(|_| "The local proposal could not be created".to_string())
}

pub async fn approve_proposal(
    base: &str,
    token: &str,
    id: &str,
    preview_hash: &str,
) -> Result<LocalProposal, String> {
    let path = format!("/api/proposals/{id}/approve");
    let body = json!({ "previewHash": preview_hash });
    let value = request(base, token, "POST", &path, Some(body)).await?;
    serde_json::from_value(value).map_err(|_| "The local proposal could not be approved".to_string())
}

pub async fn read_audit(base: &str, token: &str) -> Result<LocalAudit, String> {
    let value = request(base, token, "GET", "/api/audit", None).await?;
    let chain_valid = value
        .get("chainValid")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let kinds = value
        .get("events")
        .and_then(Value::as_array)
        .map(|events| {
            events
                .iter()
                .filter_map(|event| {
                    event
                        .get("body")
                        .and_then(|body| body.get("kind"))
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(LocalAudit { chain_valid, kinds })
}

async fn request(
    base: &str,
    token: &str,
    method: &str,
    path: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    if !base.starts_with("http://127.0.0.1:") {
        return Err("The local backend is not on loopback".to_string());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| "The local backend could not be reached".to_string())?;
    let url = format!("{base}{path}");
    let mut builder = match method {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        _ => return Err("The local backend call is not allowed".to_string()),
    };
    builder = builder.bearer_auth(token);
    if let Some(payload) = body {
        builder = builder.json(&payload);
    }
    let response = builder
        .send()
        .await
        .map_err(|_| "The local backend could not be reached".to_string())?;
    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err("The local backend refused the request".to_string());
    }
    if !response.status().is_success() {
        return Err("The local backend refused the request".to_string());
    }
    response
        .json()
        .await
        .map_err(|_| "The local backend answer could not be read".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn refuses_a_base_that_is_not_loopback() {
        let error = list_proposals("http://example.com:9", "token")
            .await
            .expect_err("non-loopback");
        assert!(error.contains("loopback"));
        let error = create_proposal("https://127.0.0.1:9", "token", "create_invoice", 100)
            .await
            .expect_err("https is not the loopback http base");
        assert!(error.contains("loopback"));
    }
}
