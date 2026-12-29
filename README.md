# GJSQL — Fast Cross-Platform PostgreSQL Studio

A fast, modern desktop replacement for pgAdmin 4 built with **Tauri v2 (Rust backend)** and **React + TypeScript + Tailwind CSS**.

Instead of Electron + a local Python/Flask server, GJSQL speaks the PostgreSQL wire protocol directly from native async Rust (`tokio-postgres`) and renders a clean, lightweight UI inside your OS native webview (WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux).

## Features

- **Connection Manager**: Multiple servers & groups, `postgres://` URI parser, SSL (`disable` / `prefer` / `require`), color-coded environment badges (`LOCAL`, `DEV`, `STAGING`, `PROD`), Read-Only safety mode, live connection latency testing.
- **Fast Schema Explorer**: Batched `pg_catalog` introspection (instant load, client-side fuzzy filter) covering Databases, Schemas, Tables, Views, Materialized Views, Functions/Procedures, Sequences, and Custom Types/Enums.
- **SQL Query Workbench**: CodeMirror 6 PostgreSQL editor with live schema-aware table/column autocomplete, `Ctrl/Cmd+Enter` execution, mid-flight query cancellation (`CancelToken`), SQL formatter, error diagnostics with SQLSTATE/hint/position, and persistent query history.
- **60fps Virtualized Data Grid & Inline CRUD**: Smooth scrolling across tens of thousands of rows, click-to-sort, server-side `WHERE` filters, pagination, inline cell editing with dirty tracking & atomic transaction commits, side JSONB/Cell Inspector drawer, CSV/JSON/SQL/Markdown export, and CSV/JSON data importer.
- **Visual Query Plan (`EXPLAIN ANALYZE`)**: Interactive visual node tree with timing bars, Seq Scan warnings, estimate-vs-actual row drift alerts, buffer hit/read stats, and raw JSON toggle.
- **Table Structure & Visual Table Designer**: Inspect columns (PK/FK), constraints, indexes (with scan counts & sizes), triggers, storage stats, auto-generated `CREATE TABLE` DDL, plus a visual Create Table builder with live DDL preview.
- **Interactive ER Diagram (ERD)**: Auto-generated draggable table cards connected by SVG foreign-key curves with zoom controls.
- **Live Server Monitor**: Real-time KPI cards & SVG sparklines (connections, buffer cache hit ratio, transactions, DB size), live `pg_stat_activity` session manager with Cancel/Terminate actions, `pg_locks` viewer, and Table Storage & Bloat inspector with one-click `VACUUM ANALYZE`.
- **Database Administration**: Roles & Users manager, Extensions installer/uninstaller, Maintenance runner (`VACUUM`, `ANALYZE`, `REINDEX`, `VACUUM FULL`), Databases manager, and native `pg_dump` backup GUI.
- **Keyboard-First UX**: `Ctrl/Cmd + K` Command Palette to jump to any table, view, server, or tool instantly, plus Dark & Light themes.

## Architecture

- `crates/pg-core` — Shared pure-Rust async PostgreSQL engine (`tokio-postgres`, TLS, catalog introspection, query & inline CRUD engine, monitoring, admin, CSV/JSON/pg_dump I/O).
- `src-tauri` — Native Tauri v2 desktop application for Windows, macOS, and Linux invoking `pg-core` in-process.
- `crates/pg-bridge` — Optional lightweight Axum HTTP bridge exposing the exact same `pg-core` API for browser preview or remote/headless use.
- `src/` — React 19 + TypeScript + Tailwind CSS v4 + CodeMirror 6 + TanStack Virtual + Zustand frontend.

## Development & Building Installers

### Prerequisites
- Rust (1.80+)
- Node.js 22+ & `pnpm`
- Platform Tauri v2 prerequisites (Linux: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libssl-dev`, `librsvg2-dev`, `libayatana-appindicator3-dev`)

### Run Native Desktop App (Dev)
```bash
pnpm install
pnpm tauri dev
```

### Build Native Installers (Windows `.msi`/`.exe`, macOS `.dmg`, Linux `.AppImage`/`.deb`)
```bash
pnpm tauri build
```
A ready-to-use GitHub Actions workflow is included at `.github/workflows/release.yml` to build all three OS targets automatically on tagged releases.

### Run Headless / Browser Preview Mode
```bash
pnpm build
cargo run --bin pg-bridge
# Open http://127.0.0.1:4190
```
