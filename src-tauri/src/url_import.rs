use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

pub struct DownloadedMedia {
    pub temp_dir: PathBuf,
    pub files: Vec<(PathBuf, String)>, // (local_temp_path, suggested_title)
    pub source_url: String,
}

impl Drop for DownloadedMedia {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.temp_dir);
    }
}

pub fn yt_dlp_bin() -> Option<&'static str> {
    for candidate in ["/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp"] {
        if Path::new(candidate).exists() {
            return Some(candidate);
        }
    }
    None
}

pub fn read_clipboard_url() -> Option<String> {
    let mut cb = arboard::Clipboard::new().ok()?;
    let text = cb.get_text().ok()?;
    let trimmed = text.trim();
    if is_http_url(trimmed) && !trimmed.contains(char::is_whitespace) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub fn is_http_url(input: &str) -> bool {
    let s = input.trim();
    (s.starts_with("https://") || s.starts_with("http://")) && s.len() > 10
}

pub fn open_external_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !is_http_url(trimmed) {
        return Err("Only http:// and https:// URLs can be opened.".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("/usr/bin/open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("Failed opening URL: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("Opening external URLs is supported on macOS".to_string())
    }
}

/// Resolves a public URL (X/Twitter post, direct image/video, YouTube/Vimeo/etc. via yt-dlp,
/// or web page Open Graph image) into downloaded local temporary media files ready for Nifty.
pub fn fetch_media_from_url(raw_url: &str) -> Result<DownloadedMedia, String> {
    let url = raw_url.trim().to_string();
    if !is_http_url(&url) {
        return Err("Enter a valid http:// or https:// URL.".to_string());
    }

    let temp_dir = std::env::temp_dir().join(format!("nifty-url-{}", Uuid::new_v4()));
    fs::create_dir_all(&temp_dir).map_err(|e| format!("Failed creating temp dir: {e}"))?;

    // 1. X / Twitter post URL -> grab ALL photos + videos via public FxTwitter JSON API
    if let Some(tweet_id) = extract_x_status_id(&url) {
        match fetch_x_post_media(&tweet_id, &temp_dir) {
            Ok(files) if !files.is_empty() => {
                return Ok(DownloadedMedia {
                    temp_dir,
                    files,
                    source_url: url,
                });
            }
            Err(x_err) => {
                // Fallback to yt-dlp for X video if available
                if let Ok(files) = fetch_with_yt_dlp(&url, &temp_dir) {
                    if !files.is_empty() {
                        return Ok(DownloadedMedia {
                            temp_dir,
                            files,
                            source_url: url,
                        });
                    }
                }
                let _ = fs::remove_dir_all(&temp_dir);
                return Err(x_err);
            }
            _ => {}
        }
    }

    // 2. Direct image or video URL (check Content-Type via HEAD or extension)
    if let Some((ext, _is_media)) = probe_direct_media_ext(&url) {
        let dest = temp_dir.join(format!("direct.{ext}"));
        if download_to_file(&url, &dest).is_ok() && dest.exists() {
            let title = host_label(&url);
            return Ok(DownloadedMedia {
                temp_dir,
                files: vec![(dest, title)],
                source_url: url,
            });
        }
    }

    // 3. Video sites (YouTube, Vimeo, TikTok, Instagram, Reddit, Loom, etc.) via yt-dlp
    if looks_like_video_platform(&url) {
        if let Ok(files) = fetch_with_yt_dlp(&url, &temp_dir) {
            if !files.is_empty() {
                return Ok(DownloadedMedia {
                    temp_dir,
                    files,
                    source_url: url,
                });
            }
        }
    }

    // 4. General web page -> inspect og:video / og:image / twitter:image metadata
    if let Ok(files) = fetch_open_graph_media(&url, &temp_dir) {
        if !files.is_empty() {
            return Ok(DownloadedMedia {
                temp_dir,
                files,
                source_url: url,
            });
        }
    }

    // 5. Final fallback to yt-dlp for unknown sites that embed video
    if !looks_like_video_platform(&url) {
        if let Ok(files) = fetch_with_yt_dlp(&url, &temp_dir) {
            if !files.is_empty() {
                return Ok(DownloadedMedia {
                    temp_dir,
                    files,
                    source_url: url,
                });
            }
        }
    }

    let _ = fs::remove_dir_all(&temp_dir);
    Err(format!(
        "Couldn't find downloadable image or video media at {}. (Private or login-gated posts cannot be imported.)",
        host_label(&url)
    ))
}

fn extract_x_status_id(url: &str) -> Option<String> {
    let lower = url.to_lowercase();
    let is_x = lower.contains("://x.com/")
        || lower.contains("://www.x.com/")
        || lower.contains("://twitter.com/")
        || lower.contains("://www.twitter.com/")
        || lower.contains("://mobile.twitter.com/")
        || lower.contains("://fxtwitter.com/")
        || lower.contains("://vxtwitter.com/");
    if !is_x {
        return None;
    }

    let after = url
        .split("/status/")
        .nth(1)
        .or_else(|| url.split("/statuses/").nth(1))?;
    let id: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
    if id.len() >= 5 {
        Some(id)
    } else {
        None
    }
}

fn fetch_x_post_media(tweet_id: &str, temp_dir: &Path) -> Result<Vec<(PathBuf, String)>, String> {
    let api_url = format!("https://api.fxtwitter.com/status/{tweet_id}");
    let out = Command::new("/usr/bin/curl")
        .args([
            "-sSLf",
            "--max-time",
            "15",
            "-H",
            "User-Agent: Nifty/0.1 (macOS Inspiration Library)",
            &api_url,
        ])
        .output()
        .map_err(|e| format!("Failed contacting X media endpoint: {e}"))?;

    if !out.status.success() {
        return Err("Could not fetch X post (it may be private, deleted, or unavailable).".to_string());
    }

    let val: serde_json::Value = serde_json::from_slice(&out.stdout)
        .map_err(|_| "Unexpected response while reading X post metadata.".to_string())?;

    let handle = val
        .pointer("/tweet/author/screen_name")
        .and_then(|v| v.as_str())
        .map(|s| format!("@{s}"))
        .unwrap_or_else(|| "X post".to_string());

    let mut media_urls: Vec<(String, String)> = Vec::new(); // (url, ext)

    // Collect from tweet.media.all[] (handles mixed photos + videos + GIFs cleanly!)
    if let Some(arr) = val.pointer("/tweet/media/all").and_then(|v| v.as_array()) {
        for item in arr {
            let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(murl) = item.get("url").and_then(|v| v.as_str()) {
                let ext = if kind == "video" || kind == "gif" {
                    "mp4".to_string()
                } else {
                    ext_from_url_hint(murl).unwrap_or_else(|| "jpg".to_string())
                };
                media_urls.push((murl.to_string(), ext));
            }
        }
    }

    // Fallback to photos[] and videos[] if all[] wasn't present
    if media_urls.is_empty() {
        if let Some(photos) = val.pointer("/tweet/media/photos").and_then(|v| v.as_array()) {
            for p in photos {
                if let Some(u) = p.get("url").and_then(|v| v.as_str()) {
                    media_urls.push((
                        u.to_string(),
                        ext_from_url_hint(u).unwrap_or_else(|| "jpg".to_string()),
                    ));
                }
            }
        }
        if let Some(videos) = val.pointer("/tweet/media/videos").and_then(|v| v.as_array()) {
            for v in videos {
                if let Some(u) = v.get("url").and_then(|v| v.as_str()) {
                    media_urls.push((u.to_string(), "mp4".to_string()));
                }
            }
        }
    }

    // Also check quote tweet media if the main tweet has no media of its own
    if media_urls.is_empty() {
        if let Some(arr) = val
            .pointer("/tweet/quote/media/all")
            .and_then(|v| v.as_array())
        {
            for item in arr {
                let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(murl) = item.get("url").and_then(|v| v.as_str()) {
                    let ext = if kind == "video" || kind == "gif" {
                        "mp4".to_string()
                    } else {
                        ext_from_url_hint(murl).unwrap_or_else(|| "jpg".to_string())
                    };
                    media_urls.push((murl.to_string(), ext));
                }
            }
        }
    }

    if media_urls.is_empty() {
        return Err("That X post doesn't contain any images or videos.".to_string());
    }

    let mut files = Vec::new();
    for (idx, (murl, ext)) in media_urls.into_iter().enumerate() {
        let dest = temp_dir.join(format!("x_{idx}.{ext}"));
        if download_to_file(&murl, &dest).is_ok() && dest.exists() {
            files.push((dest, handle.clone()));
        }
    }

    if files.is_empty() {
        Err("Failed downloading media from X post.".to_string())
    } else {
        Ok(files)
    }
}

fn fetch_with_yt_dlp(url: &str, temp_dir: &Path) -> Result<Vec<(PathBuf, String)>, String> {
    let bin = yt_dlp_bin().ok_or_else(|| "yt-dlp is not installed".to_string())?;
    let template = temp_dir.join("yt_%(id)s.%(ext)s");

    let out = Command::new(bin)
        .env(
            "PATH",
            "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
        )
        .args([
            "--no-playlist",
            "--no-warnings",
            "--max-filesize",
            "150M",
            "-f",
            "bestvideo[height<=1080][ext=mp4]/best[height<=1080][ext=mp4]/best[height<=1080]/best",
            "-o",
            &template.to_string_lossy(),
            url,
        ])
        .output()
        .map_err(|e| format!("Failed launching yt-dlp: {e}"))?;

    if !out.status.success() {
        return Err("yt-dlp could not download media from this URL".to_string());
    }

    let mut files = Vec::new();
    let label = host_label(url);
    if let Ok(entries) = fs::read_dir(temp_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() && crate::media::is_supported_media_ext(&p) {
                files.push((p, label.clone()));
            }
        }
    }
    Ok(files)
}

fn fetch_open_graph_media(url: &str, temp_dir: &Path) -> Result<Vec<(PathBuf, String)>, String> {
    let out = Command::new("/usr/bin/curl")
        .args([
            "-sSLf",
            "--max-time",
            "12",
            "--max-filesize",
            "2097152",
            "-H",
            "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
            url,
        ])
        .output()
        .map_err(|e| format!("Failed fetching page: {e}"))?;

    if !out.status.success() {
        return Err("Could not load page HTML".to_string());
    }

    let html = String::from_utf8_lossy(&out.stdout);
    let candidate = extract_meta_content(&html, "og:video:secure_url")
        .or_else(|| extract_meta_content(&html, "og:video"))
        .or_else(|| extract_meta_content(&html, "og:image:secure_url"))
        .or_else(|| extract_meta_content(&html, "og:image"))
        .or_else(|| extract_meta_content(&html, "twitter:image"))
        .ok_or_else(|| "No Open Graph media found".to_string())?;

    let resolved = resolve_url(url, &candidate);
    let ext = probe_direct_media_ext(&resolved)
        .map(|(e, _)| e)
        .or_else(|| ext_from_url_hint(&resolved))
        .unwrap_or_else(|| "jpg".to_string());

    let dest = temp_dir.join(format!("og.{ext}"));
    download_to_file(&resolved, &dest)?;
    Ok(vec![(dest, host_label(url))])
}

fn probe_direct_media_ext(url: &str) -> Option<(String, bool)> {
    if let Some(ext) = ext_from_url_hint(url) {
        return Some((ext, true));
    }

    let out = Command::new("/usr/bin/curl")
        .args(["-sSLI", "--max-time", "8", url])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }

    let headers = String::from_utf8_lossy(&out.stdout).to_lowercase();
    for line in headers.lines().rev() {
        if let Some(rest) = line.strip_prefix("content-type:") {
            let ct = rest.trim().split(';').next().unwrap_or("");
            return match ct {
                "image/png" => Some(("png".into(), true)),
                "image/jpeg" | "image/jpg" => Some(("jpg".into(), true)),
                "image/webp" => Some(("webp".into(), true)),
                "image/gif" => Some(("gif".into(), true)),
                "video/mp4" => Some(("mp4".into(), true)),
                "video/quicktime" => Some(("mov".into(), true)),
                "video/webm" => Some(("webm".into(), true)),
                _ => None,
            };
        }
    }
    None
}

fn ext_from_url_hint(url: &str) -> Option<String> {
    let without_query = url.split('?').next().unwrap_or(url).split('#').next().unwrap_or(url);
    let lower = without_query.to_lowercase();
    for ext in ["png", "jpg", "jpeg", "webp", "gif", "mp4", "mov", "m4v", "webm"] {
        if lower.ends_with(&format!(".{ext}")) {
            return Some(if ext == "jpeg" { "jpg".into() } else { ext.into() });
        }
    }
    // Twitter image query format: ?format=png or ?format=jpg
    if let Some(q) = url.split('?').nth(1) {
        for pair in q.split('&') {
            if let Some(fmt) = pair.strip_prefix("format=") {
                let f = fmt.to_lowercase();
                if matches!(f.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif") {
                    return Some(if f == "jpeg" { "jpg".into() } else { f });
                }
            }
        }
    }
    None
}

fn download_to_file(url: &str, dest: &Path) -> Result<(), String> {
    let out = Command::new("/usr/bin/curl")
        .args([
            "-sSLf",
            "--max-time",
            "45",
            "-H",
            "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
            "-o",
            &dest.to_string_lossy(),
            url,
        ])
        .output()
        .map_err(|e| format!("Failed downloading media: {e}"))?;

    if !out.status.success() {
        return Err("Media download failed".to_string());
    }
    Ok(())
}

fn looks_like_video_platform(url: &str) -> bool {
    let lower = url.to_lowercase();
    [
        "youtube.com/",
        "youtu.be/",
        "vimeo.com/",
        "tiktok.com/",
        "instagram.com/",
        "reddit.com/",
        "loom.com/",
        "streamable.com/",
        "threads.net/",
        "bsky.app/",
    ]
    .iter()
    .any(|d| lower.contains(d))
}

fn extract_meta_content(html: &str, key: &str) -> Option<String> {
    let lower = html.to_lowercase();
    let needle_prop = format!("property=\"{}\"", key.to_lowercase());
    let needle_name = format!("name=\"{}\"", key.to_lowercase());
    let needle_prop_sq = format!("property='{}'", key.to_lowercase());
    let needle_name_sq = format!("name='{}'", key.to_lowercase());

    let pos = lower
        .find(&needle_prop)
        .or_else(|| lower.find(&needle_name))
        .or_else(|| lower.find(&needle_prop_sq))
        .or_else(|| lower.find(&needle_name_sq))?;

    // Find enclosing <meta ...> tag
    let tag_start = lower[..pos].rfind("<meta")?;
    let tag_end = lower[pos..].find('>')? + pos + 1;
    let tag = &html[tag_start..tag_end];
    let tag_lower = &lower[tag_start..tag_end];

    let c_pos = tag_lower.find("content=")?;
    let rest = &tag[c_pos + 8..];
    let quote = rest.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let inner = &rest[1..];
    let end = inner.find(quote)?;
    let val = inner[..end].replace("&amp;", "&").trim().to_string();
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

fn resolve_url(base: &str, candidate: &str) -> String {
    if candidate.starts_with("http://") || candidate.starts_with("https://") {
        return candidate.to_string();
    }
    if candidate.starts_with("//") {
        return format!("https:{candidate}");
    }
    // Extract origin (scheme://host)
    if let Some(scheme_end) = base.find("://") {
        let rest = &base[scheme_end + 3..];
        let origin_end = rest.find('/').map(|i| scheme_end + 3 + i).unwrap_or(base.len());
        let origin = &base[..origin_end];
        if candidate.starts_with('/') {
            return format!("{origin}{candidate}");
        }
        return format!("{origin}/{candidate}");
    }
    candidate.to_string()
}

pub fn host_label(url: &str) -> String {
    let without_scheme = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
        .unwrap_or(url);
    let host = without_scheme
        .split('/')
        .next()
        .unwrap_or("link")
        .trim_start_matches("www.");
    host.to_string()
}
