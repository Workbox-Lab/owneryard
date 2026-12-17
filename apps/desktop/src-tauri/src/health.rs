use serde::Serialize;
use serde_json::Value;

use crate::origin::{app_url, health_url};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthReport {
    pub ok: bool,
    pub product: String,
    pub version: String,
    pub api_version: u64,
    pub reason: String,
}

pub struct ConnectPlan {
    pub navigate: url::Url,
}

/// Calls `GET /api/health`. Sign-in is not planned when this fails.
pub async fn plan_connect(server: &str) -> Result<ConnectPlan, String> {
    let report = fetch_health(server).await?;
    if !report.ok {
        return Err(report.reason);
    }
    Ok(ConnectPlan {
        navigate: app_url(server)?,
    })
}

/// Unauthenticated health check. Redirects are refused.
pub async fn fetch_health(server: &str) -> Result<HealthReport, String> {
    let url = health_url(server)?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|_| "The health check could not start".to_string())?;
    let response = match client.get(url).send().await {
        Ok(response) => response,
        Err(_) => {
            return Ok(failed("The server did not answer a health check"));
        }
    };
    if response.status() != reqwest::StatusCode::OK {
        return Ok(failed("The server did not answer a health check"));
    }
    let body: Value = match response.json().await {
        Ok(body) => body,
        Err(_) => return Ok(failed("The health check was not JSON")),
    };
    Ok(parse_health(&body))
}

fn parse_health(body: &Value) -> HealthReport {
    let Some(record) = body.as_object() else {
        return failed("The health check was not JSON");
    };
    let product = match record.get("product").and_then(Value::as_str) {
        Some(product) if !product.trim().is_empty() => product.to_string(),
        _ => return failed("The health check has no product"),
    };
    let version = match record.get("version").and_then(Value::as_str) {
        Some(version) if !version.trim().is_empty() => version.to_string(),
        _ => return failed("The health check has no version"),
    };
    let api_version = match record.get("api_version").and_then(Value::as_u64) {
        Some(api_version) => api_version,
        None => return failed("The health check has no API version"),
    };
    HealthReport {
        ok: true,
        product,
        version,
        api_version,
        reason: String::new(),
    }
}

fn failed(reason: &str) -> HealthReport {
    HealthReport {
        ok: false,
        product: String::new(),
        version: String::new(),
        api_version: 0,
        reason: reason.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    use super::fetch_health;

    #[tokio::test]
    async fn sign_in_waits_for_health() {
        let down = serve(500, "{\"error\":\"down\"}");
        let report = fetch_health(&down).await.unwrap();
        assert!(!report.ok);

        let up = serve(
            200,
            "{\"product\":\"Example\",\"version\":\"0.0.0\",\"api_version\":1}",
        );
        let report = fetch_health(&up).await.unwrap();
        assert!(report.ok);
        assert_eq!(report.product, "Example");
        assert_eq!(report.api_version, 1);
    }

    fn serve(status: u16, body: &str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let body = body.to_string();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0_u8; 2048];
            let _ = stream.read(&mut buf);
            let header = format!(
                "HTTP/1.1 {status} Test\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                body.len()
            );
            stream.write_all(header.as_bytes()).unwrap();
            stream.write_all(body.as_bytes()).unwrap();
        });
        format!("http://127.0.0.1:{port}")
    }
}
