use crate::error::{PgForgeError, PgResult};
use crate::types::{DbEngine, LocalServiceInfo};
use std::net::{SocketAddr, TcpStream};
use std::process::Command;
use std::time::Duration;

fn is_port_open(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn extract_pg_version(text: &str) -> Option<String> {
    // Match patterns like "postgresql-x64-19", "PostgreSQL 19", "postgresql@16-main", "postgresql-17"
    let lower = text.to_lowercase();
    for token in lower.split(|c: char| !c.is_ascii_alphanumeric()) {
        if let Ok(num) = token.parse::<u32>() {
            if (9..=30).contains(&num) {
                return Some(num.to_string());
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn extract_data_dir_from_pathname(pathname: &str) -> Option<String> {
    // Parse `-D "C:\path\to\data"` or `-D C:\path\to\data` from pg_ctl.exe runservice command
    let idx = pathname.find(" -D ")?;
    let rest = pathname[idx + 4..].trim_start();
    if let Some(after_quote) = rest.strip_prefix('"') {
        let end = after_quote.find('"')?;
        Some(after_quote[..end].to_string())
    } else {
        rest.split_whitespace().next().map(|s| s.to_string())
    }
}

#[cfg(target_os = "windows")]
fn parse_port_from_pg_conf(version: Option<&str>, data_dir: Option<&str>) -> u16 {
    let mut candidates: Vec<String> = Vec::new();
    if let Some(d) = data_dir {
        candidates.push(format!(r"{d}\postgresql.conf"));
    }
    if let Some(v) = version {
        candidates.push(format!(r"C:\Program Files\PostgreSQL\{v}\data\postgresql.conf"));
        candidates.push(format!(r"C:\Program Files (x86)\PostgreSQL\{v}\data\postgresql.conf"));
    }
    for path in candidates {
        if let Ok(content) = std::fs::read_to_string(&path) {
            for line in content.lines() {
                let trimmed = line.trim();
                if trimmed.starts_with('#') {
                    continue;
                }
                if let Some(rest) = trimmed.strip_prefix("port") {
                    let rest = rest.trim_start();
                    if let Some(val) = rest.strip_prefix('=') {
                        let num_str = val.split('#').next().unwrap_or("").trim();
                        if let Ok(p) = num_str.parse::<u16>() {
                            return p;
                        }
                    }
                }
            }
        }
    }
    5432
}

#[cfg(target_os = "windows")]
fn discover_windows_services() -> Vec<LocalServiceInfo> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let mut found = Vec::new();
    let ps_script = r#"
        $svcs = Get-CimInstance Win32_Service | Where-Object {
            $_.Name -match 'postgres|mysql|mariadb' -or $_.DisplayName -match 'PostgreSQL|MySQL|MariaDB'
        } | Select-Object Name, DisplayName, State, PathName
        if ($svcs) { $svcs | ConvertTo-Json -Compress } else { '[]' }
    "#;

    let output = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    if let Ok(out) = output {
        if out.status.success() {
            let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !raw.is_empty() {
                let parsed: serde_json::Value =
                    serde_json::from_str(&raw).unwrap_or(serde_json::Value::Array(vec![]));
                let items = match parsed {
                    serde_json::Value::Array(arr) => arr,
                    serde_json::Value::Object(_) => vec![parsed],
                    _ => vec![],
                };
                for item in items {
                    let name = item
                        .get("Name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let display = item
                        .get("DisplayName")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&name)
                        .to_string();
                    let pathname = item
                        .get("PathName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if name.is_empty() {
                        continue;
                    }
                    let state_str = item
                        .get("State")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Stopped");
                    let status = if state_str.eq_ignore_ascii_case("running") {
                        "running"
                    } else {
                        "stopped"
                    }
                    .to_string();

                    let lower = format!("{name} {display}").to_lowercase();
                    if lower.contains("postgres") {
                        let ver = extract_pg_version(&format!("{name} {display}"));
                        let data_dir = extract_data_dir_from_pathname(pathname);
                        let port = parse_port_from_pg_conf(ver.as_deref(), data_dir.as_deref());
                        let pretty_name = match &ver {
                            Some(v) => format!("PostgreSQL {v}"),
                            None => display.clone(),
                        };
                        found.push(LocalServiceInfo {
                            id: format!("svc:{name}"),
                            service_name: name,
                            display_name: pretty_name,
                            engine: DbEngine::Postgres,
                            version: ver,
                            status,
                            host: "127.0.0.1".to_string(),
                            port,
                            default_user: "postgres".to_string(),
                            default_database: "postgres".to_string(),
                            data_dir,
                            can_control: true,
                        });
                    } else if lower.contains("mysql") || lower.contains("mariadb") {
                        let label = if lower.contains("mariadb") {
                            "MariaDB"
                        } else {
                            "MySQL"
                        };
                        found.push(LocalServiceInfo {
                            id: format!("svc:{name}"),
                            service_name: name,
                            display_name: format!("{label} ({display})"),
                            engine: DbEngine::Mysql,
                            version: None,
                            status,
                            host: "127.0.0.1".to_string(),
                            port: 3306,
                            default_user: "root".to_string(),
                            default_database: "mysql".to_string(),
                            data_dir: None,
                            can_control: true,
                        });
                    }
                }
            }
        }
    }

    // Fallback: scan C:\Program Files\PostgreSQL\* if PowerShell returned nothing
    if !found.iter().any(|s| s.engine == DbEngine::Postgres) {
        if let Ok(entries) = std::fs::read_dir(r"C:\Program Files\PostgreSQL") {
            for entry in entries.flatten() {
                if let Ok(ft) = entry.file_type() {
                    if ft.is_dir() {
                        let ver = entry.file_name().to_string_lossy().to_string();
                        if ver.chars().all(|c| c.is_ascii_digit()) {
                            let port = parse_port_from_pg_conf(Some(&ver), None);
                            let svc_name = format!("postgresql-x64-{ver}");
                            found.push(LocalServiceInfo {
                                id: format!("svc:{svc_name}"),
                                service_name: svc_name,
                                display_name: format!("PostgreSQL {ver}"),
                                engine: DbEngine::Postgres,
                                version: Some(ver),
                                status: if is_port_open(port) {
                                    "running".to_string()
                                } else {
                                    "stopped".to_string()
                                },
                                host: "127.0.0.1".to_string(),
                                port,
                                default_user: "postgres".to_string(),
                                default_database: "postgres".to_string(),
                                data_dir: None,
                                can_control: true,
                            });
                        }
                    }
                }
            }
        }
    }

    found
}

#[cfg(target_os = "macos")]
fn discover_macos_services() -> Vec<LocalServiceInfo> {
    let mut found = Vec::new();
    if let Ok(out) = Command::new("brew").args(["services", "list"]).output() {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines().skip(1) {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() < 2 {
                    continue;
                }
                let name = parts[0];
                let status_raw = parts[1];
                let status = if status_raw == "started" {
                    "running"
                } else {
                    "stopped"
                }
                .to_string();
                let lower = name.to_lowercase();
                if lower.starts_with("postgresql") {
                    let ver = extract_pg_version(name);
                    let display = match &ver {
                        Some(v) => format!("PostgreSQL {v}"),
                        None => "PostgreSQL (Homebrew)".to_string(),
                    };
                    found.push(LocalServiceInfo {
                        id: format!("svc:{name}"),
                        service_name: name.to_string(),
                        display_name: display,
                        engine: DbEngine::Postgres,
                        version: ver,
                        status,
                        host: "127.0.0.1".to_string(),
                        port: 5432,
                        default_user: whoami_user(),
                        default_database: "postgres".to_string(),
                        data_dir: None,
                        can_control: true,
                    });
                } else if lower.starts_with("mysql") || lower.starts_with("mariadb") {
                    found.push(LocalServiceInfo {
                        id: format!("svc:{name}"),
                        service_name: name.to_string(),
                        display_name: name.to_string(),
                        engine: DbEngine::Mysql,
                        version: None,
                        status,
                        host: "127.0.0.1".to_string(),
                        port: 3306,
                        default_user: "root".to_string(),
                        default_database: "mysql".to_string(),
                        data_dir: None,
                        can_control: true,
                    });
                }
            }
        }
    }
    found
}

#[cfg(target_os = "linux")]
fn discover_linux_services() -> Vec<LocalServiceInfo> {
    let mut found = Vec::new();

    // 1. Check systemctl units
    if let Ok(out) = Command::new("systemctl")
        .args([
            "list-unit-files",
            "--type=service",
            "--no-legend",
            "--no-pager",
        ])
        .output()
    {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let unit = line.split_whitespace().next().unwrap_or("");
                let clean = unit.trim_end_matches(".service");
                if clean == "postgresql" || clean == "mysql" || clean == "mariadb" {
                    let is_active = Command::new("systemctl")
                        .args(["is-active", "--quiet", clean])
                        .status()
                        .map(|s| s.success())
                        .unwrap_or(false);
                    if clean == "postgresql" {
                        let running = is_active || is_port_open(5432);
                        let ver = detect_linux_pg_version();
                        let display = match &ver {
                            Some(v) => format!("PostgreSQL {v}"),
                            None => "PostgreSQL (Local)".to_string(),
                        };
                        found.push(LocalServiceInfo {
                            id: format!("svc:{clean}"),
                            service_name: clean.to_string(),
                            display_name: display,
                            engine: DbEngine::Postgres,
                            version: ver,
                            status: if running { "running" } else { "stopped" }.to_string(),
                            host: "127.0.0.1".to_string(),
                            port: 5432,
                            default_user: "postgres".to_string(),
                            default_database: "postgres".to_string(),
                            data_dir: None,
                            can_control: true,
                        });
                    } else {
                        let running = is_active || is_port_open(3306);
                        found.push(LocalServiceInfo {
                            id: format!("svc:{clean}"),
                            service_name: clean.to_string(),
                            display_name: if clean == "mariadb" {
                                "MariaDB (Local)".to_string()
                            } else {
                                "MySQL (Local)".to_string()
                            },
                            engine: DbEngine::Mysql,
                            version: None,
                            status: if running { "running" } else { "stopped" }.to_string(),
                            host: "127.0.0.1".to_string(),
                            port: 3306,
                            default_user: "root".to_string(),
                            default_database: "mysql".to_string(),
                            data_dir: None,
                            can_control: true,
                        });
                    }
                }
            }
        }
    }

    found
}

#[cfg(target_os = "linux")]
fn detect_linux_pg_version() -> Option<String> {
    if let Ok(out) = Command::new("psql").arg("--version").output() {
        let s = String::from_utf8_lossy(&out.stdout);
        return extract_pg_version(&s);
    }
    None
}

#[cfg(target_os = "macos")]
fn whoami_user() -> String {
    std::env::var("USER").unwrap_or_else(|_| "postgres".to_string())
}

pub fn discover_local_services() -> Vec<LocalServiceInfo> {
    let mut services = {
        #[cfg(target_os = "windows")]
        {
            discover_windows_services()
        }
        #[cfg(target_os = "macos")]
        {
            discover_macos_services()
        }
        #[cfg(target_os = "linux")]
        {
            discover_linux_services()
        }
        #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
        {
            Vec::new()
        }
    };

    // Generic TCP port fallback if a local PostgreSQL or MySQL instance is running without a system service
    if !services.iter().any(|s| s.engine == DbEngine::Postgres) && is_port_open(5432) {
        services.push(LocalServiceInfo {
            id: "local:postgres:5432".to_string(),
            service_name: "postgresql".to_string(),
            display_name: "PostgreSQL (Local :5432)".to_string(),
            engine: DbEngine::Postgres,
            version: None,
            status: "running".to_string(),
            host: "127.0.0.1".to_string(),
            port: 5432,
            default_user: "postgres".to_string(),
            default_database: "postgres".to_string(),
            data_dir: None,
            can_control: false,
        });
    }

    if !services.iter().any(|s| s.engine == DbEngine::Mysql) && is_port_open(3306) {
        services.push(LocalServiceInfo {
            id: "local:mysql:3306".to_string(),
            service_name: "mysql".to_string(),
            display_name: "MySQL / MariaDB (Local :3306)".to_string(),
            engine: DbEngine::Mysql,
            version: None,
            status: "running".to_string(),
            host: "127.0.0.1".to_string(),
            port: 3306,
            default_user: "root".to_string(),
            default_database: "mysql".to_string(),
            data_dir: None,
            can_control: false,
        });
    }

    services
}

pub fn control_local_service(service_name: &str, action: &str) -> PgResult<String> {
    // Validate service_name strictly to prevent command injection
    if service_name.is_empty()
        || !service_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '@'))
    {
        return Err(PgForgeError::InvalidInput(
            "Invalid service name".to_string(),
        ));
    }

    let normalized = action.to_lowercase();
    if !matches!(normalized.as_str(), "start" | "stop" | "restart") {
        return Err(PgForgeError::InvalidInput(format!(
            "Unsupported service action: {action}"
        )));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let cmd_verb = match normalized.as_str() {
            "start" => "Start-Service",
            "stop" => "Stop-Service",
            _ => "Restart-Service",
        };
        // First try without elevation; if access denied, request UAC elevation via Start-Process -Verb RunAs
        let direct = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                &format!("{cmd_verb} -Name {service_name} -ErrorAction Stop"),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        if let Ok(out) = direct {
            if out.status.success() {
                return Ok(format!("Service '{service_name}' {normalized}ed successfully."));
            }
        }

        let elevated_arg = format!("-NoProfile -Command \"{cmd_verb} -Name {service_name}\"");
        let elevated = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                &format!(
                    "Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '{elevated_arg}'"
                ),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| PgForgeError::ProcessError(format!("Failed launching UAC prompt: {e}")))?;

        if elevated.status.success() {
            Ok(format!("Service '{service_name}' {normalized} requested."))
        } else {
            let err = String::from_utf8_lossy(&elevated.stderr).trim().to_string();
            Err(PgForgeError::ProcessError(if err.is_empty() {
                format!("Failed to {normalized} service '{service_name}'")
            } else {
                err
            }))
        }
    }

    #[cfg(target_os = "macos")]
    {
        let out = Command::new("brew")
            .args(["services", &normalized, service_name])
            .output()
            .map_err(|e| PgForgeError::ProcessError(format!("Failed running brew services: {e}")))?;
        if out.status.success() {
            Ok(format!("Service '{service_name}' {normalized}ed."))
        } else {
            Err(PgForgeError::ProcessError(
                String::from_utf8_lossy(&out.stderr).trim().to_string(),
            ))
        }
    }

    #[cfg(target_os = "linux")]
    {
        // Try systemctl directly, then pkexec systemctl, then sudo -n systemctl
        let attempts: &[(&str, &[&str])] = &[
            ("systemctl", &[normalized.as_str(), service_name]),
            ("pkexec", &["systemctl", normalized.as_str(), service_name]),
            ("sudo", &["-n", "systemctl", normalized.as_str(), service_name]),
        ];
        let mut last_err = String::new();
        for (bin, args) in attempts {
            if let Ok(out) = Command::new(bin).args(*args).output() {
                if out.status.success() {
                    return Ok(format!("Service '{service_name}' {normalized}ed."));
                }
                last_err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            }
        }
        Err(PgForgeError::ProcessError(if last_err.is_empty() {
            format!("Unable to {normalized} service '{service_name}' (requires elevated privileges)")
        } else {
            last_err
        }))
    }
}
