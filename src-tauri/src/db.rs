use crate::models::{
    Annotation, AnnotationPoint, ChatMessage, Collection, ColorSwatch, ContextPack, Item, Settings,
    TasteEntry,
};
use chrono::Utc;
use rusqlite::{params, Connection};
use std::path::Path;
use uuid::Uuid;

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating app data directory: {e}"))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("Failed opening SQLite database: {e}"))?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;",
        )
        .map_err(|e| format!("Failed configuring SQLite pragmas: {e}"))?;

        let db = Self { conn };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                r#"
                CREATE TABLE IF NOT EXISTS items (
                    id              TEXT PRIMARY KEY,
                    title           TEXT NOT NULL DEFAULT '',
                    media_type      TEXT NOT NULL DEFAULT 'image',
                    duration_ms     INTEGER,
                    file_path       TEXT NOT NULL,
                    thumb_path      TEXT NOT NULL,
                    source_url      TEXT,
                    width           INTEGER NOT NULL,
                    height          INTEGER NOT NULL,
                    description     TEXT NOT NULL DEFAULT '',
                    notes           TEXT NOT NULL DEFAULT '',
                    recreate_prompt TEXT NOT NULL DEFAULT '',
                    colors_json     TEXT NOT NULL DEFAULT '[]',
                    ai_status       TEXT NOT NULL DEFAULT 'pending',
                    ai_error        TEXT,
                    is_trashed      INTEGER NOT NULL DEFAULT 0,
                    created_at      INTEGER NOT NULL,
                    updated_at      INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS collections (
                    id          TEXT PRIMARY KEY,
                    name        TEXT NOT NULL,
                    created_at  INTEGER NOT NULL,
                    updated_at  INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS collection_items (
                    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
                    item_id       TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
                    added_at      INTEGER NOT NULL,
                    canvas_x      REAL,
                    canvas_y      REAL,
                    canvas_scale  REAL DEFAULT 1.0,
                    canvas_z      INTEGER DEFAULT 0,
                    PRIMARY KEY (collection_id, item_id)
                );

                CREATE TABLE IF NOT EXISTS tags (
                    id   INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE
                );

                CREATE TABLE IF NOT EXISTS item_tags (
                    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
                    tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                    PRIMARY KEY (item_id, tag_id)
                );

                CREATE TABLE IF NOT EXISTS item_annotations (
                    id            TEXT PRIMARY KEY,
                    item_id       TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
                    kind          TEXT NOT NULL,
                    points_json   TEXT NOT NULL,
                    comment       TEXT NOT NULL DEFAULT '',
                    color         TEXT NOT NULL DEFAULT '#FF5A36',
                    timestamp_ms  INTEGER,
                    created_at    INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS collection_taste_history (
                    id            TEXT PRIMARY KEY,
                    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
                    summary       TEXT NOT NULL,
                    palette_json  TEXT NOT NULL DEFAULT '[]',
                    item_count    INTEGER NOT NULL DEFAULT 0,
                    source        TEXT NOT NULL DEFAULT 'ai',
                    created_at    INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS chat_messages (
                    id                   TEXT PRIMARY KEY,
                    scope_key            TEXT NOT NULL,
                    role                 TEXT NOT NULL,
                    content              TEXT NOT NULL,
                    referenced_ids_json  TEXT NOT NULL DEFAULT '[]',
                    created_at           INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS settings (
                    key   TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS context_packs (
                    id            TEXT PRIMARY KEY,
                    note          TEXT NOT NULL DEFAULT '',
                    item_ids_json TEXT NOT NULL DEFAULT '[]',
                    created_at    INTEGER NOT NULL,
                    updated_at    INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS item_embeddings (
                    item_id    TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
                    model      TEXT NOT NULL,
                    dim        INTEGER NOT NULL,
                    vector     BLOB NOT NULL,
                    updated_at INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_items_created_at ON items(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_items_trashed ON items(is_trashed);
                CREATE INDEX IF NOT EXISTS idx_collection_items_item ON collection_items(item_id);
                CREATE INDEX IF NOT EXISTS idx_annotations_item ON item_annotations(item_id, created_at ASC);
                CREATE INDEX IF NOT EXISTS idx_taste_collection ON collection_taste_history(collection_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_chat_scope ON chat_messages(scope_key, created_at ASC);
                CREATE INDEX IF NOT EXISTS idx_context_packs_updated ON context_packs(updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_item_embeddings_model ON item_embeddings(model);
                "#,
            )
            .map_err(|e| format!("Failed initializing schema: {e}"))?;

        // Safe additive migrations for existing Nifty DBs
        if !self.has_column("items", "notes") {
            self.conn
                .execute(
                    "ALTER TABLE items ADD COLUMN notes TEXT NOT NULL DEFAULT ''",
                    [],
                )
                .map_err(|e| format!("Failed migrating items.notes column: {e}"))?;
        }
        if !self.has_column("items", "media_type") {
            self.conn
                .execute(
                    "ALTER TABLE items ADD COLUMN media_type TEXT NOT NULL DEFAULT 'image'",
                    [],
                )
                .map_err(|e| format!("Failed migrating items.media_type column: {e}"))?;
        }
        if !self.has_column("items", "duration_ms") {
            self.conn
                .execute("ALTER TABLE items ADD COLUMN duration_ms INTEGER", [])
                .map_err(|e| format!("Failed migrating items.duration_ms column: {e}"))?;
        }
        if !self.has_column("items", "source_url") {
            self.conn
                .execute("ALTER TABLE items ADD COLUMN source_url TEXT", [])
                .map_err(|e| format!("Failed migrating items.source_url column: {e}"))?;
        }
        if !self.has_column("item_annotations", "timestamp_ms") {
            self.conn
                .execute(
                    "ALTER TABLE item_annotations ADD COLUMN timestamp_ms INTEGER",
                    [],
                )
                .map_err(|e| format!("Failed migrating item_annotations.timestamp_ms column: {e}"))?;
        }

        Ok(())
    }

    fn has_column(&self, table: &str, col_name: &str) -> bool {
        let mut stmt = match self.conn.prepare(&format!("PRAGMA table_info({table})")) {
            Ok(s) => s,
            Err(_) => return false,
        };
        let rows = match stmt.query_map([], |r| r.get::<_, String>(1)) {
            Ok(r) => r,
            Err(_) => return false,
        };
        for name in rows.flatten() {
            if name == col_name {
                return true;
            }
        }
        false
    }

    pub fn insert_item(
        &self,
        id: &str,
        title: &str,
        media_type: &str,
        duration_ms: Option<i64>,
        file_path: &str,
        thumb_path: &str,
        source_url: Option<&str>,
        width: u32,
        height: u32,
        colors: &[ColorSwatch],
        ai_status: &str,
        initial_collection_id: Option<&str>,
    ) -> Result<Item, String> {
        let now = Utc::now().timestamp_millis();
        let colors_json =
            serde_json::to_string(colors).map_err(|e| format!("Failed serializing colors: {e}"))?;

        self.conn
            .execute(
                r#"
                INSERT INTO items (
                    id, title, media_type, duration_ms, file_path, thumb_path, source_url, width, height,
                    description, notes, recreate_prompt, colors_json, ai_status,
                    ai_error, is_trashed, created_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, '', '', '', ?10, ?11, NULL, 0, ?12, ?12)
                "#,
                params![
                    id,
                    title,
                    media_type,
                    duration_ms,
                    file_path,
                    thumb_path,
                    source_url,
                    width,
                    height,
                    colors_json,
                    ai_status,
                    now
                ],
            )
            .map_err(|e| format!("Failed inserting item: {e}"))?;

        if let Some(cid) = initial_collection_id {
            let _ = self.add_item_to_collection(id, cid);
        }

        self.get_item(id)?
            .ok_or_else(|| "Inserted item could not be loaded".to_string())
    }

    pub fn get_item(&self, id: &str) -> Result<Option<Item>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT id, title, media_type, duration_ms, file_path, thumb_path, source_url, width, height,
                       description, notes, recreate_prompt, colors_json, ai_status,
                       ai_error, is_trashed, created_at, updated_at
                FROM items
                WHERE id = ?1
                "#,
            )
            .map_err(|e| format!("Failed preparing get_item: {e}"))?;

        let mut rows = stmt
            .query(params![id])
            .map_err(|e| format!("Failed querying item: {e}"))?;

        if let Some(row) = rows.next().map_err(|e| format!("Row error: {e}"))? {
            let item = self.hydrate_item_row(row)?;
            Ok(Some(item))
        } else {
            Ok(None)
        }
    }

    pub fn list_items(
        &self,
        scope: &str,
        collection_id: Option<&str>,
        search: Option<&str>,
        sort: &str,
    ) -> Result<Vec<Item>, String> {
        let order = if sort == "oldest" { "ASC" } else { "DESC" };

        let mut sql = String::from(
            r#"
            SELECT DISTINCT i.id, i.title, i.media_type, i.duration_ms, i.file_path, i.thumb_path, i.source_url, i.width, i.height,
                   i.description, i.notes, i.recreate_prompt, i.colors_json, i.ai_status,
                   i.ai_error, i.is_trashed, i.created_at, i.updated_at
            FROM items i
            "#,
        );

        let mut where_clauses: Vec<String> = Vec::new();
        let mut bind_values: Vec<String> = Vec::new();

        if let Some(cid) = collection_id {
            sql.push_str(" INNER JOIN collection_items ci ON ci.item_id = i.id ");
            where_clauses.push("i.is_trashed = 0".into());
            bind_values.push(cid.to_string());
            where_clauses.push(format!("ci.collection_id = ?{}", bind_values.len()));
        } else {
            match scope {
                "trash" => where_clauses.push("i.is_trashed = 1".into()),
                "unsorted" => {
                    where_clauses.push("i.is_trashed = 0".into());
                    where_clauses.push(
                        "NOT EXISTS (SELECT 1 FROM collection_items ci WHERE ci.item_id = i.id)"
                            .into(),
                    );
                }
                _ => where_clauses.push("i.is_trashed = 0".into()),
            }
        }

        if let Some(q) = search.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let like = format!("%{}%", q.to_lowercase());
            bind_values.push(like);
            let idx = bind_values.len();
            where_clauses.push(format!(
                "(LOWER(i.title) LIKE ?{idx} OR LOWER(i.description) LIKE ?{idx} OR LOWER(i.notes) LIKE ?{idx} OR LOWER(i.recreate_prompt) LIKE ?{idx} OR LOWER(i.colors_json) LIKE ?{idx} OR EXISTS (
                    SELECT 1 FROM item_tags it
                    INNER JOIN tags t ON t.id = it.tag_id
                    WHERE it.item_id = i.id AND LOWER(t.name) LIKE ?{idx}
                ) OR EXISTS (
                    SELECT 1 FROM item_annotations a
                    WHERE a.item_id = i.id AND LOWER(a.comment) LIKE ?{idx}
                ))"
            ));
        }

        if !where_clauses.is_empty() {
            sql.push_str(" WHERE ");
            sql.push_str(&where_clauses.join(" AND "));
        }
        sql.push_str(&format!(" ORDER BY i.created_at {order}"));

        let mut stmt = self
            .conn
            .prepare(&sql)
            .map_err(|e| format!("Failed preparing list_items: {e}"))?;

        let params_refs: Vec<&dyn rusqlite::ToSql> = bind_values
            .iter()
            .map(|v| v as &dyn rusqlite::ToSql)
            .collect();

        let mut rows = stmt
            .query(params_refs.as_slice())
            .map_err(|e| format!("Failed querying items: {e}"))?;

        let mut items = Vec::new();
        while let Some(row) = rows.next().map_err(|e| format!("Row read error: {e}"))? {
            items.push(self.hydrate_item_row(row)?);
        }
        Ok(items)
    }

    fn hydrate_item_row(&self, row: &rusqlite::Row<'_>) -> Result<Item, String> {
        let id: String = row.get(0).map_err(|e| e.to_string())?;
        let colors_json: String = row.get(12).map_err(|e| e.to_string())?;
        let colors: Vec<ColorSwatch> = serde_json::from_str(&colors_json).unwrap_or_default();
        let tags = self.get_tags_for_item(&id)?;
        let collection_ids = self.get_collection_ids_for_item(&id)?;
        let annotations = self.get_annotations_for_item(&id)?;

        Ok(Item {
            id,
            title: row.get(1).map_err(|e| e.to_string())?,
            media_type: row.get(2).map_err(|e| e.to_string())?,
            duration_ms: row.get(3).map_err(|e| e.to_string())?,
            file_path: row.get(4).map_err(|e| e.to_string())?,
            thumb_path: row.get(5).map_err(|e| e.to_string())?,
            source_url: row.get(6).map_err(|e| e.to_string())?,
            width: row.get::<_, u32>(7).map_err(|e| e.to_string())?,
            height: row.get::<_, u32>(8).map_err(|e| e.to_string())?,
            description: row.get(9).map_err(|e| e.to_string())?,
            notes: row.get(10).map_err(|e| e.to_string())?,
            recreate_prompt: row.get(11).map_err(|e| e.to_string())?,
            colors,
            tags,
            collection_ids,
            annotations,
            ai_status: row.get(13).map_err(|e| e.to_string())?,
            ai_error: row.get(14).map_err(|e| e.to_string())?,
            is_trashed: row.get::<_, i64>(15).map_err(|e| e.to_string())? != 0,
            created_at: row.get(16).map_err(|e| e.to_string())?,
            updated_at: row.get(17).map_err(|e| e.to_string())?,
        })
    }

    fn get_tags_for_item(&self, item_id: &str) -> Result<Vec<String>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT t.name
                FROM tags t
                INNER JOIN item_tags it ON it.tag_id = t.id
                WHERE it.item_id = ?1
                ORDER BY t.name ASC
                "#,
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![item_id], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;

        let mut tags = Vec::new();
        for t in rows {
            tags.push(t.map_err(|e| e.to_string())?);
        }
        Ok(tags)
    }

    fn get_collection_ids_for_item(&self, item_id: &str) -> Result<Vec<String>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT collection_id FROM collection_items WHERE item_id = ?1 ORDER BY added_at ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![item_id], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;

        let mut ids = Vec::new();
        for cid in rows {
            ids.push(cid.map_err(|e| e.to_string())?);
        }
        Ok(ids)
    }

    fn get_annotations_for_item(&self, item_id: &str) -> Result<Vec<Annotation>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT id, item_id, kind, points_json, comment, color, timestamp_ms, created_at
                FROM item_annotations
                WHERE item_id = ?1
                ORDER BY COALESCE(timestamp_ms, 0) ASC, created_at ASC
                "#,
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![item_id], |r| {
                let points_json: String = r.get(3)?;
                let points: Vec<AnnotationPoint> =
                    serde_json::from_str(&points_json).unwrap_or_default();
                Ok(Annotation {
                    id: r.get(0)?,
                    item_id: r.get(1)?,
                    kind: r.get(2)?,
                    points,
                    comment: r.get(4)?,
                    color: r.get(5)?,
                    timestamp_ms: r.get(6)?,
                    created_at: r.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn set_item_ai_status(
        &self,
        item_id: &str,
        status: &str,
        error: Option<&str>,
    ) -> Result<(), String> {
        let now = Utc::now().timestamp_millis();
        self.conn
            .execute(
                "UPDATE items SET ai_status = ?1, ai_error = ?2, updated_at = ?3 WHERE id = ?4",
                params![status, error, now, item_id],
            )
            .map_err(|e| format!("Failed updating AI status: {e}"))?;
        Ok(())
    }

    /// Updates AI-generated text fields & tags without ever overwriting programmatic pixel colors.
    pub fn apply_ai_analysis(
        &self,
        item_id: &str,
        description: &str,
        recreate_prompt: &str,
        _colors: &[ColorSwatch],
        tags: &[String],
    ) -> Result<Item, String> {
        let now = Utc::now().timestamp_millis();

        self.conn
            .execute(
                r#"
                UPDATE items
                SET description = ?1, recreate_prompt = ?2,
                    ai_status = 'done', ai_error = NULL, updated_at = ?3
                WHERE id = ?4
                "#,
                params![description, recreate_prompt, now, item_id],
            )
            .map_err(|e| format!("Failed saving AI analysis: {e}"))?;

        for tag in tags {
            let _ = self.add_tag_to_item(item_id, tag);
        }

        self.get_item(item_id)?
            .ok_or_else(|| "Item not found after AI update".to_string())
    }

    pub fn update_item_colors(&self, item_id: &str, colors: &[ColorSwatch]) -> Result<(), String> {
        let colors_json = serde_json::to_string(colors)
            .map_err(|e| format!("Failed serializing colors: {e}"))?;
        self.conn
            .execute(
                "UPDATE items SET colors_json = ?1 WHERE id = ?2",
                params![colors_json, item_id],
            )
            .map_err(|e| format!("Failed updating item colors: {e}"))?;
        Ok(())
    }

    pub fn add_tag_to_item(&self, item_id: &str, raw_tag: &str) -> Result<Item, String> {
        let normalized = raw_tag
            .trim()
            .trim_start_matches('#')
            .to_lowercase()
            .replace(' ', "-");
        if normalized.is_empty() {
            return self
                .get_item(item_id)?
                .ok_or_else(|| "Item not found".to_string());
        }

        self.conn
            .execute(
                "INSERT OR IGNORE INTO tags (name) VALUES (?1)",
                params![normalized],
            )
            .map_err(|e| format!("Failed inserting tag: {e}"))?;

        let tag_id: i64 = self
            .conn
            .query_row(
                "SELECT id FROM tags WHERE name = ?1",
                params![normalized],
                |r| r.get(0),
            )
            .map_err(|e| format!("Failed reading tag id: {e}"))?;

        self.conn
            .execute(
                "INSERT OR IGNORE INTO item_tags (item_id, tag_id) VALUES (?1, ?2)",
                params![item_id, tag_id],
            )
            .map_err(|e| format!("Failed linking tag: {e}"))?;

        self.get_item(item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    pub fn remove_tag_from_item(&self, item_id: &str, raw_tag: &str) -> Result<Item, String> {
        let normalized = raw_tag.trim().trim_start_matches('#').to_lowercase();
        self.conn
            .execute(
                r#"
                DELETE FROM item_tags
                WHERE item_id = ?1 AND tag_id IN (SELECT id FROM tags WHERE name = ?2)
                "#,
                params![item_id, normalized],
            )
            .map_err(|e| format!("Failed removing tag: {e}"))?;

        self.get_item(item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    pub fn update_item_description(&self, item_id: &str, description: &str) -> Result<Item, String> {
        let now = Utc::now().timestamp_millis();
        self.conn
            .execute(
                "UPDATE items SET description = ?1, updated_at = ?2 WHERE id = ?3",
                params![description, now, item_id],
            )
            .map_err(|e| format!("Failed updating description: {e}"))?;
        self.get_item(item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    pub fn update_item_notes(&self, item_id: &str, notes: &str) -> Result<Item, String> {
        let now = Utc::now().timestamp_millis();
        self.conn
            .execute(
                "UPDATE items SET notes = ?1, updated_at = ?2 WHERE id = ?3",
                params![notes, now, item_id],
            )
            .map_err(|e| format!("Failed updating notes: {e}"))?;
        self.get_item(item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    // --- Visual Annotations ---

    pub fn add_annotation(
        &self,
        item_id: &str,
        kind: &str,
        points: &[AnnotationPoint],
        comment: &str,
        color: &str,
        timestamp_ms: Option<i64>,
    ) -> Result<Item, String> {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().timestamp_millis();
        let points_json = serde_json::to_string(points)
            .map_err(|e| format!("Failed serializing annotation points: {e}"))?;
        let clean_kind = if kind == "freehand" { "freehand" } else { "box" };
        let clean_color = if color.trim().is_empty() {
            "#FF5A36"
        } else {
            color.trim()
        };

        self.conn
            .execute(
                r#"
                INSERT INTO item_annotations (id, item_id, kind, points_json, comment, color, timestamp_ms, created_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                "#,
                params![id, item_id, clean_kind, points_json, comment.trim(), clean_color, timestamp_ms, now],
            )
            .map_err(|e| format!("Failed adding annotation: {e}"))?;

        self.get_item(item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    pub fn update_annotation_comment(
        &self,
        annotation_id: &str,
        comment: &str,
    ) -> Result<Item, String> {
        let item_id: String = self
            .conn
            .query_row(
                "SELECT item_id FROM item_annotations WHERE id = ?1",
                params![annotation_id],
                |r| r.get(0),
            )
            .map_err(|_| "Annotation not found".to_string())?;

        self.conn
            .execute(
                "UPDATE item_annotations SET comment = ?1 WHERE id = ?2",
                params![comment.trim(), annotation_id],
            )
            .map_err(|e| format!("Failed updating annotation: {e}"))?;

        self.get_item(&item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    pub fn delete_annotation(&self, annotation_id: &str) -> Result<Item, String> {
        let item_id: String = self
            .conn
            .query_row(
                "SELECT item_id FROM item_annotations WHERE id = ?1",
                params![annotation_id],
                |r| r.get(0),
            )
            .map_err(|_| "Annotation not found".to_string())?;

        self.conn
            .execute(
                "DELETE FROM item_annotations WHERE id = ?1",
                params![annotation_id],
            )
            .map_err(|e| format!("Failed deleting annotation: {e}"))?;

        self.get_item(&item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    pub fn set_item_trashed(&self, item_id: &str, trashed: bool) -> Result<(), String> {
        let now = Utc::now().timestamp_millis();
        self.conn
            .execute(
                "UPDATE items SET is_trashed = ?1, updated_at = ?2 WHERE id = ?3",
                params![if trashed { 1 } else { 0 }, now, item_id],
            )
            .map_err(|e| format!("Failed updating trash state: {e}"))?;
        Ok(())
    }

    pub fn delete_item_permanently(&self, item_id: &str) -> Result<Option<(String, String)>, String> {
        let paths = self
            .conn
            .query_row(
                "SELECT file_path, thumb_path FROM items WHERE id = ?1",
                params![item_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .ok();

        self.conn
            .execute("DELETE FROM items WHERE id = ?1", params![item_id])
            .map_err(|e| format!("Failed deleting item: {e}"))?;
        Ok(paths)
    }

    pub fn empty_trash(&self) -> Result<Vec<(String, String)>, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT file_path, thumb_path FROM items WHERE is_trashed = 1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        let mut paths = Vec::new();
        for p in rows {
            paths.push(p.map_err(|e| e.to_string())?);
        }
        self.conn
            .execute("DELETE FROM items WHERE is_trashed = 1", [])
            .map_err(|e| format!("Failed emptying trash: {e}"))?;
        Ok(paths)
    }

    // --- Collections & Taste Evolution ---

    pub fn list_collections(&self) -> Result<Vec<Collection>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT c.id, c.name, c.created_at, c.updated_at,
                       COUNT(i.id) AS item_count
                FROM collections c
                LEFT JOIN collection_items ci ON ci.collection_id = c.id
                LEFT JOIN items i ON i.id = ci.item_id AND i.is_trashed = 0
                GROUP BY c.id
                ORDER BY c.updated_at DESC
                "#,
            )
            .map_err(|e| format!("Failed preparing list_collections: {e}"))?;

        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                ))
            })
            .map_err(|e| format!("Failed querying collections: {e}"))?;

        let mut collections = Vec::new();
        for row in rows {
            let (id, name, created_at, updated_at, item_count) = row.map_err(|e| e.to_string())?;
            let preview_thumbs = self.get_collection_preview_thumbs(&id)?;
            let history = self.list_taste_history(&id)?;
            let taste_version_count = history.len() as i64;
            let latest_taste = history.into_iter().next();

            collections.push(Collection {
                id,
                name,
                item_count,
                preview_thumbs,
                latest_taste,
                taste_version_count,
                created_at,
                updated_at,
            });
        }
        Ok(collections)
    }

    fn get_collection_preview_thumbs(&self, collection_id: &str) -> Result<Vec<String>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT i.thumb_path
                FROM items i
                INNER JOIN collection_items ci ON ci.item_id = i.id
                WHERE ci.collection_id = ?1 AND i.is_trashed = 0
                ORDER BY ci.added_at DESC
                LIMIT 3
                "#,
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![collection_id], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;

        let mut thumbs = Vec::new();
        for t in rows {
            thumbs.push(t.map_err(|e| e.to_string())?);
        }
        Ok(thumbs)
    }

    pub fn create_collection(&self, name: &str) -> Result<Collection, String> {
        let clean = name.trim();
        let final_name = if clean.is_empty() { "Untitled" } else { clean };
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().timestamp_millis();

        self.conn
            .execute(
                "INSERT INTO collections (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
                params![id, final_name, now],
            )
            .map_err(|e| format!("Failed creating collection: {e}"))?;

        Ok(Collection {
            id,
            name: final_name.to_string(),
            item_count: 0,
            preview_thumbs: Vec::new(),
            latest_taste: None,
            taste_version_count: 0,
            created_at: now,
            updated_at: now,
        })
    }

    pub fn rename_collection(&self, id: &str, name: &str) -> Result<(), String> {
        let clean = name.trim();
        if clean.is_empty() {
            return Err("Collection name cannot be empty".into());
        }
        let now = Utc::now().timestamp_millis();
        self.conn
            .execute(
                "UPDATE collections SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![clean, now, id],
            )
            .map_err(|e| format!("Failed renaming collection: {e}"))?;
        Ok(())
    }

    pub fn delete_collection(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM collections WHERE id = ?1", params![id])
            .map_err(|e| format!("Failed deleting collection: {e}"))?;
        Ok(())
    }

    pub fn add_item_to_collection(&self, item_id: &str, collection_id: &str) -> Result<(), String> {
        let now = Utc::now().timestamp_millis();
        self.conn
            .execute(
                "INSERT OR IGNORE INTO collection_items (collection_id, item_id, added_at) VALUES (?1, ?2, ?3)",
                params![collection_id, item_id, now],
            )
            .map_err(|e| format!("Failed adding item to collection: {e}"))?;
        let _ = self.conn.execute(
            "UPDATE collections SET updated_at = ?1 WHERE id = ?2",
            params![now, collection_id],
        );
        Ok(())
    }

    pub fn remove_item_from_collection(
        &self,
        item_id: &str,
        collection_id: &str,
    ) -> Result<(), String> {
        let now = Utc::now().timestamp_millis();
        self.conn
            .execute(
                "DELETE FROM collection_items WHERE collection_id = ?1 AND item_id = ?2",
                params![collection_id, item_id],
            )
            .map_err(|e| format!("Failed removing item from collection: {e}"))?;
        let _ = self.conn.execute(
            "UPDATE collections SET updated_at = ?1 WHERE id = ?2",
            params![now, collection_id],
        );
        Ok(())
    }

    pub fn toggle_item_collection(&self, item_id: &str, collection_id: &str) -> Result<Item, String> {
        let exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(1) FROM collection_items WHERE collection_id = ?1 AND item_id = ?2",
                params![collection_id, item_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        if exists > 0 {
            self.conn
                .execute(
                    "DELETE FROM collection_items WHERE collection_id = ?1 AND item_id = ?2",
                    params![collection_id, item_id],
                )
                .map_err(|e| format!("Failed removing item from collection: {e}"))?;
        } else {
            self.add_item_to_collection(item_id, collection_id)?;
        }

        self.get_item(item_id)?
            .ok_or_else(|| "Item not found".to_string())
    }

    pub fn list_taste_history(&self, collection_id: &str) -> Result<Vec<TasteEntry>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT id, collection_id, summary, palette_json, item_count, source, created_at
                FROM collection_taste_history
                WHERE collection_id = ?1
                ORDER BY created_at DESC
                "#,
            )
            .map_err(|e| format!("Failed preparing taste history: {e}"))?;

        let rows = stmt
            .query_map(params![collection_id], |r| {
                let palette_json: String = r.get(3)?;
                let palette: Vec<ColorSwatch> =
                    serde_json::from_str(&palette_json).unwrap_or_default();
                Ok(TasteEntry {
                    id: r.get(0)?,
                    collection_id: r.get(1)?,
                    summary: r.get(2)?,
                    palette,
                    item_count: r.get(4)?,
                    source: r.get(5)?,
                    created_at: r.get(6)?,
                })
            })
            .map_err(|e| format!("Failed querying taste history: {e}"))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn append_taste_entry(
        &self,
        collection_id: &str,
        summary: &str,
        palette: &[ColorSwatch],
        item_count: i64,
        source: &str,
    ) -> Result<TasteEntry, String> {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().timestamp_millis();
        let palette_json = serde_json::to_string(palette).unwrap_or_else(|_| "[]".to_string());
        let clean_source = if source == "manual" { "manual" } else { "ai" };

        self.conn
            .execute(
                r#"
                INSERT INTO collection_taste_history
                    (id, collection_id, summary, palette_json, item_count, source, created_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                "#,
                params![
                    id,
                    collection_id,
                    summary.trim(),
                    palette_json,
                    item_count,
                    clean_source,
                    now
                ],
            )
            .map_err(|e| format!("Failed saving taste entry: {e}"))?;

        Ok(TasteEntry {
            id,
            collection_id: collection_id.to_string(),
            summary: summary.trim().to_string(),
            palette: palette.to_vec(),
            item_count,
            source: clean_source.to_string(),
            created_at: now,
        })
    }

    pub fn restore_taste_entry(
        &self,
        collection_id: &str,
        entry_id: &str,
    ) -> Result<TasteEntry, String> {
        let (summary, palette_json): (String, String) = self
            .conn
            .query_row(
                "SELECT summary, palette_json FROM collection_taste_history WHERE id = ?1 AND collection_id = ?2",
                params![entry_id, collection_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| "Taste version not found".to_string())?;

        let palette: Vec<ColorSwatch> = serde_json::from_str(&palette_json).unwrap_or_default();
        let item_count = self.list_items("all", Some(collection_id), None, "recent")?.len() as i64;
        self.append_taste_entry(collection_id, &summary, &palette, item_count, "manual")
    }

    // --- Chat Persistence ---

    pub fn list_chat_messages(&self, scope_key: &str) -> Result<Vec<ChatMessage>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT id, scope_key, role, content, referenced_ids_json, created_at
                FROM chat_messages
                WHERE scope_key = ?1
                ORDER BY created_at ASC
                "#,
            )
            .map_err(|e| format!("Failed preparing chat query: {e}"))?;

        let rows = stmt
            .query_map(params![scope_key], |r| {
                let refs_json: String = r.get(4)?;
                let referenced_item_ids: Vec<String> =
                    serde_json::from_str(&refs_json).unwrap_or_default();
                Ok(ChatMessage {
                    id: r.get(0)?,
                    scope_key: r.get(1)?,
                    role: r.get(2)?,
                    content: r.get(3)?,
                    referenced_item_ids,
                    created_at: r.get(5)?,
                })
            })
            .map_err(|e| format!("Failed querying chat messages: {e}"))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn append_chat_message(
        &self,
        scope_key: &str,
        role: &str,
        content: &str,
        referenced_item_ids: &[String],
    ) -> Result<ChatMessage, String> {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().timestamp_millis();
        let refs_json = serde_json::to_string(referenced_item_ids).unwrap_or_else(|_| "[]".into());

        self.conn
            .execute(
                r#"
                INSERT INTO chat_messages (id, scope_key, role, content, referenced_ids_json, created_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                "#,
                params![id, scope_key, role, content, refs_json, now],
            )
            .map_err(|e| format!("Failed saving chat message: {e}"))?;

        Ok(ChatMessage {
            id,
            scope_key: scope_key.to_string(),
            role: role.to_string(),
            content: content.to_string(),
            referenced_item_ids: referenced_item_ids.to_vec(),
            created_at: now,
        })
    }

    pub fn clear_chat_messages(&self, scope_key: &str) -> Result<(), String> {
        self.conn
            .execute(
                "DELETE FROM chat_messages WHERE scope_key = ?1",
                params![scope_key],
            )
            .map_err(|e| format!("Failed clearing chat history: {e}"))?;
        Ok(())
    }

    pub fn find_collection_by_ref(&self, reference: &str) -> Result<Option<Collection>, String> {
        let mut needle = reference.trim();
        if let Some(rest) = needle.strip_prefix("nifty://collection/") {
            needle = rest.trim_matches('/');
        }
        if needle.is_empty() {
            return Ok(None);
        }

        let needle_lower = needle.to_lowercase();
        let needle_slug = slugify(&needle_lower);
        let collections = self.list_collections()?;

        if let Some(found) = collections
            .iter()
            .find(|c| c.id.eq_ignore_ascii_case(needle) || c.id.to_lowercase().starts_with(&needle_lower))
        {
            return Ok(Some(found.clone()));
        }
        if let Some(found) = collections
            .iter()
            .find(|c| c.name.to_lowercase() == needle_lower)
        {
            return Ok(Some(found.clone()));
        }
        if let Some(found) = collections
            .iter()
            .find(|c| slugify(&c.name) == needle_slug)
        {
            return Ok(Some(found.clone()));
        }

        Ok(collections
            .into_iter()
            .find(|c| c.name.to_lowercase().contains(&needle_lower)))
    }

    pub fn find_item_by_ref(&self, reference: &str) -> Result<Option<Item>, String> {
        let mut needle = reference.trim();
        if let Some(rest) = needle.strip_prefix("nifty://item/") {
            needle = rest.trim_matches('/');
        }
        if needle.is_empty() {
            return Ok(None);
        }

        if let Some(exact) = self.get_item(needle)? {
            return Ok(Some(exact));
        }

        let prefix = format!("{}%", needle);
        let id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM items WHERE id LIKE ?1 LIMIT 1",
                params![prefix],
                |r| r.get(0),
            )
            .ok();

        match id {
            Some(full_id) => self.get_item(&full_id),
            None => Ok(None),
        }
    }

    // --- Settings ---

    pub fn get_setting(&self, key: &str) -> Option<String> {
        self.conn
            .query_row(
                "SELECT value FROM settings WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .ok()
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map_err(|e| format!("Failed saving setting: {e}"))?;
        Ok(())
    }

    pub fn get_settings_dto(&self, mcp_binary_path: String) -> Settings {
        let model_path = self
            .get_setting("gemma_model_path")
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(crate::ai::default_model_path);
        let litert_bin = self
            .get_setting("litert_bin")
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(crate::ai::default_litert_bin);
        let backend = self
            .get_setting("gemma_backend")
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| "gpu".to_string());
        let model_ready = crate::ai::is_local_gemma_ready(&litert_bin, &model_path);

        Settings {
            model_path,
            litert_bin,
            backend,
            model_ready,
            mcp_binary_path,
        }
    }

    // --- Curated AI Context Packs (nifty://context/<id>) ---

    pub fn upsert_context_pack(
        &self,
        existing_id: Option<&str>,
        item_ids: &[String],
        note: &str,
    ) -> Result<ContextPack, String> {
        let now = Utc::now().timestamp_millis();
        // Deduplicate preserving order
        let mut clean_ids: Vec<String> = Vec::new();
        for id in item_ids {
            if !clean_ids.contains(id) {
                clean_ids.push(id.clone());
            }
        }
        let ids_json = serde_json::to_string(&clean_ids).unwrap_or_else(|_| "[]".into());

        if let Some(id) = existing_id.filter(|s| !s.trim().is_empty()) {
            let exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(1) FROM context_packs WHERE id = ?1",
                    params![id],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists > 0 {
                self.conn
                    .execute(
                        "UPDATE context_packs SET note = ?1, item_ids_json = ?2, updated_at = ?3 WHERE id = ?4",
                        params![note, ids_json, now, id],
                    )
                    .map_err(|e| format!("Failed updating context pack: {e}"))?;
                return self
                    .get_context_pack(id)?
                    .ok_or_else(|| "Context pack not found after update".into());
            }
        }

        let short_id = Uuid::new_v4().simple().to_string()[..6].to_string();
        self.conn
            .execute(
                "INSERT INTO context_packs (id, note, item_ids_json, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
                params![short_id, note, ids_json, now],
            )
            .map_err(|e| format!("Failed creating context pack: {e}"))?;

        Ok(ContextPack {
            id: short_id,
            note: note.to_string(),
            item_ids: clean_ids,
            created_at: now,
            updated_at: now,
        })
    }

    pub fn get_latest_context_pack(&self) -> Result<Option<ContextPack>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, note, item_ids_json, created_at, updated_at FROM context_packs ORDER BY updated_at DESC LIMIT 1",
            )
            .map_err(|e| format!("Failed querying latest context pack: {e}"))?;

        let mut rows = stmt
            .query_map([], |r| {
                let ids_json: String = r.get(2)?;
                let item_ids: Vec<String> = serde_json::from_str(&ids_json).unwrap_or_default();
                Ok(ContextPack {
                    id: r.get(0)?,
                    note: r.get(1)?,
                    item_ids,
                    created_at: r.get(3)?,
                    updated_at: r.get(4)?,
                })
            })
            .map_err(|e| format!("Failed reading context pack: {e}"))?;

        match rows.next() {
            Some(row) => Ok(Some(row.map_err(|e| e.to_string())?)),
            None => Ok(None),
        }
    }

    pub fn get_context_pack(&self, raw_ref: &str) -> Result<Option<ContextPack>, String> {
        let trimmed = raw_ref.trim();
        let cleaned = trimmed
            .strip_prefix("nifty://context/")
            .or_else(|| trimmed.strip_prefix("nifty://pack/"))
            .unwrap_or(trimmed)
            .trim();

        if cleaned.is_empty() || cleaned.eq_ignore_ascii_case("latest") || cleaned.eq_ignore_ascii_case("active") {
            return self.get_latest_context_pack();
        }

        let like_pattern = format!("{cleaned}%");
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, note, item_ids_json, created_at, updated_at FROM context_packs WHERE id = ?1 OR id LIKE ?2 ORDER BY updated_at DESC LIMIT 1",
            )
            .map_err(|e| format!("Failed querying context pack: {e}"))?;

        let mut rows = stmt
            .query_map(params![cleaned, like_pattern], |r| {
                let ids_json: String = r.get(2)?;
                let item_ids: Vec<String> = serde_json::from_str(&ids_json).unwrap_or_default();
                Ok(ContextPack {
                    id: r.get(0)?,
                    note: r.get(1)?,
                    item_ids,
                    created_at: r.get(3)?,
                    updated_at: r.get(4)?,
                })
            })
            .map_err(|e| format!("Failed reading context pack: {e}"))?;

        match rows.next() {
            Some(row) => Ok(Some(row.map_err(|e| e.to_string())?)),
            None => Ok(None),
        }
    }

    pub fn delete_context_pack(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM context_packs WHERE id = ?1", params![id])
            .map_err(|e| format!("Failed deleting context pack: {e}"))?;
        Ok(())
    }

    // ---- Multimodal Embeddings (EmbeddingGemma 2) ----

    pub fn upsert_item_embedding(
        &self,
        item_id: &str,
        model: &str,
        vector: &[f32],
    ) -> Result<(), String> {
        let now = Utc::now().timestamp_millis();
        let blob = crate::embed::encode_vector_blob(vector);
        let dim = vector.len() as i64;
        self.conn
            .execute(
                r#"
                INSERT INTO item_embeddings (item_id, model, dim, vector, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5)
                ON CONFLICT(item_id) DO UPDATE SET
                    model = excluded.model,
                    dim = excluded.dim,
                    vector = excluded.vector,
                    updated_at = excluded.updated_at
                "#,
                params![item_id, model, dim, blob, now],
            )
            .map_err(|e| format!("Failed saving item embedding: {e}"))?;
        Ok(())
    }

    pub fn get_item_embedding(&self, item_id: &str, model: &str) -> Result<Option<Vec<f32>>, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT vector FROM item_embeddings WHERE item_id = ?1 AND model = ?2")
            .map_err(|e| format!("Failed preparing get_item_embedding: {e}"))?;
        let mut rows = stmt
            .query_map(params![item_id, model], |r| r.get::<_, Vec<u8>>(0))
            .map_err(|e| format!("Failed querying get_item_embedding: {e}"))?;
        match rows.next() {
            Some(Ok(blob)) => Ok(crate::embed::decode_vector_blob(&blob)),
            Some(Err(e)) => Err(e.to_string()),
            None => Ok(None),
        }
    }

    pub fn list_embeddings_for_model(
        &self,
        model: &str,
    ) -> Result<std::collections::HashMap<String, Vec<f32>>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT e.item_id, e.vector
                FROM item_embeddings e
                INNER JOIN items i ON i.id = e.item_id
                WHERE e.model = ?1 AND i.is_trashed = 0
                "#,
            )
            .map_err(|e| format!("Failed preparing list_embeddings_for_model: {e}"))?;
        let rows = stmt
            .query_map(params![model], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))
            })
            .map_err(|e| format!("Failed querying embeddings: {e}"))?;

        let mut map = std::collections::HashMap::new();
        for row in rows.flatten() {
            if let Some(vec) = crate::embed::decode_vector_blob(&row.1) {
                map.insert(row.0, vec);
            }
        }
        Ok(map)
    }

    pub fn count_embeddings_for_model(&self, model: &str) -> (usize, usize) {
        let indexed: i64 = self
            .conn
            .query_row(
                r#"
                SELECT COUNT(*)
                FROM item_embeddings e
                INNER JOIN items i ON i.id = e.item_id
                WHERE e.model = ?1 AND i.is_trashed = 0
                "#,
                params![model],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let total: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM items WHERE is_trashed = 0", [], |r| {
                r.get(0)
            })
            .unwrap_or(0);
        (indexed.max(0) as usize, total.max(0) as usize)
    }

    pub fn list_unindexed_item_ids(&self, model: &str) -> Result<Vec<String>, String> {
        let mut stmt = self
            .conn
            .prepare(
                r#"
                SELECT i.id
                FROM items i
                LEFT JOIN item_embeddings e ON e.item_id = i.id AND e.model = ?1
                WHERE i.is_trashed = 0 AND e.item_id IS NULL
                ORDER BY i.created_at DESC
                "#,
            )
            .map_err(|e| format!("Failed preparing list_unindexed_item_ids: {e}"))?;
        let rows = stmt
            .query_map(params![model], |r| r.get::<_, String>(0))
            .map_err(|e| format!("Failed querying unindexed items: {e}"))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }
}

pub fn slugify(input: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in input.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_end_matches('-').to_string()
}

pub fn default_macos_db_path() -> std::path::PathBuf {
    if let Ok(explicit) = std::env::var("NIFTY_DB_PATH") {
        if !explicit.trim().is_empty() {
            return std::path::PathBuf::from(explicit);
        }
    }
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
    std::path::PathBuf::from(home)
        .join("Library")
        .join("Application Support")
        .join("com.nifty.app")
        .join("nifty.db")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AnnotationPoint, ColorSwatch};

    #[test]
    fn crud_items_collections_annotations_taste_and_chat() {
        let dir = std::env::temp_dir().join(format!("nifty-test-{}", Uuid::new_v4()));
        let db = Database::open(&dir.join("nifty.db")).expect("open db");

        let c1 = db.create_collection("Branding").expect("c1");
        let c2 = db.create_collection("Typography").expect("c2");

        let colors = vec![ColorSwatch {
            hex: "#FF684A".into(),
            name: "Signal Orange".into(),
        }];
        let item = db
            .insert_item(
                "item-1",
                "Poster",
                "image",
                None,
                "/tmp/a.png",
                "/tmp/a.jpg",
                Some("https://x.com/example/status/123456"),
                1200,
                1600,
                &colors,
                "analyzing",
                Some(&c1.id),
            )
            .expect("insert item");

        assert_eq!(item.collection_ids, vec![c1.id.clone()]);

        let item = db.toggle_item_collection(&item.id, &c2.id).expect("add c2");
        assert_eq!(item.collection_ids.len(), 2);

        // Personal notes + visual annotation
        let item = db
            .update_item_notes(&item.id, "Love the generous margins on this hero.")
            .expect("notes");
        assert_eq!(item.notes, "Love the generous margins on this hero.");

        let item = db
            .add_annotation(
                &item.id,
                "box",
                &[
                    AnnotationPoint { x: 0.1, y: 0.1 },
                    AnnotationPoint { x: 0.5, y: 0.3 },
                ],
                "Crisp tracked uppercase headline",
                "#FF5A36",
                Some(2400),
            )
            .expect("add annotation");
        assert_eq!(item.annotations.len(), 1);
        assert_eq!(item.annotations[0].timestamp_ms, Some(2400));

        // Search finds personal notes & annotation comments
        let found_note = db
            .list_items("all", None, Some("margins"), "recent")
            .expect("search notes");
        assert_eq!(found_note.len(), 1);
        let found_ann = db
            .list_items("all", None, Some("tracked"), "recent")
            .expect("search annotation");
        assert_eq!(found_ann.len(), 1);

        // Taste history & restore
        let t1 = db
            .append_taste_entry(&c1.id, "v1 taste", &colors, 1, "ai")
            .expect("t1");
        let _t2 = db
            .append_taste_entry(&c1.id, "v2 taste", &colors, 2, "manual")
            .expect("t2");
        let restored = db.restore_taste_entry(&c1.id, &t1.id).expect("restore");
        assert_eq!(restored.summary, "v1 taste");
        assert_eq!(db.list_taste_history(&c1.id).expect("hist").len(), 3);

        // Chat persistence
        db.append_chat_message("library", "user", "What stands out?", &[])
            .expect("chat user");
        db.append_chat_message("library", "assistant", "Item [ref:item-1]", &["item-1".into()])
            .expect("chat assistant");
        assert_eq!(db.list_chat_messages("library").expect("list chat").len(), 2);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
