use crate::error::{PgForgeError, PgResult};
use crate::types::{ConnectionProfile, QueryHistoryEntry, SavedQuery};
use std::fs;
use std::path::PathBuf;

pub struct LocalStore {
    base_dir: PathBuf,
}

impl LocalStore {
    pub fn new() -> Self {
        let base_dir = dirs::config_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("gjsql");
        let _ = fs::create_dir_all(&base_dir);
        Self { base_dir }
    }

    pub fn with_dir(base_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&base_dir);
        Self { base_dir }
    }

    fn connections_path(&self) -> PathBuf {
        self.base_dir.join("connections.json")
    }

    fn history_path(&self) -> PathBuf {
        self.base_dir.join("query_history.json")
    }

    fn saved_queries_path(&self) -> PathBuf {
        self.base_dir.join("saved_queries.json")
    }

    pub fn load_connections(&self) -> PgResult<Vec<ConnectionProfile>> {
        let path = self.connections_path();
        if !path.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&path)
            .map_err(|e| PgForgeError::StorageError(format!("Failed reading connections: {e}")))?;
        let list: Vec<ConnectionProfile> = serde_json::from_str(&raw)
            .map_err(|e| PgForgeError::StorageError(format!("Invalid connections JSON: {e}")))?;
        Ok(list)
    }

    pub fn save_connections(&self, connections: &[ConnectionProfile]) -> PgResult<()> {
        fs::create_dir_all(&self.base_dir)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        let raw = serde_json::to_string_pretty(connections)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        fs::write(self.connections_path(), raw)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        Ok(())
    }

    pub fn upsert_connection(&self, mut profile: ConnectionProfile) -> PgResult<ConnectionProfile> {
        if profile.id.trim().is_empty() {
            profile.id = uuid::Uuid::new_v4().to_string();
        }
        let mut all = self.load_connections()?;
        if let Some(existing) = all.iter_mut().find(|c| c.id == profile.id) {
            *existing = profile.clone();
        } else {
            all.push(profile.clone());
        }
        self.save_connections(&all)?;
        Ok(profile)
    }

    pub fn delete_connection(&self, id: &str) -> PgResult<()> {
        let mut all = self.load_connections()?;
        all.retain(|c| c.id != id);
        self.save_connections(&all)?;
        Ok(())
    }

    pub fn load_history(&self) -> PgResult<Vec<QueryHistoryEntry>> {
        let path = self.history_path();
        if !path.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&path)
            .map_err(|e| PgForgeError::StorageError(format!("Failed reading history: {e}")))?;
        let list: Vec<QueryHistoryEntry> = serde_json::from_str(&raw).unwrap_or_default();
        Ok(list)
    }

    pub fn append_history(&self, entry: QueryHistoryEntry) -> PgResult<()> {
        let mut all = self.load_history().unwrap_or_default();
        all.insert(0, entry);
        if all.len() > 250 {
            all.truncate(250);
        }
        let raw = serde_json::to_string_pretty(&all)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        fs::write(self.history_path(), raw)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        Ok(())
    }

    pub fn clear_history(&self) -> PgResult<()> {
        let path = self.history_path();
        if path.exists() {
            let _ = fs::remove_file(path);
        }
        Ok(())
    }

    pub fn load_saved_queries(&self) -> PgResult<Vec<SavedQuery>> {
        let path = self.saved_queries_path();
        if !path.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&path)
            .map_err(|e| PgForgeError::StorageError(format!("Failed reading saved queries: {e}")))?;
        Ok(serde_json::from_str(&raw).unwrap_or_default())
    }

    pub fn upsert_saved_query(&self, mut item: SavedQuery) -> PgResult<SavedQuery> {
        if item.id.trim().is_empty() {
            item.id = uuid::Uuid::new_v4().to_string();
        }
        item.updated_at = chrono::Utc::now().to_rfc3339();
        let mut all = self.load_saved_queries().unwrap_or_default();
        if let Some(existing) = all.iter_mut().find(|q| q.id == item.id) {
            *existing = item.clone();
        } else {
            all.insert(0, item.clone());
        }
        fs::create_dir_all(&self.base_dir)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        let raw = serde_json::to_string_pretty(&all)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        fs::write(self.saved_queries_path(), raw)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        Ok(item)
    }

    pub fn delete_saved_query(&self, id: &str) -> PgResult<()> {
        let mut all = self.load_saved_queries().unwrap_or_default();
        all.retain(|q| q.id != id);
        let raw = serde_json::to_string_pretty(&all)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        fs::write(self.saved_queries_path(), raw)
            .map_err(|e| PgForgeError::StorageError(e.to_string()))?;
        Ok(())
    }
}

impl Default for LocalStore {
    fn default() -> Self {
        Self::new()
    }
}
