use crate::colors::extract_dominant_colors;
use crate::models::{Annotation, ColorSwatch};
use image::{DynamicImage, GenericImageView, ImageFormat, Rgb, RgbImage, RgbaImage};
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

pub struct SavedMedia {
    pub id: String,
    pub media_type: String, // "image" | "video"
    pub duration_ms: Option<i64>,
    pub file_path: String,
    pub thumb_path: String,
    pub width: u32,
    pub height: u32,
    pub colors: Vec<ColorSwatch>,
}

pub fn ffmpeg_bin() -> &'static str {
    for candidate in ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"] {
        if Path::new(candidate).exists() {
            return candidate;
        }
    }
    "ffmpeg"
}

pub fn ffprobe_bin() -> &'static str {
    for candidate in ["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe"] {
        if Path::new(candidate).exists() {
            return candidate;
        }
    }
    "ffprobe"
}

pub fn is_video_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_lowercase())
            .as_deref(),
        Some("mov" | "mp4" | "m4v" | "webm" | "mkv")
    )
}

pub fn is_supported_media_ext(path: &Path) -> bool {
    is_video_ext(path)
        || matches!(
            path.extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_lowercase())
                .as_deref(),
            Some("png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "tiff" | "tif")
        )
}

pub fn ensure_media_dirs(app_dir: &Path) -> Result<(PathBuf, PathBuf), String> {
    let originals = app_dir.join("media").join("originals");
    let thumbs = app_dir.join("media").join("thumbs");
    fs::create_dir_all(&originals).map_err(|e| format!("Failed creating originals dir: {e}"))?;
    fs::create_dir_all(&thumbs).map_err(|e| format!("Failed creating thumbs dir: {e}"))?;
    Ok((originals, thumbs))
}

pub fn save_image_bytes(app_dir: &Path, bytes: &[u8]) -> Result<SavedMedia, String> {
    let img = image::load_from_memory(bytes)
        .map_err(|e| format!("Could not decode image: {e}"))?;
    save_dynamic_image(app_dir, img)
}

pub fn save_media_from_path(app_dir: &Path, source_path: &Path) -> Result<SavedMedia, String> {
    if is_video_ext(source_path) {
        return save_video_from_path(app_dir, source_path);
    }
    let bytes = fs::read(source_path)
        .map_err(|e| format!("Failed to read file {}: {e}", source_path.display()))?;
    save_image_bytes(app_dir, &bytes)
}

/// Auto-compresses a screen recording (.mov/.mp4/.webm/.m4v) into a tiny, crisp,
/// muted H.264 MP4 (max 1280px, 30fps, yuv420p, faststart) + extracts a poster thumbnail
/// and instant dominant color palette.
pub fn save_video_from_path(app_dir: &Path, source_path: &Path) -> Result<SavedMedia, String> {
    let (originals_dir, thumbs_dir) = ensure_media_dirs(app_dir)?;
    let id = Uuid::new_v4().to_string();
    let out_mp4 = originals_dir.join(format!("{id}.mp4"));
    let thumb_path = thumbs_dir.join(format!("{id}.jpg"));

    let status = Command::new(ffmpeg_bin())
        .args([
            "-y",
            "-i",
            &source_path.to_string_lossy(),
            "-an",
            "-vf",
            "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-r",
            "30",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-movflags",
            "+faststart",
            &out_mp4.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Could not run ffmpeg to compress video: {e}"))?;

    if !status.status.success() {
        let stderr = String::from_utf8_lossy(&status.stderr);
        return Err(format!("Video compression failed: {}", stderr.trim()));
    }

    let (width, height, duration_ms) = probe_video_metadata(&out_mp4)?;

    // Grab poster frame at ~15% into the clip (or 0.2s) for a representative thumbnail
    let poster_sec = ((duration_ms as f64 / 1000.0) * 0.15).clamp(0.0, 1.5);
    let thumb_out = Command::new(ffmpeg_bin())
        .args([
            "-y",
            "-ss",
            &format!("{poster_sec:.3}"),
            "-i",
            &out_mp4.to_string_lossy(),
            "-vframes",
            "1",
            "-vf",
            "scale='min(900,iw)':-2",
            "-q:v",
            "3",
            &thumb_path.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Failed extracting video poster frame: {e}"))?;

    if !thumb_out.status.success() || !thumb_path.exists() {
        // Fallback to first frame at 0.0s
        let _ = Command::new(ffmpeg_bin())
            .args([
                "-y",
                "-i",
                &out_mp4.to_string_lossy(),
                "-vframes",
                "1",
                "-q:v",
                "3",
                &thumb_path.to_string_lossy(),
            ])
            .output();
    }

    let colors = image::open(&thumb_path)
        .map(|img| extract_dominant_colors(&img, 5))
        .unwrap_or_default();

    Ok(SavedMedia {
        id,
        media_type: "video".to_string(),
        duration_ms: Some(duration_ms),
        file_path: out_mp4.to_string_lossy().to_string(),
        thumb_path: thumb_path.to_string_lossy().to_string(),
        width,
        height,
        colors,
    })
}

fn probe_video_metadata(video_path: &Path) -> Result<(u32, u32, i64), String> {
    let out = Command::new(ffprobe_bin())
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "json",
            &video_path.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Failed running ffprobe: {e}"))?;

    let val: serde_json::Value =
        serde_json::from_slice(&out.stdout).unwrap_or_else(|_| serde_json::json!({}));

    let width = val
        .pointer("/streams/0/width")
        .and_then(|v| v.as_u64())
        .unwrap_or(1280) as u32;
    let height = val
        .pointer("/streams/0/height")
        .and_then(|v| v.as_u64())
        .unwrap_or(720) as u32;
    let dur_sec = val
        .pointer("/format/duration")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(3.0);

    Ok((width, height, (dur_sec * 1000.0).round().max(100.0) as i64))
}

/// Extracts a single frame from a video at `timestamp_ms` into a DynamicImage.
pub fn extract_video_frame(video_path: &Path, timestamp_ms: i64) -> Result<DynamicImage, String> {
    let sec = (timestamp_ms.max(0) as f64) / 1000.0;
    let tmp = std::env::temp_dir().join(format!("nifty-frame-{}.jpg", Uuid::new_v4()));

    let out = Command::new(ffmpeg_bin())
        .args([
            "-y",
            "-ss",
            &format!("{sec:.3}"),
            "-i",
            &video_path.to_string_lossy(),
            "-vframes",
            "1",
            "-vf",
            "scale='min(1024,iw)':-2",
            "-q:v",
            "3",
            &tmp.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Failed running ffmpeg frame extract: {e}"))?;

    if !out.status.success() || !tmp.exists() {
        let _ = fs::remove_file(&tmp);
        return Err("Could not extract frame at timestamp".to_string());
    }

    let img = image::open(&tmp).map_err(|e| format!("Could not decode extracted frame: {e}"));
    let _ = fs::remove_file(&tmp);
    img
}

/// Builds a crisp 2x2 storyboard image (4 evenly-spaced keyframes across the video)
/// so local Gemma 4 can observe the full before -> transition -> after motion arc.
pub fn build_video_storyboard(
    video_path: &Path,
    duration_ms: i64,
    out_path: &Path,
) -> Result<PathBuf, String> {
    let dur = duration_ms.max(400) as f64;
    let marks = [0.06, 0.34, 0.66, 0.94];
    let mut frames: Vec<DynamicImage> = Vec::with_capacity(4);

    for m in marks {
        let ts = (dur * m).round() as i64;
        if let Ok(img) = extract_video_frame(video_path, ts) {
            frames.push(img.thumbnail(512, 512));
        }
    }

    if frames.is_empty() {
        return Err("Failed extracting keyframes for storyboard".to_string());
    }
    while frames.len() < 4 {
        frames.push(frames.last().unwrap().clone());
    }

    let (cw, ch) = frames[0].dimensions();
    let pad = 8u32;
    let total_w = cw * 2 + pad * 3;
    let total_h = ch * 2 + pad * 3;
    let mut canvas = RgbImage::from_pixel(total_w, total_h, Rgb([18, 18, 22]));

    let offsets = [
        (pad, pad),
        (cw + pad * 2, pad),
        (pad, ch + pad * 2),
        (cw + pad * 2, ch + pad * 2),
    ];

    for (idx, frame) in frames.iter().take(4).enumerate() {
        let resized = frame.resize_exact(cw, ch, image::imageops::FilterType::Triangle).to_rgb8();
        let (ox, oy) = offsets[idx];
        for (x, y, px) in resized.enumerate_pixels() {
            canvas.put_pixel(ox + x, oy + y, *px);
        }
        // Subtle step number pill (1, 2, 3, 4) in top-left of each cell
        draw_pin_badge(&mut canvas, (ox + 18) as i32, (oy + 18) as i32, idx + 1, Rgb([17, 17, 19]));
    }

    DynamicImage::ImageRgb8(canvas)
        .save_with_format(out_path, ImageFormat::Jpeg)
        .map_err(|e| format!("Failed saving storyboard: {e}"))?;
    Ok(out_path.to_path_buf())
}

pub fn read_clipboard_media_paths() -> Vec<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let script = r#"ObjC.import("AppKit"); var pb = $.NSPasteboard.generalPasteboard; var items = pb.pasteboardItems; var out = []; if (items && !items.isNil()) { var n = items.count; for (var i = 0; i < n; i++) { var u = items.objectAtIndex(i).stringForType($.NSPasteboardTypeFileURL); if (u && !u.isNil()) { var p = $.NSURL.URLWithString(u).path; if (p && !p.isNil()) out.push(ObjC.unwrap(p)); } } } JSON.stringify(out);"#;
        let output = match Command::new("/usr/bin/osascript")
            .arg("-l")
            .arg("JavaScript")
            .arg("-e")
            .arg(script)
            .output()
        {
            Ok(o) if o.status.success() => o,
            _ => return Vec::new(),
        };

        let raw = String::from_utf8_lossy(&output.stdout);
        let paths: Vec<String> = serde_json::from_str(raw.trim()).unwrap_or_default();
        return paths
            .into_iter()
            .map(PathBuf::from)
            .filter(|p| p.is_file() && is_supported_media_ext(p))
            .collect();
    }

    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

/// Copies an image or video file cleanly onto the macOS system clipboard so it can
/// be pasted into Figma, Slack, Messages, Keynote, or Finder.
pub fn copy_file_to_clipboard(file_path: &Path, is_video: bool) -> Result<(), String> {
    if !file_path.exists() {
        return Err("File not found on disk".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let escaped = file_path
            .to_string_lossy()
            .replace('\\', "\\\\")
            .replace('"', "\\\"");

        let script = if is_video {
            format!(
                r#"ObjC.import("AppKit"); var pb = $.NSPasteboard.generalPasteboard; pb.clearContents; var url = $.NSURL.fileURLWithPath("{escaped}"); pb.writeObjects($([url]));"#
            )
        } else {
            // Write BOTH NSImage and file URL so Figma/Slack get crisp pixels AND Finder gets the file
            format!(
                r#"ObjC.import("AppKit"); var pb = $.NSPasteboard.generalPasteboard; pb.clearContents; var url = $.NSURL.fileURLWithPath("{escaped}"); var img = $.NSImage.alloc.initWithContentsOfFile("{escaped}"); if (img && !img.isNil()) {{ pb.writeObjects($([img, url])); }} else {{ pb.writeObjects($([url])); }}"#
            )
        };

        let out = Command::new("/usr/bin/osascript")
            .arg("-l")
            .arg("JavaScript")
            .arg("-e")
            .arg(&script)
            .output()
            .map_err(|e| format!("Clipboard copy failed: {e}"))?;

        if out.status.success() {
            Ok(())
        } else {
            let err = String::from_utf8_lossy(&out.stderr);
            Err(format!("Clipboard copy failed: {}", err.trim()))
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (file_path, is_video);
        Err("File copy is supported on macOS".to_string())
    }
}

pub fn read_clipboard_image_bytes() -> Result<Vec<u8>, String> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| format!("Clipboard unavailable: {e}"))?;
    let img_data = clipboard
        .get_image()
        .map_err(|_| "No image or media files found on clipboard.".to_string())?;

    let width = img_data.width as u32;
    let height = img_data.height as u32;
    let rgba = RgbaImage::from_raw(width, height, img_data.bytes.into_owned())
        .ok_or_else(|| "Failed to interpret clipboard RGBA buffer".to_string())?;

    let dyn_img = DynamicImage::ImageRgba8(rgba);
    let mut png_bytes = Cursor::new(Vec::new());
    dyn_img
        .write_to(&mut png_bytes, ImageFormat::Png)
        .map_err(|e| format!("Failed to encode clipboard image: {e}"))?;
    Ok(png_bytes.into_inner())
}

pub fn encode_annotated_for_mcp(
    file_path: &Path,
    annotations: &[Annotation],
) -> Result<(Vec<u8>, &'static str), String> {
    let img = image::open(file_path)
        .map_err(|e| format!("Failed opening image for encoding: {e}"))?;
    encode_dynamic_annotated_for_mcp(&img, annotations, 1)
}

pub fn encode_dynamic_annotated_for_mcp(
    img: &DynamicImage,
    annotations: &[Annotation],
    starting_pin_num: usize,
) -> Result<(Vec<u8>, &'static str), String> {
    let mut rgb = img.thumbnail(1024, 1024).to_rgb8();

    if !annotations.is_empty() {
        draw_annotations_onto_image(&mut rgb, annotations, starting_pin_num);
    }

    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(rgb)
        .write_to(&mut buf, ImageFormat::Jpeg)
        .map_err(|e| format!("Failed encoding JPEG: {e}"))?;
    Ok((buf.into_inner(), "image/jpeg"))
}

pub fn remove_media_files(file_path: &str, thumb_path: &str) {
    let _ = fs::remove_file(file_path);
    let _ = fs::remove_file(thumb_path);
}

fn save_dynamic_image(app_dir: &Path, img: DynamicImage) -> Result<SavedMedia, String> {
    let (originals_dir, thumbs_dir) = ensure_media_dirs(app_dir)?;
    let id = Uuid::new_v4().to_string();
    let width = img.width();
    let height = img.height();

    let colors = extract_dominant_colors(&img, 5);

    let orig_path = originals_dir.join(format!("{id}.png"));
    img.save_with_format(&orig_path, ImageFormat::Png)
        .map_err(|e| format!("Failed saving original image: {e}"))?;

    // Cap thumbnail primarily by width (900px) so tall full-page screenshots stay crisp
    let thumb_img = if width > 900 || height > 4500 {
        img.thumbnail(900, 4500)
    } else {
        img
    };

    let thumb_path = thumbs_dir.join(format!("{id}.jpg"));
    DynamicImage::ImageRgb8(thumb_img.to_rgb8())
        .save_with_format(&thumb_path, ImageFormat::Jpeg)
        .map_err(|e| format!("Failed saving thumbnail: {e}"))?;

    Ok(SavedMedia {
        id,
        media_type: "image".to_string(),
        duration_ms: None,
        file_path: orig_path.to_string_lossy().to_string(),
        thumb_path: thumb_path.to_string_lossy().to_string(),
        width,
        height,
        colors,
    })
}

// --- Annotation burn-in rendering for MCP visual clarity ---

fn parse_hex_rgb(hex: &str) -> Rgb<u8> {
    let s = hex.trim().trim_start_matches('#');
    if s.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&s[0..2], 16),
            u8::from_str_radix(&s[2..4], 16),
            u8::from_str_radix(&s[4..6], 16),
        ) {
            return Rgb([r, g, b]);
        }
    }
    Rgb([255, 90, 54])
}

fn draw_annotations_onto_image(
    img: &mut RgbImage,
    annotations: &[Annotation],
    starting_pin_num: usize,
) {
    let w = img.width() as f32;
    let h = img.height() as f32;
    let halo = Rgb([15, 15, 18]);

    for (idx, ann) in annotations.iter().enumerate() {
        if ann.points.is_empty() {
            continue;
        }
        let stroke = parse_hex_rgb(&ann.color);
        let pin_num = starting_pin_num + idx;

        if ann.kind == "box" && ann.points.len() >= 2 {
            let x1 = (ann.points[0].x.min(ann.points[1].x) * w).round() as i32;
            let y1 = (ann.points[0].y.min(ann.points[1].y) * h).round() as i32;
            let x2 = (ann.points[0].x.max(ann.points[1].x) * w).round() as i32;
            let y2 = (ann.points[0].y.max(ann.points[1].y) * h).round() as i32;

            draw_thick_line(img, x1, y1, x2, y1, 4, halo);
            draw_thick_line(img, x2, y1, x2, y2, 4, halo);
            draw_thick_line(img, x2, y2, x1, y2, 4, halo);
            draw_thick_line(img, x1, y2, x1, y1, 4, halo);

            draw_thick_line(img, x1, y1, x2, y1, 2, stroke);
            draw_thick_line(img, x2, y1, x2, y2, 2, stroke);
            draw_thick_line(img, x2, y2, x1, y2, 2, stroke);
            draw_thick_line(img, x1, y2, x1, y1, 2, stroke);

            draw_pin_badge(img, x2.max(16), y1.max(16), pin_num, stroke);
        } else if ann.points.len() >= 2 {
            for pair in ann.points.windows(2) {
                let x1 = (pair[0].x * w).round() as i32;
                let y1 = (pair[0].y * h).round() as i32;
                let x2 = (pair[1].x * w).round() as i32;
                let y2 = (pair[1].y * h).round() as i32;
                draw_thick_line(img, x1, y1, x2, y2, 4, halo);
            }
            for pair in ann.points.windows(2) {
                let x1 = (pair[0].x * w).round() as i32;
                let y1 = (pair[0].y * h).round() as i32;
                let x2 = (pair[1].x * w).round() as i32;
                let y2 = (pair[1].y * h).round() as i32;
                draw_thick_line(img, x1, y1, x2, y2, 2, stroke);
            }
            let anchor = ann
                .points
                .iter()
                .min_by(|a, b| a.y.partial_cmp(&b.y).unwrap_or(std::cmp::Ordering::Equal))
                .unwrap_or(&ann.points[0]);
            let ax = (anchor.x * w).round() as i32;
            let ay = (anchor.y * h).round() as i32;
            draw_pin_badge(img, ax.max(16), ay.max(16), pin_num, stroke);
        }
    }
}

fn draw_thick_line(img: &mut RgbImage, x0: i32, y0: i32, x1: i32, y1: i32, radius: i32, color: Rgb<u8>) {
    let dx = (x1 - x0) as f32;
    let dy = (y1 - y0) as f32;
    let steps = dx.abs().max(dy.abs()).max(1.0) as i32;
    let w = img.width() as i32;
    let h = img.height() as i32;

    for s in 0..=steps {
        let t = s as f32 / steps as f32;
        let cx = (x0 as f32 + dx * t).round() as i32;
        let cy = (y0 as f32 + dy * t).round() as i32;
        for oy in -radius..=radius {
            for ox in -radius..=radius {
                if ox * ox + oy * oy <= radius * radius {
                    let px = cx + ox;
                    let py = cy + oy;
                    if px >= 0 && py >= 0 && px < w && py < h {
                        img.put_pixel(px as u32, py as u32, color);
                    }
                }
            }
        }
    }
}

fn draw_pin_badge(img: &mut RgbImage, cx: i32, cy: i32, num: usize, fill: Rgb<u8>) {
    let w = img.width() as i32;
    let h = img.height() as i32;
    let cx = cx.clamp(16, (w - 16).max(16));
    let cy = cy.clamp(16, (h - 16).max(16));
    let r = 13_i32;

    for oy in -(r + 2)..=(r + 2) {
        for ox in -(r + 2)..=(r + 2) {
            let d2 = ox * ox + oy * oy;
            let px = cx + ox;
            let py = cy + oy;
            if px < 0 || py < 0 || px >= w || py >= h {
                continue;
            }
            if d2 <= r * r {
                img.put_pixel(px as u32, py as u32, fill);
            } else if d2 <= (r + 2) * (r + 2) {
                img.put_pixel(px as u32, py as u32, Rgb([255, 255, 255]));
            }
        }
    }

    let digits = num.to_string();
    let total_w = (digits.len() as i32) * 8 - 2;
    let start_x = cx - total_w / 2;
    let start_y = cy - 5;

    for (i, ch) in digits.chars().enumerate() {
        let glyph = digit_bitmap(ch);
        let gx = start_x + (i as i32) * 8;
        for (row_idx, row_bits) in glyph.iter().enumerate() {
            for col_idx in 0..3 {
                if (row_bits >> (2 - col_idx)) & 1 == 1 {
                    for sy in 0..2 {
                        for sx in 0..2 {
                            let px = gx + col_idx * 2 + sx;
                            let py = start_y + (row_idx as i32) * 2 + sy;
                            if px >= 0 && py >= 0 && px < w && py < h {
                                img.put_pixel(px as u32, py as u32, Rgb([255, 255, 255]));
                            }
                        }
                    }
                }
            }
        }
    }
}

fn digit_bitmap(ch: char) -> [u8; 5] {
    match ch {
        '0' => [0b111, 0b101, 0b101, 0b101, 0b111],
        '1' => [0b010, 0b110, 0b010, 0b010, 0b111],
        '2' => [0b111, 0b001, 0b111, 0b100, 0b111],
        '3' => [0b111, 0b001, 0b111, 0b001, 0b111],
        '4' => [0b101, 0b101, 0b111, 0b001, 0b001],
        '5' => [0b111, 0b100, 0b111, 0b001, 0b111],
        '6' => [0b111, 0b100, 0b111, 0b101, 0b111],
        '7' => [0b111, 0b001, 0b010, 0b010, 0b010],
        '8' => [0b111, 0b101, 0b111, 0b101, 0b111],
        '9' => [0b111, 0b101, 0b111, 0b001, 0b111],
        _ => [0b000, 0b000, 0b000, 0b000, 0b000],
    }
}

/// Composes a slice of `(1-based index, image_path)` references into a single flat
/// masonry contact board JPEG with crisp numbered badges (`#1`, `#2`, ...) in the
/// top-left of every tile so multimodal AI agents see an entire collection or context
/// window at once while staying sharp and token-efficient.
pub fn build_masonry_board_for_mcp(
    entries: &[(usize, &str)],
    board_width: u32,
) -> Option<(Vec<u8>, &'static str)> {
    if entries.is_empty() {
        return None;
    }

    let col_count: usize = match entries.len() {
        1 => 1,
        2 => 2,
        3..=6 => 3,
        _ => 4,
    };

    let pad: u32 = 16;
    let gutter: u32 = 14;
    let usable_w = board_width.saturating_sub(pad * 2 + gutter * (col_count as u32 - 1));
    let col_w = (usable_w / col_count as u32).max(180);

    // Prepare resized RGB tiles with tall-page 2:3 top-crop matching Nifty's UI
    let mut prepared: Vec<(usize, RgbImage)> = Vec::new();
    for (num, path_str) in entries {
        let path = Path::new(path_str);
        if !path.exists() {
            continue;
        }
        let Ok(mut img) = image::open(path) else {
            continue;
        };
        let (w, h) = img.dimensions();
        if w == 0 || h == 0 {
            continue;
        }
        // Clamp tall full-page web captures cleanly to top 2:3 band
        let max_crop_h = ((w as f32) * 1.5).round() as u32;
        if h > max_crop_h && max_crop_h > 0 {
            img = img.crop_imm(0, 0, w, max_crop_h);
        }
        let (cw, ch) = img.dimensions();
        let target_h = (((ch as f32) * (col_w as f32) / (cw as f32)).round() as u32).max(80);
        let tile = img
            .resize_exact(col_w, target_h, image::imageops::FilterType::Triangle)
            .to_rgb8();
        prepared.push((*num, tile));
    }

    if prepared.is_empty() {
        return None;
    }

    // Shortest-column masonry packing
    let mut col_heights: Vec<u32> = vec![pad; col_count];
    let mut placements: Vec<(usize, u32, u32, RgbImage)> = Vec::with_capacity(prepared.len());

    for (num, tile) in prepared {
        let mut best_col = 0usize;
        for c in 1..col_count {
            if col_heights[c] < col_heights[best_col] {
                best_col = c;
            }
        }
        let x = pad + (best_col as u32) * (col_w + gutter);
        let y = col_heights[best_col];
        let tile_h = tile.height();
        col_heights[best_col] = y + tile_h + gutter;
        placements.push((num, x, y, tile));
    }

    let board_h = col_heights
        .into_iter()
        .max()
        .unwrap_or(pad * 2)
        .saturating_sub(gutter)
        + pad;
    let board_h = board_h.clamp(220, 2600);

    // Matte dark studio board background (#111114)
    let mut canvas = RgbImage::from_pixel(board_width, board_h, Rgb([17, 17, 20]));
    let border_col = Rgb([46, 46, 54]);

    for (num, x, y, tile) in placements {
        if y >= board_h {
            continue;
        }
        let tw = tile.width();
        let th = tile.height().min(board_h.saturating_sub(y));

        // Subtle 1px outer frame around each tile
        if x > 0 && y > 0 {
            for bx in (x - 1)..=(x + tw).min(board_width - 1) {
                canvas.put_pixel(bx, y - 1, border_col);
                if y + th < board_h {
                    canvas.put_pixel(bx, y + th, border_col);
                }
            }
            for by in y..(y + th).min(board_h) {
                canvas.put_pixel(x - 1, by, border_col);
                if x + tw < board_width {
                    canvas.put_pixel(x + tw, by, border_col);
                }
            }
        }

        // Blit tile pixels
        for ty in 0..th {
            for tx in 0..tw {
                if x + tx < board_width && y + ty < board_h {
                    canvas.put_pixel(x + tx, y + ty, *tile.get_pixel(tx, ty));
                }
            }
        }

        // High-contrast numbered corner badge (#1, #2, ...) matching Markdown index
        draw_pin_badge(
            &mut canvas,
            (x + 20) as i32,
            (y + 20) as i32,
            num,
            Rgb([17, 17, 20]),
        );
    }

    let mut out = Cursor::new(Vec::new());
    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85);
    enc.encode_image(&DynamicImage::ImageRgb8(canvas)).ok()?;
    Some((out.into_inner(), "image/jpeg"))
}
