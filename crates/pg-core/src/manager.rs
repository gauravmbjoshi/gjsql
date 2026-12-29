use crate::error::{PgForgeError, PgResult};
use crate::storage::LocalStore;
use crate::types::{ConnectResponse, ConnectionProfile, DatabaseInfo, SslMode, TestConnectionResult};
use native_tls::TlsConnector;
use postgres_native_tls::MakeTlsConnector;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;
use tokio_postgres::{CancelToken, Client, Config, NoTls};

pub struct ActiveClient {
    pub client: Arc<Client>,
    pub type_cache: RwLock<HashMap<u32, String>>,
    pub read_only: bool,
}

impl ActiveClient {
    pub async fn load_type_cache(&self) -> PgResult<()> {
        let rows = self
            .client
            .query(
                "SELECT oid, typname FROM pg_catalog.pg_type",
                &[],
            )
            .await
            .map_err(PgForgeError::from_pg)?;
        let mut cache = self.type_cache.write().await;
        for row in rows {
            let oid: u32 = row.get(0);
            let name: String = row.get(1);
            cache.insert(oid, name);
        }
        Ok(())
    }

    pub async fn resolve_type_name(&self, oid: u32) -> String {
        let cache = self.type_cache.read().await;
        if let Some(name) = cache.get(&oid) {
            return pretty_pg_type(name);
        }
        format!("oid({oid})")
    }
}

fn pretty_pg_type(raw: &str) -> String {
    match raw {
        "int2" => "smallint".to_string(),
        "int4" => "integer".to_string(),
        "int8" => "bigint".to_string(),
        "float4" => "real".to_string(),
        "float8" => "double precision".to_string(),
        "bool" => "boolean".to_string(),
        "varchar" => "varchar".to_string(),
        "bpchar" => "char".to_string(),
        "timestamptz" => "timestamptz".to_string(),
        "timestamp" => "timestamp".to_string(),
        "_text" => "text[]".to_string(),
        "_int4" => "integer[]".to_string(),
        "_int8" => "bigint[]".to_string(),
        "_varchar" => "varchar[]".to_string(),
        "_uuid" => "uuid[]".to_string(),
        other if other.starts_with('_') => format!("{}[]", &other[1..]),
        other => other.to_string(),
    }
}

pub struct ConnectionManager {
    pub store: LocalStore,
    /// Keyed by (connection_id, database_name)
    clients: RwLock<HashMap<(String, String), Arc<ActiveClient>>>,
    /// Keyed by query_id for in-flight query cancellation
    cancel_tokens: RwLock<HashMap<String, CancelToken>>,
    /// In-memory session passwords when user enters password once without saving to disk
    session_passwords: std::sync::RwLock<HashMap<String, String>>,
}

impl ConnectionManager {
    pub fn new(store: LocalStore) -> Self {
        Self {
            store,
            clients: RwLock::new(HashMap::new()),
            cancel_tokens: RwLock::new(HashMap::new()),
            session_passwords: std::sync::RwLock::new(HashMap::new()),
        }
    }

    pub fn set_session_password(&self, connection_id: &str, password: String) {
        if let Ok(mut guard) = self.session_passwords.write() {
            guard.insert(connection_id.to_string(), password);
        }
    }

    pub fn get_profile(&self, connection_id: &str) -> PgResult<ConnectionProfile> {
        let profiles = self.store.load_connections()?;
        let mut profile = profiles
            .into_iter()
            .find(|c| c.id == connection_id)
            .ok_or_else(|| PgForgeError::ConnectionNotFound(connection_id.to_string()))?;
        if profile.password.is_empty() {
            if let Ok(guard) = self.session_passwords.read() {
                if let Some(pw) = guard.get(connection_id) {
                    profile.password = pw.clone();
                }
            }
        }
        Ok(profile)
    }

    fn build_pg_config(profile: &ConnectionProfile, db_override: Option<&str>) -> Config {
        let mut cfg = Config::new();
        cfg.host(&profile.host);
        cfg.port(profile.port);
        cfg.user(&profile.username);
        if !profile.password.is_empty() {
            cfg.password(&profile.password);
        }
        let db = db_override.unwrap_or(&profile.database);
        if !db.is_empty() {
            cfg.dbname(db);
        }
        cfg.connect_timeout(Duration::from_secs(profile.connect_timeout_secs.max(3)));
        cfg.application_name("GJSQL");
        cfg
    }

    async fn open_raw_client(
        profile: &ConnectionProfile,
        db_override: Option<&str>,
    ) -> PgResult<Client> {
        let cfg = Self::build_pg_config(profile, db_override);

        match profile.ssl_mode {
            SslMode::Disable => {
                let (client, connection) = cfg
                    .connect(NoTls)
                    .await
                    .map_err(PgForgeError::from_pg)?;
                tokio::spawn(async move {
                    if let Err(e) = connection.await {
                        eprintln!("[pg-core] connection closed: {e}");
                    }
                });
                Ok(client)
            }
            SslMode::Require => {
                let connector = TlsConnector::builder()
                    .danger_accept_invalid_certs(true)
                    .build()
                    .map_err(|e| PgForgeError::ConnectionFailed(format!("TLS error: {e}")))?;
                let tls = MakeTlsConnector::new(connector);
                let (client, connection) = cfg
                    .connect(tls)
                    .await
                    .map_err(PgForgeError::from_pg)?;
                tokio::spawn(async move {
                    if let Err(e) = connection.await {
                        eprintln!("[pg-core] TLS connection closed: {e}");
                    }
                });
                Ok(client)
            }
            SslMode::Prefer => {
                // Attempt TLS first, fall back cleanly to NoTls if server does not support SSL
                let connector = TlsConnector::builder()
                    .danger_accept_invalid_certs(true)
                    .build()
                    .ok();
                if let Some(c) = connector {
                    let tls = MakeTlsConnector::new(c);
                    if let Ok((client, connection)) = cfg.connect(tls).await {
                        tokio::spawn(async move {
                            if let Err(e) = connection.await {
                                eprintln!("[pg-core] TLS connection closed: {e}");
                            }
                        });
                        return Ok(client);
                    }
                }
                let (client, connection) = cfg
                    .connect(NoTls)
                    .await
                    .map_err(PgForgeError::from_pg)?;
                tokio::spawn(async move {
                    if let Err(e) = connection.await {
                        eprintln!("[pg-core] connection closed: {e}");
                    }
                });
                Ok(client)
            }
        }
    }

    pub async fn test_connection(&self, profile: &ConnectionProfile) -> PgResult<TestConnectionResult> {
        let start = Instant::now();
        let client = Self::open_raw_client(profile, None).await?;
        let row = client
            .query_one(
                "SELECT version(), current_database(), current_user",
                &[],
            )
            .await
            .map_err(PgForgeError::from_pg)?;
        let latency_ms = start.elapsed().as_millis() as u64;
        Ok(TestConnectionResult {
            ok: true,
            latency_ms,
            server_version: row.get(0),
            current_database: row.get(1),
            current_user: row.get(2),
        })
    }

    pub async fn connect(
        &self,
        connection_id: &str,
        database_override: Option<&str>,
    ) -> PgResult<ConnectResponse> {
        let profile = self.get_profile(connection_id)?;
        let target_db = database_override
            .filter(|s| !s.is_empty())
            .unwrap_or(&profile.database)
            .to_string();

        let active = self.get_or_connect_client(&profile, &target_db).await?;

        let meta_row = active
            .client
            .query_one(
                "SELECT version(), current_setting('server_version_num')::bigint, current_setting('is_superuser') = 'on'",
                &[],
            )
            .await
            .map_err(PgForgeError::from_pg)?;

        let server_version: String = meta_row.get(0);
        let server_version_num: i64 = meta_row.get(1);
        let is_superuser: bool = meta_row.get(2);

        let databases = self.fetch_databases_internal(&active.client).await?;

        Ok(ConnectResponse {
            connection_id: connection_id.to_string(),
            database: target_db,
            server_version,
            server_version_num,
            is_superuser,
            databases,
        })
    }

    pub async fn disconnect(&self, connection_id: &str) -> PgResult<()> {
        let mut guard = self.clients.write().await;
        guard.retain(|(cid, _), _| cid != connection_id);
        Ok(())
    }

    pub async fn get_client(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<Arc<ActiveClient>> {
        let key = (connection_id.to_string(), database.to_string());
        {
            let guard = self.clients.read().await;
            if let Some(existing) = guard.get(&key) {
                if !existing.client.is_closed() {
                    return Ok(existing.clone());
                }
            }
        }
        let profile = self.get_profile(connection_id)?;
        self.get_or_connect_client(&profile, database).await
    }

    async fn get_or_connect_client(
        &self,
        profile: &ConnectionProfile,
        database: &str,
    ) -> PgResult<Arc<ActiveClient>> {
        let key = (profile.id.clone(), database.to_string());
        let raw = Self::open_raw_client(profile, Some(database)).await?;
        let active = Arc::new(ActiveClient {
            client: Arc::new(raw),
            type_cache: RwLock::new(HashMap::new()),
            read_only: profile.read_only,
        });
        let _ = active.load_type_cache().await;

        let mut guard = self.clients.write().await;
        guard.insert(key, active.clone());
        Ok(active)
    }

    pub async fn fetch_databases_internal(&self, client: &Client) -> PgResult<Vec<DatabaseInfo>> {
        let rows = client
            .query(
                r#"
                SELECT
                    d.datname,
                    pg_catalog.pg_get_userbyid(d.datdba) AS owner,
                    pg_catalog.pg_encoding_to_char(d.encoding) AS encoding,
                    COALESCE(pg_catalog.pg_database_size(d.datname), 0)::bigint AS size_bytes,
                    pg_catalog.pg_size_pretty(COALESCE(pg_catalog.pg_database_size(d.datname), 0)) AS size_pretty,
                    d.datistemplate,
                    d.datallowconn,
                    COALESCE(a.cnt, 0)::bigint AS active_connections
                FROM pg_catalog.pg_database d
                LEFT JOIN (
                    SELECT datname, count(*) AS cnt
                    FROM pg_catalog.pg_stat_activity
                    GROUP BY datname
                ) a ON a.datname = d.datname
                WHERE NOT d.datistemplate
                ORDER BY d.datname
                "#,
                &[],
            )
            .await
            .map_err(PgForgeError::from_pg)?;

        Ok(rows
            .into_iter()
            .map(|r| DatabaseInfo {
                name: r.get(0),
                owner: r.get(1),
                encoding: r.get(2),
                size_bytes: r.get(3),
                size_pretty: r.get(4),
                is_template: r.get(5),
                allow_connections: r.get(6),
                active_connections: r.get(7),
            })
            .collect())
    }

    pub async fn register_cancel_token(&self, query_id: &str, token: CancelToken) {
        let mut guard = self.cancel_tokens.write().await;
        guard.insert(query_id.to_string(), token);
    }

    pub async fn unregister_cancel_token(&self, query_id: &str) {
        let mut guard = self.cancel_tokens.write().await;
        guard.remove(query_id);
    }

    pub async fn cancel_query(&self, query_id: &str) -> PgResult<bool> {
        let token = {
            let guard = self.cancel_tokens.read().await;
            guard.get(query_id).cloned()
        };
        if let Some(tok) = token {
            // Try plain cancel first; fall back to TLS cancel
            if tok.cancel_query(NoTls).await.is_ok() {
                return Ok(true);
            }
            if let Ok(connector) = TlsConnector::builder()
                .danger_accept_invalid_certs(true)
                .build()
            {
                let tls = MakeTlsConnector::new(connector);
                if tok.cancel_query(tls).await.is_ok() {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
}

pub fn quote_ident(ident: &str) -> String {
    format!("\"{}\"", ident.replace('"', "\"\""))
}

pub fn quote_literal(val: &str) -> String {
    format!("'{}'", val.replace('\'', "''"))
}

pub fn parse_connection_uri(uri: &str) -> PgResult<ConnectionProfile> {
    let trimmed = uri.trim();
    if trimmed.starts_with("sqlite://") || trimmed.ends_with(".db") || trimmed.ends_with(".sqlite") || trimmed.ends_with(".sqlite3") {
        let path = trimmed.trim_start_matches("sqlite://").to_string();
        let name = std::path::Path::new(&path)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "SQLite DB".to_string());
        return Ok(ConnectionProfile {
            id: uuid::Uuid::new_v4().to_string(),
            name: name.clone(),
            group: "SQLite".to_string(),
            engine: crate::types::DbEngine::Sqlite,
            host: "local".to_string(),
            port: 0,
            database: name,
            username: "local".to_string(),
            password: String::new(),
            file_path: Some(path),
            service_name: None,
            ssl_mode: SslMode::Disable,
            environment: crate::types::EnvironmentTag::Local,
            read_only: false,
            connect_timeout_secs: 10,
            ssh_tunnel: None,
            color: None,
        });
    }

    let parsed = url::Url::parse(trimmed)
        .map_err(|e| PgForgeError::InvalidInput(format!("Invalid database URI: {e}")))?;

    let engine = match parsed.scheme() {
        "postgres" | "postgresql" => crate::types::DbEngine::Postgres,
        "mysql" | "mariadb" => crate::types::DbEngine::Mysql,
        _ => {
            return Err(PgForgeError::InvalidInput(
                "URI must start with postgres://, mysql://, mariadb://, or sqlite://".to_string(),
            ));
        }
    };

    let host = parsed.host_str().unwrap_or("localhost").to_string();
    let default_port = match engine {
        crate::types::DbEngine::Mysql => 3306,
        _ => 5432,
    };
    let port = parsed.port().unwrap_or(default_port);
    let default_user = match engine {
        crate::types::DbEngine::Mysql => "root",
        _ => "postgres",
    };
    let username = if parsed.username().is_empty() {
        default_user.to_string()
    } else {
        parsed.username().to_string()
    };
    let password = parsed.password().unwrap_or("").to_string();
    let database = parsed.path().trim_start_matches('/').to_string();
    let database = if database.is_empty() {
        match engine {
            crate::types::DbEngine::Mysql => "mysql".to_string(),
            _ => "postgres".to_string(),
        }
    } else {
        database
    };

    let mut ssl_mode = SslMode::Prefer;
    for (k, v) in parsed.query_pairs() {
        if k == "sslmode" {
            ssl_mode = match v.as_ref() {
                "disable" => SslMode::Disable,
                "require" | "verify-ca" | "verify-full" => SslMode::Require,
                _ => SslMode::Prefer,
            };
        }
    }

    Ok(ConnectionProfile {
        id: uuid::Uuid::new_v4().to_string(),
        name: format!("{database}@{host}"),
        group: "Default".to_string(),
        engine,
        host,
        port,
        database,
        username,
        password,
        file_path: None,
        service_name: None,
        ssl_mode,
        environment: crate::types::EnvironmentTag::Local,
        read_only: false,
        connect_timeout_secs: 10,
        ssh_tunnel: None,
        color: None,
    })
}
