# Contributing to GJSQL

Thank you for helping make **GJSQL** faster, cleaner, and more useful for developers on Windows, macOS, and Linux!

## Prerequisites

- **Rust** 1.80+ ([rustup.rs](https://rustup.rs))
- **Node.js** 22+ & **pnpm** (`corepack enable` or `npm i -g pnpm`)
- Platform-specific Tauri v2 build dependencies:

### Windows
Install the Visual Studio C++ Build Tools (required for Rust's MSVC `link.exe` linker):
```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```
Close and reopen PowerShell after installation finishes.

### macOS
```bash
xcode-select --install
```

### Linux (Ubuntu / Debian)
```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev pkg-config build-essential
```

## Local Development

```bash
git clone https://github.com/gauravmbjoshi/gjsql.git
cd gjsql
pnpm install
pnpm tauri dev        # Run the native desktop app with hot reload
```

### Run Tests & Checks
```bash
pnpm build                          # TypeScript typecheck + Vite build
cargo test --workspace              # Rust unit & integration tests (incl. SQLite end-to-end)
cargo check -p gjsql-desktop        # Verify Tauri desktop crate
```

### Headless / Browser Preview Mode (Optional)
Useful for UI testing without opening a desktop window:
```bash
pnpm build
cargo run --bin pg-bridge
# Open http://127.0.0.1:4190
```

## Architecture Overview

| Path | Responsibility |
|---|---|
| `crates/pg-core` | Shared pure-Rust async database engine (`tokio-postgres`, `mysql_async`, bundled `rusqlite`), OS service discovery & Start/Stop/Restart controls, catalog introspection, query execution, inline CRUD, monitoring, admin, and CSV/JSON/`pg_dump` I/O. |
| `src-tauri` | Native Tauri v2 desktop wrapper invoking `pg-core` directly in-process (zero local HTTP server or Python runtime). |
| `crates/pg-bridge` | Lightweight Axum HTTP bridge exposing the same `pg-core` API for browser/headless testing. |
| `src/` | React 19 + TypeScript + Tailwind CSS v4 + CodeMirror 6 + TanStack Virtual + Zustand frontend. |

## Adding a New Relational SQL Engine (e.g., DuckDB, SQL Server, ClickHouse)

GJSQL's core engine is designed so adding new SQL databases is straightforward:

1. **Add the Rust driver** to `crates/pg-core/Cargo.toml` (prefer pure-Rust or bundled drivers so installers stay self-contained).
2. **Add an enum variant** to `DbEngine` in `crates/pg-core/src/types.rs` (and update `DbEngine` in `src/types/pg.ts`).
3. **Create `crates/pg-core/src/<engine>_engine.rs`** following [`crates/pg-core/src/sqlite_engine.rs`](crates/pg-core/src/sqlite_engine.rs) or [`crates/pg-core/src/mysql_engine.rs`](crates/pg-core/src/mysql_engine.rs), implementing:
   - `test_connection`
   - `connect`
   - `list_schemas`
   - `get_table_detail`
   - `get_erd_graph`
   - `get_autocomplete`
   - `execute_sql`
   - `fetch_table_data`
   - `apply_table_edits`
   - `explain_sql`
4. **Route the new engine** in `crates/pg-core/src/lib.rs` (`PgForgeEngine`) and `parse_connection_uri` in `crates/pg-core/src/manager.rs`.
5. **Update UI selectors**:
   - `src/components/ConnectionModal.tsx` (engine picker + defaults)
   - `src/components/SidebarExplorer.tsx` (`ENGINE_BADGE`)
   - `src/components/QueryEditorTab.tsx` (CodeMirror dialect)
   - `src/components/CreateTableModal.tsx` (column types + identifier quoting)
6. **Add an integration test** in `crates/pg-core/src/lib.rs` and open a pull request!

## Code Style & Pull Requests

- Keep commits small, focused, and well-described.
- Make sure `pnpm build` and `cargo test --workspace` pass before opening a PR.
- Avoid introducing platform-specific shell assumptions without `#[cfg(target_os = "...")]` guards and input validation.
- Never commit credentials, local `.db` files, or personal connection profiles.
