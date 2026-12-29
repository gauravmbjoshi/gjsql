# GJSQL — Fast Cross-Platform Relational SQL Studio

[![Latest Release](https://img.shields.io/github/v/release/gauravmbjoshi/gjsql?color=0284c7&label=release)](https://github.com/gauravmbjoshi/gjsql/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e.svg)](./LICENSE)
[![Built with Rust + Tauri v2](https://img.shields.io/badge/built%20with-Rust%20%2B%20Tauri%20v2-f97316.svg)](https://tauri.app)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6366f1.svg)](https://github.com/gauravmbjoshi/gjsql/releases/latest)

**A lightweight, native Rust replacement for pgAdmin 4** — with support for **PostgreSQL**, **MySQL / MariaDB**, and **SQLite** in a single ~4 MB desktop app.

Instead of bundling Python/Flask inside Electron, GJSQL speaks native database wire protocols directly from async Rust (`tokio-postgres`, `mysql_async`, and bundled `rusqlite`) and renders a clean, responsive React + TypeScript interface inside your OS native webview (WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux).

---

## Download & Install

Grab the latest pre-built installer for your OS from [**GitHub Releases**](https://github.com/gauravmbjoshi/gjsql/releases/latest):

| Platform | Recommended Installer | Approx. Size | Install Notes |
|---|---|---|---|
| **Windows (x64)** | `GJSQL_*_x64-setup.exe` (or `.msi`) | ~4.1 MB | Run the installer. If Windows SmartScreen warns (unsigned open-source binary), click **More info → Run anyway**. |
| **macOS (Apple Silicon & Intel)** | `GJSQL_*_universal.dmg` | ~12 MB | Drag **GJSQL** into `/Applications`. Because the app isn't Apple-notarized yet, if Gatekeeper blocks first launch run:<br>`xattr -cr /Applications/GJSQL.app` |
| **Linux (Ubuntu / Debian)** | `GJSQL_*_amd64.deb` | ~6.5 MB | `sudo apt install ./GJSQL_*_amd64.deb` |
| **Linux (Fedora / RHEL)** | `GJSQL-*-1.x86_64.rpm` | ~6.5 MB | `sudo dnf install ./GJSQL-*-1.x86_64.rpm` |
| **Linux (Portable)** | `GJSQL_*_amd64.AppImage` | ~82 MB | `chmod +x GJSQL_*_amd64.AppImage && ./GJSQL_*_amd64.AppImage` |

---

## Why GJSQL vs pgAdmin 4?

| Feature | GJSQL v1.2.1 | pgAdmin 4 |
|---|---|---|
| **Installer Size (Windows)** | **~4.1 MB** | ~250+ MB |
| **Backend Engine** | Native async **Rust** (`tokio`) | Python / Flask HTTP server |
| **Desktop Shell** | **Tauri v2** (OS native webview) | Electron (bundled Chromium) |
| **Auto-Detect Local Services** | Yes (PostgreSQL 19 on Windows, MySQL/MariaDB, Linux/macOS) | Partial (PostgreSQL only) |
| **Start / Stop / Restart Service** | **Yes — right from the sidebar** | No |
| **One-Time Password Prompt** | Yes (with Save Password) | Yes |
| **Multi-Database Engines** | **PostgreSQL, MySQL / MariaDB, SQLite** | PostgreSQL only |
| **Inline CRUD & JSONB Inspector** | 60fps virtualized grid + atomic tx commits | Slower paginated DOM grid |
| **Visual EXPLAIN & Interactive ERD** | Built-in | Built-in |
| **Open Source** | MIT License | PostgreSQL License |

---

## Screenshots

### SQL Workbench, Auto-Discovery, Service Controls & Saved Queries
> Automatically detects local PostgreSQL / MySQL services, displays live `Running` / `Stopped` status with one-click **Restart / Stop / Start**, lists all databases, executes queries in milliseconds, and lets you save reusable SQL queries right from the toolbar.

![GJSQL SQL Workbench](docs/screenshots/sql-workbench.png)

### 60fps Virtualized Data Grid & JSONB Inspector
> Browse huge tables effortlessly with PK badges, column types, server-side `WHERE` filters, atomic inline cell editing, multi-format export (CSV / JSON / SQL / Markdown), and a formatted JSONB inspector drawer.

![GJSQL Data Grid and JSONB Inspector](docs/screenshots/data-grid-json.png)

### Live Server Monitor (PostgreSQL)
> Real-time KPI cards & sparklines (connections, buffer cache hit ratio, transactions, database size), `pg_stat_activity` session manager with Cancel/Terminate actions, `pg_locks`, and Table Storage & Bloat inspector with one-click `VACUUM ANALYZE`.

![GJSQL Live Server Monitor](docs/screenshots/server-monitor.png)

### Interactive ER Diagram
> Auto-generated draggable table cards connected by smooth SVG foreign-key curves with zoom controls — works across PostgreSQL, MySQL / MariaDB, and SQLite.

![GJSQL Interactive ERD](docs/screenshots/erd-diagram.png)

### Multi-Database Connections (PostgreSQL, MySQL / MariaDB, SQLite)
> Connect with native Rust drivers via form fields or connection URIs (`postgres://`, `mysql://`, `mariadb://`, `sqlite://`), color-coded environment tags (`Local`, `Dev`, `Stage`, `Prod`), SSL modes, and Read-Only safety lock.

![GJSQL Multi-Database Connection Modal](docs/screenshots/multi-db-connections.png)

---

## Key Features

- **Automatic Local Service Discovery**: Scans Windows (`Win32_Service` + `postgresql.conf` port detection, including **PostgreSQL 19**), macOS (`brew services`), and Linux (`systemctl`), plus TCP port fallback.
- **One-Click Service Controls**: Live `Running` / `Stopped` badges with **Start Service**, **Stop**, and **Restart** controls (elevated UAC PowerShell on Windows, `brew services` on macOS, `systemctl`/`pkexec` on Linux).
- **One-Time Password Prompt**: pgAdmin-style prompt when connecting to servers without a stored password, with a **Save Password** option.
- **Multi-Engine SQL Workbench**: CodeMirror 6 editor with PostgreSQL, MySQL, and SQLite dialects, live schema-aware autocomplete, `Ctrl/Cmd+Enter` run, mid-flight cancellation, SQL formatter, active `db:` pill, persistent history, and inline **Save Query** popover.
- **Visual Query Plan**: Interactive `EXPLAIN ANALYZE` / `EXPLAIN` node tree with timing bars, Seq Scan warnings, row drift alerts, buffer hit/read stats, and raw JSON toggle.
- **Table Designer & Structure Inspector**: Inspect columns (PK/FK), constraints, indexes, triggers, storage stats, auto-generated DDL, and create tables with an engine-aware visual designer.
- **PostgreSQL Admin Suite**: Roles & Users manager, Extensions installer/uninstaller, Maintenance runner (`VACUUM`, `ANALYZE`, `REINDEX`, `VACUUM FULL`), Databases manager, and native `pg_dump` backup GUI.
- **Keyboard-First UX**: `Ctrl/Cmd+K` Command Palette, Dark & Light themes, resizable split panes.

---

## Build from Source

### Prerequisites
- **Rust** 1.80+ ([rustup.rs](https://rustup.rs))
- **Node.js** 22+ & **pnpm**

**Windows** (install MSVC C++ Build Tools required for Rust's `link.exe`):
```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```
**macOS**:
```bash
xcode-select --install
```
**Linux (Ubuntu / Debian)**:
```bash
sudo apt-get update && sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev pkg-config build-essential
```

### Run & Bundle
```bash
git clone https://github.com/gauravmbjoshi/gjsql.git
cd gjsql
pnpm install
pnpm tauri dev      # Development mode with hot reload
pnpm tauri build    # Build native installer for your OS
```

### Run Headless / Browser Preview Mode
```bash
pnpm build
cargo run --bin pg-bridge
# Open http://127.0.0.1:4190
```

---

## Roadmap & Help Wanted

Contributions are very welcome! Check out [`CONTRIBUTING.md`](./CONTRIBUTING.md) for architecture details and a step-by-step guide to adding new SQL engines.

- [ ] Built-in SSH tunneling (`russh`)
- [ ] Additional SQL engines: **DuckDB**, **SQL Server**, **ClickHouse**
- [ ] Schema diff & migration generator
- [ ] `pg_restore` GUI & MySQL dump/import GUI
- [ ] Signed Windows/macOS builds & in-app auto-updater
- [ ] Streaming CSV/Parquet export for 1M+ rows

## Architecture

- `crates/pg-core` — Shared pure-Rust async database engine (`tokio-postgres`, `mysql_async`, bundled `rusqlite`, OS service discovery/control, catalog introspection, query & inline CRUD, monitoring, admin, CSV/JSON/`pg_dump` I/O).
- `src-tauri` — Native Tauri v2 desktop app invoking `pg-core` directly in-process.
- `crates/pg-bridge` — Optional lightweight Axum HTTP bridge exposing the same `pg-core` API for browser/headless testing.
- `src/` — React 19 + TypeScript + Tailwind CSS v4 + CodeMirror 6 + TanStack Virtual + Zustand frontend.

## License

MIT License — see [`LICENSE`](./LICENSE). Free to use, fork, modify, and share!
