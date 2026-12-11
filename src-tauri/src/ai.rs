use crate::models::{AiAnalysisResult, ChatMessage, ColorSwatch, Item};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use tokio::process::Command;

const EXEC_PATH: &str =
    "/Library/Frameworks/Python.framework/Versions/3.14/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";

const ANALYSIS_PROMPT: &str = r##"You are a senior product & visual designer curating a private design inspiration library.
Examine this screenshot or design reference and return ONLY valid JSON with this exact shape:
{
  "description": "1-2 concise sentences describing the visual style, composition, typography, lighting, and design craft.",
  "tags": ["5 to 7 short lowercase kebab-case tags describing style, UI pattern, medium, typography, and mood"],
  "recreatePrompt": "A concise, vivid prompt (2-3 sentences) someone could paste into an AI design or coding tool to create something with a similar aesthetic, layout structure, color palette, typography, and atmosphere."
}

Rules:
- "tags" must be lowercase, no # prefix, concise (1-2 words hyphenated).
- Output ONLY the JSON object, nothing else."##;

#[derive(Deserialize)]
struct RawAiPayload {
    description: Option<String>,
    tags: Option<Vec<String>>,
    #[serde(alias = "recreate_prompt")]
    recreate_prompt: Option<String>,
    #[serde(alias = "recreatePrompt")]
    recreate_prompt_camel: Option<String>,
}

pub fn default_litert_bin() -> String {
    let candidates = [
        "/Library/Frameworks/Python.framework/Versions/3.14/bin/litert-lm",
        "/Library/Frameworks/Python.framework/Versions/3.13/bin/litert-lm",
        "/Library/Frameworks/Python.framework/Versions/3.12/bin/litert-lm",
        "/opt/homebrew/bin/litert-lm",
        "/usr/local/bin/litert-lm",
    ];
    for c in candidates {
        if Path::new(c).exists() {
            return c.to_string();
        }
    }
    "litert-lm".to_string()
}

pub fn default_model_path() -> String {
    if let Ok(home) = std::env::var("HOME") {
        let p = PathBuf::from(&home)
            .join("models")
            .join("gemma-4-E2B")
            .join("gemma-4-E2B-it.litertlm");
        if p.exists() {
            return p.to_string_lossy().to_string();
        }
        let litert_dir = PathBuf::from(&home).join(".litert-lm").join("models");
        if let Ok(entries) = std::fs::read_dir(litert_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) == Some("litertlm") {
                    return path.to_string_lossy().to_string();
                }
            }
        }
    }
    String::new()
}

pub fn is_local_gemma_ready(litert_bin: &str, model_path: &str) -> bool {
    if model_path.trim().is_empty() || !Path::new(model_path.trim()).exists() {
        return false;
    }
    if litert_bin.contains('/') {
        Path::new(litert_bin.trim()).exists()
    } else {
        !litert_bin.trim().is_empty()
    }
}

const VIDEO_ANALYSIS_PROMPT: &str = r##"You are a senior product & motion designer curating a private UI interaction library.
This image is a 2x2 storyboard (frames 1, 2, 3, 4 in chronological order) extracted from a screen recording of a UI interaction or motion clip.
Examine how the UI changes across frames 1 -> 2 -> 3 -> 4 and return ONLY valid JSON with this exact shape:
{
  "description": "1-2 concise sentences describing the UI interaction, motion transition, visual style, and craft across the sequence.",
  "tags": ["5 to 7 short lowercase kebab-case tags including motion/interaction tags like micro-interaction, transition, hover, modal, plus style tags"],
  "recreatePrompt": "A concise, vivid prompt (2-3 sentences) someone could paste into an AI coding or motion tool to recreate this interaction, animation feel, layout structure, and color palette."
}

Rules:
- "tags" must be lowercase, no # prefix, concise (1-2 words hyphenated).
- Output ONLY the JSON object, nothing else."##;

pub fn format_timestamp_ms(ms: i64) -> String {
    let total_tenths = (ms.max(0) as f64 / 100.0).round() as i64;
    let mins = total_tenths / 600;
    let secs = (total_tenths % 600) / 10;
    let tenths = total_tenths % 10;
    format!("{mins}:{secs:02}.{tenths}")
}

pub async fn analyze_screenshot_local(
    image_path: &Path,
    litert_bin: &str,
    model_path: &str,
    backend: &str,
    is_video_storyboard: bool,
) -> Result<AiAnalysisResult, String> {
    if !Path::new(model_path).exists() {
        return Err(format!("Local Gemma 4 model not found at: {model_path}"));
    }

    let backend_clean = match backend.trim() {
        "cpu" => "cpu",
        _ => "gpu",
    };

    let prompt = if is_video_storyboard {
        VIDEO_ANALYSIS_PROMPT
    } else {
        ANALYSIS_PROMPT
    };

    let output = Command::new(litert_bin)
        .env("PATH", EXEC_PATH)
        .arg("run")
        .arg(model_path)
        .arg("--attachment")
        .arg(image_path)
        .arg("--backend")
        .arg(backend_clean)
        .arg("--vision-backend")
        .arg(backend_clean)
        .arg("--cache")
        .arg("disk")
        .arg("--temperature")
        .arg("0.3")
        .arg("--prompt")
        .arg(prompt)
        .output()
        .await
        .map_err(|e| format!("Failed launching litert-lm ({litert_bin}): {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = if !stderr.trim().is_empty() {
            stderr.trim().to_string()
        } else {
            stdout.trim().to_string()
        };
        return Err(format!("Gemma 4 error: {detail}"));
    }

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let json_str = extract_json_object(&stdout)
        .ok_or_else(|| format!("Gemma 4 did not return valid JSON. Output: {}", truncate(&stdout, 180)))?;

    let parsed: RawAiPayload = serde_json::from_str(&json_str)
        .map_err(|e| format!("Could not parse Gemma 4 JSON: {e}"))?;

    let description = parsed.description.unwrap_or_default().trim().to_string();
    let recreate_prompt = parsed
        .recreate_prompt_camel
        .or(parsed.recreate_prompt)
        .unwrap_or_default()
        .trim()
        .to_string();

    let tags: Vec<String> = parsed
        .tags
        .unwrap_or_default()
        .into_iter()
        .map(|t| {
            t.trim()
                .trim_start_matches('#')
                .to_lowercase()
                .replace(' ', "-")
        })
        .filter(|t| !t.is_empty() && t.len() <= 32)
        .take(8)
        .collect();

    Ok(AiAnalysisResult {
        description,
        tags,
        colors: Vec::new(),
        recreate_prompt,
    })
}

pub fn aggregate_palette(items: &[Item], limit: usize) -> Vec<ColorSwatch> {
    let mut counts: HashMap<String, (String, usize)> = HashMap::new();
    for item in items {
        for c in &item.colors {
            let key = c.hex.to_uppercase();
            let entry = counts.entry(key).or_insert_with(|| (c.name.clone(), 0));
            entry.1 += 1;
        }
    }
    let mut ranked: Vec<(String, String, usize)> = counts
        .into_iter()
        .map(|(hex, (name, cnt))| (hex, name, cnt))
        .collect();
    ranked.sort_by(|a, b| b.2.cmp(&a.2).then_with(|| a.0.cmp(&b.0)));

    ranked
        .into_iter()
        .take(limit)
        .map(|(hex, name, _)| ColorSwatch { hex, name })
        .collect()
}

pub fn annotation_region_label(points: &[crate::models::AnnotationPoint]) -> String {
    if points.is_empty() {
        return "highlighted area".to_string();
    }
    let (mut min_x, mut max_x) = (1.0_f32, 0.0_f32);
    let (mut min_y, mut max_y) = (1.0_f32, 0.0_f32);
    for p in points {
        min_x = min_x.min(p.x);
        max_x = max_x.max(p.x);
        min_y = min_y.min(p.y);
        max_y = max_y.max(p.y);
    }
    let cx = (min_x + max_x) / 2.0;
    let cy = (min_y + max_y) / 2.0;
    let v = if cy < 0.33 {
        "top"
    } else if cy > 0.66 {
        "bottom"
    } else {
        "middle"
    };
    let h = if cx < 0.33 {
        "left"
    } else if cx > 0.66 {
        "right"
    } else {
        "center"
    };
    format!("{v}-{h}")
}

pub async fn synthesize_collection_taste_local(
    collection_name: &str,
    previous_taste: Option<&str>,
    items: &[Item],
    litert_bin: &str,
    model_path: &str,
    backend: &str,
) -> Result<(String, Vec<ColorSwatch>), String> {
    if items.is_empty() {
        return Err("Add at least one screenshot to synthesize taste.".to_string());
    }
    if !Path::new(model_path).exists() {
        return Err(format!("Local Gemma 4 model not found at: {model_path}"));
    }

    let palette = aggregate_palette(items, 5);
    let mut digest = String::new();
    for (idx, item) in items.iter().take(24).enumerate() {
        let short = &item.id[..item.id.len().min(8)];
        digest.push_str(&format!("{}. [{}]", idx + 1, short));
        if !item.description.is_empty() {
            digest.push_str(&format!(" {}", item.description));
        }
        if !item.tags.is_empty() {
            digest.push_str(&format!(" | tags: {}", item.tags.join(", ")));
        }
        if !item.colors.is_empty() {
            let cols: Vec<String> = item
                .colors
                .iter()
                .take(4)
                .map(|c| format!("{} ({})", c.name, c.hex))
                .collect();
            digest.push_str(&format!(" | colors: {}", cols.join(", ")));
        }
        if !item.notes.trim().is_empty() {
            digest.push_str(&format!(" | designer note: \"{}\"", item.notes.trim()));
        }
        if !item.annotations.is_empty() {
            let anns: Vec<String> = item
                .annotations
                .iter()
                .map(|a| {
                    let ts = a
                        .timestamp_ms
                        .map(|ms| format!(" @ {}", format_timestamp_ms(ms)))
                        .unwrap_or_default();
                    format!(
                        "{}{}: \"{}\"",
                        annotation_region_label(&a.points),
                        ts,
                        a.comment
                    )
                })
                .collect();
            digest.push_str(&format!(" | visual highlights: {}", anns.join("; ")));
        }
        digest.push('\n');
    }

    let prev_block = previous_taste
        .filter(|s| !s.trim().is_empty())
        .map(|s| format!("\nPrevious taste summary (evolve this naturally as new saves shift the direction):\n\"{s}\"\n"))
        .unwrap_or_default();

    let prompt = format!(
        r#"You are a world-class design director articulating the visual taste of a curated moodboard collection named "{collection_name}" ({count} saves).
{prev_block}
Here are the saved references in this collection (pay special attention to any designer notes and visual highlights):
{digest}
Write a sharp, cohesive **2 to 3 sentence Taste Brief** capturing the shared aesthetic, typography instincts, color mood, layout rhythm, and craft sensibilities across this collection.
Rules:
- Be specific and visual — no filler phrases like "This collection features..." or "Overall...".
- Return ONLY the plain 2-3 sentence Taste Brief paragraph, with no markdown headings or bullet points."#,
        count = items.len()
    );

    let raw = run_text_prompt(litert_bin, model_path, backend, &prompt, "0.45").await?;
    let cleaned = raw
        .trim()
        .trim_matches('"')
        .replace('\n', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    if cleaned.is_empty() {
        return Err("Gemma 4 returned an empty taste brief.".to_string());
    }

    Ok((cleaned, palette))
}

pub async fn chat_with_context_local(
    scope_label: &str,
    taste_brief: Option<&str>,
    items: &[Item],
    history: &[ChatMessage],
    user_message: &str,
    litert_bin: &str,
    model_path: &str,
    backend: &str,
) -> Result<(String, Vec<String>), String> {
    if !Path::new(model_path).exists() {
        return Err(format!("Local Gemma 4 model not found at: {model_path}"));
    }

    let mut items_block = String::new();
    let mut short_to_full: HashMap<String, String> = HashMap::new();

    for item in items.iter().take(28) {
        let short = item.id[..item.id.len().min(8)].to_lowercase();
        short_to_full.insert(short.clone(), item.id.clone());

        items_block.push_str(&format!("- [ref:{short}]"));
        if !item.description.is_empty() {
            items_block.push_str(&format!(" {}", item.description));
        } else {
            items_block.push_str(&format!(" {} ({}x{})", item.title, item.width, item.height));
        }
        if !item.tags.is_empty() {
            items_block.push_str(&format!(" | tags: {}", item.tags.join(", ")));
        }
        if !item.colors.is_empty() {
            let cols: Vec<String> = item
                .colors
                .iter()
                .take(4)
                .map(|c| format!("{} {}", c.name, c.hex))
                .collect();
            items_block.push_str(&format!(" | colors: {}", cols.join(", ")));
        }
        if !item.notes.trim().is_empty() {
            items_block.push_str(&format!(" | user note: \"{}\"", item.notes.trim()));
        }
        if !item.annotations.is_empty() {
            let anns: Vec<String> = item
                .annotations
                .iter()
                .map(|a| format!("({}) \"{}\"", annotation_region_label(&a.points), a.comment))
                .collect();
            items_block.push_str(&format!(" | highlights: {}", anns.join("; ")));
        }
        items_block.push('\n');
    }

    if items_block.is_empty() {
        items_block.push_str("(No screenshots saved in this scope yet.)\n");
    }

    let taste_block = taste_brief
        .filter(|s| !s.trim().is_empty())
        .map(|s| format!("Collection Taste Brief:\n{s}\n\n"))
        .unwrap_or_default();

    let mut history_block = String::new();
    let recent_start = history.len().saturating_sub(6);
    for msg in &history[recent_start..] {
        let who = if msg.role == "user" { "Designer" } else { "Nifty" };
        history_block.push_str(&format!("{who}: {}\n", msg.content.trim()));
    }

    let prompt = format!(
        r#"You are Nifty's local design taste assistant (powered by Gemma 4).
You are helping a product designer reflect on, compare, and draw direction from their saved screenshots.

Active Context: {scope_label} ({count} saves)
{taste_block}Saved References in Context:
{items_block}
Instructions:
- Be concise, insightful, and grounded strictly in the references above.
- Whenever you mention or recommend specific screenshots from the list, cite their exact ID tag like [ref:a8f3c2d1] (using only IDs that appear in Saved References above) so the UI renders clickable visual cards.
- Never invent fake IDs. If the user asks something general about design direction, weave in 1–3 relevant [ref:...] citations when helpful.

Recent Conversation:
{history_block}Designer: {user_message}
Nifty:"#,
        count = items.len()
    );

    let reply = run_text_prompt(litert_bin, model_path, backend, &prompt, "0.5").await?;
    let cleaned = reply.trim().to_string();
    let matched_ids = extract_referenced_item_ids(&cleaned, &short_to_full);

    Ok((cleaned, matched_ids))
}

async fn run_text_prompt(
    litert_bin: &str,
    model_path: &str,
    backend: &str,
    prompt: &str,
    temperature: &str,
) -> Result<String, String> {
    let backend_clean = match backend.trim() {
        "cpu" => "cpu",
        _ => "gpu",
    };

    let output = Command::new(litert_bin)
        .env("PATH", EXEC_PATH)
        .arg("run")
        .arg(model_path)
        .arg("--backend")
        .arg(backend_clean)
        .arg("--cache")
        .arg("disk")
        .arg("--temperature")
        .arg(temperature)
        .arg("--prompt")
        .arg(prompt)
        .output()
        .await
        .map_err(|e| format!("Failed launching litert-lm ({litert_bin}): {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = if !stderr.trim().is_empty() {
            stderr.trim().to_string()
        } else {
            stdout.trim().to_string()
        };
        return Err(format!("Gemma 4 error: {detail}"));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

fn extract_referenced_item_ids(
    text: &str,
    short_to_full: &HashMap<String, String>,
) -> Vec<String> {
    let lower = text.to_lowercase();
    let mut seen = HashSet::new();
    let mut ordered = Vec::new();

    // Find every known 8-char ID mentioned anywhere in the reply in order of first appearance
    let mut hits: Vec<(usize, String)> = Vec::new();
    for (short, full) in short_to_full {
        if short.len() >= 6 {
            if let Some(pos) = lower.find(short.as_str()) {
                hits.push((pos, full.clone()));
            }
        }
    }
    hits.sort_by_key(|(pos, _)| *pos);

    for (_, full) in hits {
        if seen.insert(full.clone()) {
            ordered.push(full);
        }
    }
    ordered
}

pub async fn test_local_gemma(
    litert_bin: &str,
    model_path: &str,
    backend: &str,
) -> Result<String, String> {
    if !Path::new(model_path).exists() {
        return Err(format!("Model file not found at {model_path}"));
    }

    let backend_clean = match backend.trim() {
        "cpu" => "cpu",
        _ => "gpu",
    };

    let output = Command::new(litert_bin)
        .env("PATH", EXEC_PATH)
        .arg("run")
        .arg(model_path)
        .arg("--backend")
        .arg(backend_clean)
        .arg("--cache")
        .arg("disk")
        .arg("--prompt")
        .arg("Reply with exactly: READY")
        .output()
        .await
        .map_err(|e| format!("Could not run litert-lm ({litert_bin}): {e}"))?;

    if output.status.success() {
        let model_name = Path::new(model_path)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "Gemma 4".to_string());
        Ok(format!("Local {model_name} ready on {backend_clean} backend"))
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("litert-lm failed: {}", stderr.trim()))
    }
}

fn extract_json_object(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let unfenced = if let Some(idx) = trimmed.find("```json") {
        let after = &trimmed[idx + 7..];
        after.split("```").next().unwrap_or(after).trim()
    } else if let Some(idx) = trimmed.find("```") {
        let after = &trimmed[idx + 3..];
        after.split("```").next().unwrap_or(after).trim()
    } else {
        trimmed
    };

    let start = unfenced.find('{')?;
    let end = unfenced.rfind('}')?;
    if end <= start {
        return None;
    }
    Some(unfenced[start..=end].to_string())
}

fn truncate(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}
