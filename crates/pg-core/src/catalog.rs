use crate::error::{PgForgeError, PgResult};
use crate::manager::{quote_ident, ConnectionManager};
use crate::types::{
    AutocompleteSchema, ColumnDetail, ConstraintDetail, CustomTypeSummary, DatabaseInfo,
    ErdColumn, ErdGraph, ErdRelation, ErdTable, FunctionSummary, IndexDetail, SchemaOverview,
    SequenceSummary, TableDetail, TableStats, TableSummary, TriggerDetail, ViewSummary,
};
use std::collections::HashMap;
use tokio_postgres::Client;

pub async fn list_databases(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
) -> PgResult<Vec<DatabaseInfo>> {
    let active = mgr.get_client(connection_id, database).await?;
    mgr.fetch_databases_internal(&active.client).await
}

pub async fn list_schemas_overview(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    include_system: bool,
) -> PgResult<Vec<SchemaOverview>> {
    let active = mgr.get_client(connection_id, database).await?;
    let client = &active.client;

    let schema_filter = if include_system {
        "nspname NOT LIKE 'pg_temp_%' AND nspname NOT LIKE 'pg_toast%'"
    } else {
        "nspname NOT IN ('pg_catalog', 'information_schema') AND nspname NOT LIKE 'pg_temp_%' AND nspname NOT LIKE 'pg_toast%'"
    };

    let schema_rows = client
        .query(
            &format!(
                r#"
                SELECT nspname, pg_catalog.pg_get_userbyid(nspowner) AS owner
                FROM pg_catalog.pg_namespace
                WHERE {schema_filter}
                ORDER BY CASE WHEN nspname = 'public' THEN 0 ELSE 1 END, nspname
                "#
            ),
            &[],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let mut schema_map: HashMap<String, SchemaOverview> = HashMap::new();
    let mut schema_order: Vec<String> = Vec::new();
    for r in schema_rows {
        let name: String = r.get(0);
        let owner: String = r.get(1);
        schema_order.push(name.clone());
        schema_map.insert(
            name.clone(),
            SchemaOverview {
                name,
                owner,
                tables: Vec::new(),
                views: Vec::new(),
                materialized_views: Vec::new(),
                functions: Vec::new(),
                sequences: Vec::new(),
                custom_types: Vec::new(),
            },
        );
    }

    // 1. Tables in one fast catalog query
    let table_rows = client
        .query(
            &format!(
                r#"
                SELECT
                    n.nspname,
                    c.relname,
                    pg_catalog.pg_get_userbyid(c.relowner) AS owner,
                    CASE WHEN c.reltuples < 0 THEN 0::bigint ELSE c.reltuples::bigint END AS row_est,
                    pg_catalog.pg_size_pretty(pg_catalog.pg_total_relation_size(c.oid)) AS total_size,
                    pg_catalog.pg_total_relation_size(c.oid)::bigint AS total_size_bytes,
                    pg_catalog.obj_description(c.oid, 'pg_class') AS comment,
                    EXISTS (
                        SELECT 1 FROM pg_catalog.pg_index i
                        WHERE i.indrelid = c.oid AND i.indisprimary
                    ) AS has_pk
                FROM pg_catalog.pg_class c
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                WHERE c.relkind IN ('r', 'p') AND {schema_filter}
                ORDER BY n.nspname, c.relname
                "#
            ),
            &[],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    for r in table_rows {
        let schema: String = r.get(0);
        if let Some(s) = schema_map.get_mut(&schema) {
            s.tables.push(TableSummary {
                schema,
                name: r.get(1),
                owner: r.get(2),
                row_estimate: r.get(3),
                total_size: r.get(4),
                total_size_bytes: r.get(5),
                comment: r.get(6),
                has_primary_key: r.get(7),
            });
        }
    }

    // 2. Views & Materialized Views
    let view_rows = client
        .query(
            &format!(
                r#"
                SELECT
                    n.nspname,
                    c.relname,
                    pg_catalog.pg_get_userbyid(c.relowner) AS owner,
                    (c.relkind = 'm') AS is_mat,
                    pg_catalog.pg_get_viewdef(c.oid, true) AS definition
                FROM pg_catalog.pg_class c
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                WHERE c.relkind IN ('v', 'm') AND {schema_filter}
                ORDER BY n.nspname, c.relname
                "#
            ),
            &[],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    for r in view_rows {
        let schema: String = r.get(0);
        let is_mat: bool = r.get(3);
        let v = ViewSummary {
            schema: schema.clone(),
            name: r.get(1),
            owner: r.get(2),
            is_materialized: is_mat,
            definition: r.get(4),
        };
        if let Some(s) = schema_map.get_mut(&schema) {
            if is_mat {
                s.materialized_views.push(v);
            } else {
                s.views.push(v);
            }
        }
    }

    // 3. Functions & Procedures
    let func_rows = client
        .query(
            &format!(
                r#"
                SELECT
                    p.oid,
                    n.nspname,
                    p.proname,
                    pg_catalog.pg_get_function_identity_arguments(p.oid) AS args,
                    pg_catalog.pg_get_function_result(p.oid) AS ret,
                    l.lanname,
                    CASE p.prokind
                        WHEN 'p' THEN 'procedure'
                        WHEN 'a' THEN 'aggregate'
                        WHEN 'w' THEN 'window'
                        ELSE 'function'
                    END AS kind,
                    CASE WHEN p.prokind IN ('f', 'p') THEN pg_catalog.pg_get_functiondef(p.oid) ELSE NULL END AS def
                FROM pg_catalog.pg_proc p
                JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
                JOIN pg_catalog.pg_language l ON l.oid = p.prolang
                WHERE {schema_filter}
                ORDER BY n.nspname, p.proname
                LIMIT 500
                "#
            ),
            &[],
        )
        .await
        .unwrap_or_default();

    for r in func_rows {
        let schema: String = r.get(1);
        if let Some(s) = schema_map.get_mut(&schema) {
            s.functions.push(FunctionSummary {
                oid: r.get(0),
                schema,
                name: r.get(2),
                arguments: r.get(3),
                return_type: r.get::<_, Option<String>>(4).unwrap_or_default(),
                language: r.get(5),
                kind: r.get(6),
                definition: r.get(7),
            });
        }
    }

    // 4. Sequences
    let seq_rows = client
        .query(
            &format!(
                r#"
                SELECT
                    schemaname,
                    sequencename,
                    data_type::text,
                    start_value,
                    min_value,
                    max_value,
                    increment_by,
                    last_value
                FROM pg_catalog.pg_sequences
                WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
                ORDER BY schemaname, sequencename
                "#
            ),
            &[],
        )
        .await
        .unwrap_or_default();

    for r in seq_rows {
        let schema: String = r.get(0);
        if let Some(s) = schema_map.get_mut(&schema) {
            s.sequences.push(SequenceSummary {
                schema,
                name: r.get(1),
                data_type: r.get(2),
                start_value: r.get(3),
                min_value: r.get(4),
                max_value: r.get(5),
                increment_by: r.get(6),
                last_value: r.get(7),
            });
        }
    }

    // 5. Custom Types / Enums
    let type_rows = client
        .query(
            &format!(
                r#"
                SELECT
                    n.nspname,
                    t.typname,
                    CASE t.typtype
                        WHEN 'e' THEN 'enum'
                        WHEN 'd' THEN 'domain'
                        WHEN 'c' THEN 'composite'
                        WHEN 'r' THEN 'range'
                        ELSE 'other'
                    END AS kind,
                    COALESCE(
                        ARRAY(
                            SELECT e.enumlabel
                            FROM pg_catalog.pg_enum e
                            WHERE e.enumtypid = t.oid
                            ORDER BY e.enumsortorder
                        ),
                        ARRAY[]::text[]
                    ) AS enum_vals
                FROM pg_catalog.pg_type t
                JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
                LEFT JOIN pg_catalog.pg_class c ON c.oid = t.typrelid
                WHERE t.typtype IN ('e', 'd', 'r', 'c')
                  AND (c.relkind IS NULL OR c.relkind = 'c')
                  AND {schema_filter}
                ORDER BY n.nspname, t.typname
                "#
            ),
            &[],
        )
        .await
        .unwrap_or_default();

    for r in type_rows {
        let schema: String = r.get(0);
        if let Some(s) = schema_map.get_mut(&schema) {
            s.custom_types.push(CustomTypeSummary {
                schema,
                name: r.get(1),
                kind: r.get(2),
                values: r.get(3),
            });
        }
    }

    Ok(schema_order
        .into_iter()
        .filter_map(|name| schema_map.remove(&name))
        .collect())
}

pub async fn fetch_table_columns(
    client: &Client,
    schema: &str,
    table: &str,
) -> PgResult<Vec<ColumnDetail>> {
    let rows = client
        .query(
            r#"
            WITH pk_cols AS (
                SELECT a.attnum
                FROM pg_catalog.pg_index i
                JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
                JOIN pg_catalog.pg_class c ON c.oid = i.indrelid
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                WHERE i.indisprimary AND n.nspname = $1 AND c.relname = $2
            ),
            fk_cols AS (
                SELECT
                    con.conkey[1] AS attnum,
                    fn.nspname || '.' || fc.relname || '(' || fa.attname || ')' AS target
                FROM pg_catalog.pg_constraint con
                JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_catalog.pg_class fc ON fc.oid = con.confrelid
                JOIN pg_catalog.pg_namespace fn ON fn.oid = fc.relnamespace
                JOIN pg_catalog.pg_attribute fa ON fa.attrelid = fc.oid AND fa.attnum = con.confkey[1]
                WHERE con.contype = 'f' AND n.nspname = $1 AND c.relname = $2
            )
            SELECT
                a.attname,
                a.attnum::int,
                pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
                t.typname AS udt_name,
                NOT a.attnotnull AS is_nullable,
                pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS default_value,
                (pk.attnum IS NOT NULL) AS is_pk,
                (fk.attnum IS NOT NULL) AS is_fk,
                fk.target AS fk_target,
                pg_catalog.col_description(c.oid, a.attnum) AS comment,
                CASE WHEN a.atttypmod > 4 AND t.typname IN ('varchar', 'bpchar') THEN (a.atttypmod - 4)::int ELSE NULL END AS max_len
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
            LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
            LEFT JOIN pk_cols pk ON pk.attnum = a.attnum
            LEFT JOIN fk_cols fk ON fk.attnum = a.attnum
            WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
            ORDER BY a.attnum
            "#,
            &[&schema, &table],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    Ok(rows
        .into_iter()
        .map(|r| ColumnDetail {
            name: r.get(0),
            ordinal_position: r.get(1),
            data_type: r.get(2),
            udt_name: r.get(3),
            is_nullable: r.get(4),
            default_value: r.get(5),
            is_primary_key: r.get(6),
            is_foreign_key: r.get(7),
            fk_target: r.get(8),
            comment: r.get(9),
            max_length: r.get(10),
        })
        .collect())
}

pub async fn get_table_detail(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    schema: &str,
    table: &str,
) -> PgResult<TableDetail> {
    let active = mgr.get_client(connection_id, database).await?;
    let client = &active.client;

    let columns = fetch_table_columns(client, schema, table).await?;

    let meta_row = client
        .query_one(
            r#"
            SELECT
                pg_catalog.pg_get_userbyid(c.relowner) AS owner,
                pg_catalog.obj_description(c.oid, 'pg_class') AS comment,
                CASE WHEN c.reltuples < 0 THEN 0::bigint ELSE c.reltuples::bigint END AS row_est,
                COALESCE(st.n_live_tup, 0)::bigint,
                COALESCE(st.n_dead_tup, 0)::bigint,
                pg_catalog.pg_size_pretty(pg_catalog.pg_table_size(c.oid)) AS table_size,
                pg_catalog.pg_size_pretty(pg_catalog.pg_indexes_size(c.oid)) AS index_size,
                pg_catalog.pg_size_pretty(COALESCE(pg_catalog.pg_total_relation_size(c.reltoastrelid), 0)) AS toast_size,
                pg_catalog.pg_size_pretty(pg_catalog.pg_total_relation_size(c.oid)) AS total_size,
                COALESCE(st.seq_scan, 0)::bigint,
                COALESCE(st.idx_scan, 0)::bigint,
                st.last_vacuum::text,
                st.last_autovacuum::text,
                st.last_analyze::text
            FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_catalog.pg_stat_user_tables st ON st.relid = c.oid
            WHERE n.nspname = $1 AND c.relname = $2
            "#,
            &[&schema, &table],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let owner: String = meta_row.get(0);
    let comment: Option<String> = meta_row.get(1);
    let stats = TableStats {
        row_estimate: meta_row.get(2),
        live_tuples: meta_row.get(3),
        dead_tuples: meta_row.get(4),
        table_size: meta_row.get(5),
        index_size: meta_row.get(6),
        toast_size: meta_row.get(7),
        total_size: meta_row.get(8),
        seq_scans: meta_row.get(9),
        idx_scans: meta_row.get(10),
        last_vacuum: meta_row.get(11),
        last_autovacuum: meta_row.get(12),
        last_analyze: meta_row.get(13),
    };

    // Constraints
    let con_rows = client
        .query(
            r#"
            SELECT
                con.conname,
                CASE con.contype
                    WHEN 'p' THEN 'PRIMARY KEY'
                    WHEN 'f' THEN 'FOREIGN KEY'
                    WHEN 'u' THEN 'UNIQUE'
                    WHEN 'c' THEN 'CHECK'
                    WHEN 'x' THEN 'EXCLUDE'
                    ELSE con.contype::text
                END AS ctype,
                pg_catalog.pg_get_constraintdef(con.oid, true) AS definition,
                COALESCE(
                    ARRAY(
                        SELECT a.attname
                        FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                        JOIN pg_catalog.pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
                        ORDER BY k.ord
                    ),
                    ARRAY[]::text[]
                ) AS cols
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = $1 AND c.relname = $2
            ORDER BY con.contype, con.conname
            "#,
            &[&schema, &table],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let constraints: Vec<ConstraintDetail> = con_rows
        .into_iter()
        .map(|r| ConstraintDetail {
            name: r.get(0),
            constraint_type: r.get(1),
            definition: r.get(2),
            columns: r.get(3),
        })
        .collect();

    // Indexes
    let idx_rows = client
        .query(
            r#"
            SELECT
                ic.relname AS index_name,
                am.amname AS method,
                i.indisunique,
                i.indisprimary,
                i.indisvalid,
                pg_catalog.pg_size_pretty(pg_catalog.pg_relation_size(ic.oid)) AS size_pretty,
                COALESCE(st.idx_scan, 0)::bigint AS scans,
                pg_catalog.pg_get_indexdef(ic.oid) AS definition
            FROM pg_catalog.pg_index i
            JOIN pg_catalog.pg_class c ON c.oid = i.indrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
            JOIN pg_catalog.pg_am am ON am.oid = ic.relam
            LEFT JOIN pg_catalog.pg_stat_user_indexes st ON st.indexrelid = ic.oid
            WHERE n.nspname = $1 AND c.relname = $2
            ORDER BY i.indisprimary DESC, ic.relname
            "#,
            &[&schema, &table],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let indexes: Vec<IndexDetail> = idx_rows
        .into_iter()
        .map(|r| IndexDetail {
            name: r.get(0),
            method: r.get(1),
            is_unique: r.get(2),
            is_primary: r.get(3),
            is_valid: r.get(4),
            size_pretty: r.get(5),
            scans: r.get(6),
            definition: r.get(7),
        })
        .collect();

    // Triggers
    let trig_rows = client
        .query(
            r#"
            SELECT
                t.tgname,
                CASE
                    WHEN (t.tgtype & 2) != 0 THEN 'BEFORE'
                    WHEN (t.tgtype & 64) != 0 THEN 'INSTEAD OF'
                    ELSE 'AFTER'
                END AS timing,
                array_to_string(
                    ARRAY_REMOVE(ARRAY[
                        CASE WHEN (t.tgtype & 4) != 0 THEN 'INSERT' END,
                        CASE WHEN (t.tgtype & 8) != 0 THEN 'DELETE' END,
                        CASE WHEN (t.tgtype & 16) != 0 THEN 'UPDATE' END,
                        CASE WHEN (t.tgtype & 32) != 0 THEN 'TRUNCATE' END
                    ], NULL),
                    ' OR '
                ) AS events,
                t.tgenabled != 'D' AS enabled,
                pg_catalog.pg_get_triggerdef(t.oid, true) AS definition
            FROM pg_catalog.pg_trigger t
            JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = $1 AND c.relname = $2 AND NOT t.tgisinternal
            ORDER BY t.tgname
            "#,
            &[&schema, &table],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let triggers: Vec<TriggerDetail> = trig_rows
        .into_iter()
        .map(|r| TriggerDetail {
            name: r.get(0),
            timing: r.get(1),
            events: r.get(2),
            enabled: r.get(3),
            definition: r.get(4),
        })
        .collect();

    let ddl = build_table_ddl(schema, table, &columns, &constraints, &indexes, &triggers, &comment);

    Ok(TableDetail {
        schema: schema.to_string(),
        name: table.to_string(),
        owner,
        comment,
        columns,
        constraints,
        indexes,
        triggers,
        stats,
        ddl,
    })
}

fn build_table_ddl(
    schema: &str,
    table: &str,
    columns: &[ColumnDetail],
    constraints: &[ConstraintDetail],
    indexes: &[IndexDetail],
    triggers: &[TriggerDetail],
    comment: &Option<String>,
) -> String {
    let mut lines: Vec<String> = Vec::new();
    let qualified = format!("{}.{}", quote_ident(schema), quote_ident(table));
    lines.push(format!("CREATE TABLE {qualified} ("));

    let mut body_items: Vec<String> = Vec::new();
    for col in columns {
        let mut def = format!("    {} {}", quote_ident(&col.name), col.data_type);
        if !col.is_nullable {
            def.push_str(" NOT NULL");
        }
        if let Some(d) = &col.default_value {
            def.push_str(&format!(" DEFAULT {d}"));
        }
        body_items.push(def);
    }

    for con in constraints {
        body_items.push(format!(
            "    CONSTRAINT {} {}",
            quote_ident(&con.name),
            con.definition
        ));
    }

    lines.push(body_items.join(",\n"));
    lines.push(");".to_string());

    for idx in indexes {
        if !idx.is_primary {
            lines.push(String::new());
            lines.push(format!("{};", idx.definition));
        }
    }

    for trig in triggers {
        lines.push(String::new());
        lines.push(format!("{};", trig.definition));
    }

    if let Some(cmt) = comment {
        lines.push(String::new());
        lines.push(format!(
            "COMMENT ON TABLE {qualified} IS '{}';",
            cmt.replace('\'', "''")
        ));
    }

    lines.join("\n")
}

pub async fn get_erd_graph(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    schema_filter: Option<&str>,
) -> PgResult<ErdGraph> {
    let active = mgr.get_client(connection_id, database).await?;
    let client = &active.client;

    let col_rows = client
        .query(
            r#"
            WITH pk_set AS (
                SELECT i.indrelid, unnest(i.indkey) AS attnum
                FROM pg_catalog.pg_index i
                WHERE i.indisprimary
            ),
            fk_set AS (
                SELECT con.conrelid, unnest(con.conkey) AS attnum
                FROM pg_catalog.pg_constraint con
                WHERE con.contype = 'f'
            )
            SELECT
                n.nspname,
                c.relname,
                a.attname,
                pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
                EXISTS(SELECT 1 FROM pk_set p WHERE p.indrelid = c.oid AND p.attnum = a.attnum) AS is_pk,
                EXISTS(SELECT 1 FROM fk_set f WHERE f.conrelid = c.oid AND f.attnum = a.attnum) AS is_fk,
                NOT a.attnotnull AS is_nullable
            FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
            WHERE c.relkind IN ('r', 'p')
              AND a.attnum > 0 AND NOT a.attisdropped
              AND n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname NOT LIKE 'pg_temp_%'
              AND ($1::text IS NULL OR n.nspname = $1)
            ORDER BY n.nspname, c.relname, a.attnum
            "#,
            &[&schema_filter],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let mut tables_map: HashMap<(String, String), ErdTable> = HashMap::new();
    let mut order: Vec<(String, String)> = Vec::new();
    for r in col_rows {
        let schema: String = r.get(0);
        let name: String = r.get(1);
        let key = (schema.clone(), name.clone());
        if !tables_map.contains_key(&key) {
            order.push(key.clone());
            tables_map.insert(
                key.clone(),
                ErdTable {
                    schema,
                    name,
                    columns: Vec::new(),
                },
            );
        }
        if let Some(t) = tables_map.get_mut(&key) {
            t.columns.push(ErdColumn {
                name: r.get(2),
                data_type: r.get(3),
                is_primary_key: r.get(4),
                is_foreign_key: r.get(5),
                is_nullable: r.get(6),
            });
        }
    }

    let rel_rows = client
        .query(
            r#"
            SELECT
                con.conname,
                sn.nspname AS src_schema,
                sc.relname AS src_table,
                sa.attname AS src_col,
                tn.nspname AS tgt_schema,
                tc.relname AS tgt_table,
                ta.attname AS tgt_col
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class sc ON sc.oid = con.conrelid
            JOIN pg_catalog.pg_namespace sn ON sn.oid = sc.relnamespace
            JOIN pg_catalog.pg_attribute sa ON sa.attrelid = sc.oid AND sa.attnum = con.conkey[1]
            JOIN pg_catalog.pg_class tc ON tc.oid = con.confrelid
            JOIN pg_catalog.pg_namespace tn ON tn.oid = tc.relnamespace
            JOIN pg_catalog.pg_attribute ta ON ta.attrelid = tc.oid AND ta.attnum = con.confkey[1]
            WHERE con.contype = 'f'
              AND sn.nspname NOT IN ('pg_catalog', 'information_schema')
              AND ($1::text IS NULL OR sn.nspname = $1 OR tn.nspname = $1)
            ORDER BY con.conname
            "#,
            &[&schema_filter],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let relations: Vec<ErdRelation> = rel_rows
        .into_iter()
        .map(|r| ErdRelation {
            constraint_name: r.get(0),
            source_schema: r.get(1),
            source_table: r.get(2),
            source_column: r.get(3),
            target_schema: r.get(4),
            target_table: r.get(5),
            target_column: r.get(6),
        })
        .collect();

    let tables = order
        .into_iter()
        .filter_map(|k| tables_map.remove(&k))
        .collect();

    Ok(ErdGraph { tables, relations })
}

pub async fn get_autocomplete_schema(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
) -> PgResult<AutocompleteSchema> {
    let active = mgr.get_client(connection_id, database).await?;
    let rows = active
        .client
        .query(
            r#"
            SELECT n.nspname, c.relname, a.attname
            FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
            WHERE c.relkind IN ('r', 'p', 'v', 'm')
              AND a.attnum > 0 AND NOT a.attisdropped
              AND n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname NOT LIKE 'pg_temp_%'
            ORDER BY n.nspname, c.relname, a.attnum
            "#,
            &[],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let mut schemas_set: Vec<String> = Vec::new();
    let mut tables: HashMap<String, Vec<String>> = HashMap::new();

    for r in rows {
        let schema: String = r.get(0);
        let table: String = r.get(1);
        let col: String = r.get(2);

        if !schemas_set.contains(&schema) {
            schemas_set.push(schema.clone());
        }
        let fq = format!("{schema}.{table}");
        tables.entry(fq).or_default().push(col.clone());
        if schema == "public" {
            tables.entry(table).or_default().push(col);
        }
    }

    Ok(AutocompleteSchema {
        schemas: schemas_set,
        tables,
    })
}
