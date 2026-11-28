use reqwest::Url;
use serde::Serialize;
use std::net::IpAddr;
use tokio::net::lookup_host;
use std::time::Duration;

const MAX_PAGE_BYTES: usize = 8 * 1024 * 1024;

#[derive(Serialize)]
pub struct WebPage {
    pub url: String,
    pub html: String,
}

fn is_allowed_url(url: &Url) -> bool {
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return false;
    }
    if let Ok(address) = host.parse::<IpAddr>() {
        return is_public_ip(address);
    }
    true
}

fn is_public_ip(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => {
            let octets = ip.octets();
            !(ip.is_private()
                || ip.is_loopback()
                || (octets[0] == 169 && octets[1] == 254)
                || ip.is_unspecified()
                || (octets[0] == 100 && (octets[1] & 0xc0) == 64))
        }
        IpAddr::V6(ip) => {
            let text = ip.to_string();
            !(ip.is_loopback()
                || ip.is_unspecified()
                || text.starts_with("fc")
                || text.starts_with("fd")
                || text.starts_with("fe80"))
        }
    }
}

/// A hostname can resolve to a private address even when its text looks fine.
/// Resolve it before connecting and reject if any answer is not public.
async fn host_is_public(host: &str, port: u16) -> bool {
    match lookup_host((host, port)).await {
        Ok(addresses) => {
            let mut found = false;
            for address in addresses {
                found = true;
                if !is_public_ip(address.ip()) {
                    return false;
                }
            }
            found
        }
        Err(_) => false,
    }
}

#[tauri::command(async)]
pub async fn fetch_web_page(url: String) -> Result<WebPage, String> {
    let parsed = Url::parse(url.trim()).map_err(|_| "Enter a valid web address.".to_string())?;
    if !is_allowed_url(&parsed) {
        return Err("Only public HTTP or HTTPS article links can be opened.".into());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("AnnotateStudio/1.0 (article reader)")
        // Redirects are followed manually below so each hop can be validated
        // (including DNS resolution) before a request is sent.
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| format!("Could not start the article fetch: {error}"))?;

    let mut current = parsed;
    let mut response = None;
    for hop in 0..=5 {
        if !is_allowed_url(&current) {
            return Err("Only public HTTP or HTTPS article links can be opened.".into());
        }
        let host = current.host_str().unwrap_or("");
        let port = current.port_or_known_default().unwrap_or(if current.scheme() == "https" { 443 } else { 80 });
        if !host_is_public(host, port).await {
            return Err("Only public HTTP or HTTPS article links can be opened.".into());
        }
        let next = client.get(current.clone()).send().await;
        let candidate = next.map_err(|error| format!("Could not fetch this page: {error}"))?;
        if candidate.status().is_redirection() && hop < 5 {
            if let Some(location) = candidate.headers().get(reqwest::header::LOCATION) {
                let text = location
                    .to_str()
                    .map_err(|_| "The page redirected to an unsupported address.".to_string())?;
                current = current
                    .join(text)
                    .map_err(|_| "The page redirected to an unsupported address.".to_string())?;
                continue;
            }
        }
        response = Some(candidate.error_for_status().map_err(|error| format!("The page returned an error: {error}"))?);
        break;
    }
    let response = response.ok_or_else(|| "Too many redirects.".to_string())?;
    let final_url = response.url().to_string();
    if !is_allowed_url(response.url()) {
        return Err("The page redirected to an unsupported address.".into());
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("Could not read the page: {error}"))?;
    if bytes.len() > MAX_PAGE_BYTES {
        return Err("This page is too large to open in the article reader.".into());
    }
    let html = String::from_utf8_lossy(&bytes).into_owned();
    Ok(WebPage {
        url: final_url,
        html,
    })
}
