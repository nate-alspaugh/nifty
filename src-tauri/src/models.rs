use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorSwatch {
    pub hex: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationPoint {
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    pub id: String,
    pub item_id: String,
    pub kind: String, // "box" | "freehand"
    pub points: Vec<AnnotationPoint>,
    pub comment: String,
    pub color: String,
    pub timestamp_ms: Option<i64>, // Exact video millisecond when pinned on a screen recording
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub title: String,
    pub media_type: String, // "image" | "video"
    pub duration_ms: Option<i64>,
    pub file_path: String,
    pub thumb_path: String,
    pub source_url: Option<String>,
    pub width: u32,
    pub height: u32,
    pub description: String,
    pub notes: String,
    pub recreate_prompt: String,
    pub colors: Vec<ColorSwatch>,
    pub tags: Vec<String>,
    pub collection_ids: Vec<String>,
    pub annotations: Vec<Annotation>,
    pub ai_status: String,
    pub ai_error: Option<String>,
    pub is_trashed: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TasteEntry {
    pub id: String,
    pub collection_id: String,
    pub summary: String,
    pub palette: Vec<ColorSwatch>,
    pub item_count: i64,
    pub source: String, // "ai" | "manual"
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub item_count: i64,
    pub preview_thumbs: Vec<String>,
    pub latest_taste: Option<TasteEntry>,
    pub taste_version_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: String,
    pub scope_key: String,
    pub role: String, // "user" | "assistant"
    pub content: String,
    pub referenced_item_ids: Vec<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatReply {
    pub user_message: ChatMessage,
    pub assistant_message: ChatMessage,
    pub referenced_items: Vec<Item>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub model_path: String,
    pub litert_bin: String,
    pub backend: String,
    pub model_ready: bool,
    pub mcp_binary_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextPack {
    pub id: String,
    pub note: String,
    pub item_ids: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAnalysisResult {
    pub description: String,
    pub tags: Vec<String>,
    pub colors: Vec<ColorSwatch>,
    pub recreate_prompt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbedStatus {
    pub ready: bool,
    pub running: bool,
    pub indexing: bool,
    pub model: String,
    pub device: String,
    pub dtype: String,
    pub dim: usize,
    pub indexed_count: usize,
    pub total_count: usize,
    pub python_bin: String,
    pub last_error: Option<String>,
}
