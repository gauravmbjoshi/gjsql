import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { DbEngine } from '../types/pg';

interface DraftCol {
  id: string;
  name: string;
  dataType: string;
  isPk: boolean;
  notNull: boolean;
  isUnique: boolean;
  defaultVal: string;
}

const ENGINE_TYPES: Record<DbEngine, string[]> = {
  postgres: [
    'SERIAL',
    'BIGSERIAL',
    'UUID',
    'INTEGER',
    'BIGINT',
    'TEXT',
    'VARCHAR(255)',
    'BOOLEAN',
    'NUMERIC(12,2)',
    'DOUBLE PRECISION',
    'JSONB',
    'TIMESTAMPTZ',
    'DATE',
    'TEXT[]',
  ],
  mysql: [
    'BIGINT AUTO_INCREMENT',
    'INT',
    'VARCHAR(255)',
    'TEXT',
    'BOOLEAN',
    'DECIMAL(12,2)',
    'DOUBLE',
    'JSON',
    'TIMESTAMP',
    'DATE',
  ],
  sqlite: [
    'INTEGER',
    'TEXT',
    'REAL',
    'BLOB',
    'NUMERIC',
    'BOOLEAN',
    'DATETIME',
  ],
};

function defaultColumnsForEngine(engine: DbEngine): DraftCol[] {
  if (engine === 'sqlite') {
    return [
      { id: '1', name: 'id', dataType: 'INTEGER', isPk: true, notNull: true, isUnique: false, defaultVal: '' },
      { id: '2', name: 'name', dataType: 'TEXT', isPk: false, notNull: true, isUnique: false, defaultVal: '' },
      { id: '3', name: 'created_at', dataType: 'DATETIME', isPk: false, notNull: true, isUnique: false, defaultVal: 'CURRENT_TIMESTAMP' },
    ];
  }
  if (engine === 'mysql') {
    return [
      { id: '1', name: 'id', dataType: 'BIGINT AUTO_INCREMENT', isPk: true, notNull: true, isUnique: false, defaultVal: '' },
      { id: '2', name: 'name', dataType: 'VARCHAR(255)', isPk: false, notNull: true, isUnique: false, defaultVal: '' },
      { id: '3', name: 'created_at', dataType: 'TIMESTAMP', isPk: false, notNull: true, isUnique: false, defaultVal: 'CURRENT_TIMESTAMP' },
    ];
  }
  return [
    { id: '1', name: 'id', dataType: 'BIGSERIAL', isPk: true, notNull: true, isUnique: false, defaultVal: '' },
    { id: '2', name: 'name', dataType: 'TEXT', isPk: false, notNull: true, isUnique: false, defaultVal: '' },
    { id: '3', name: 'created_at', dataType: 'TIMESTAMPTZ', isPk: false, notNull: true, isUnique: false, defaultVal: 'now()' },
  ];
}

export const CreateTableModal: React.FC = () => {
  const {
    showCreateTableModal,
    createTableSchema,
    closeCreateTableModal,
    connections,
    activeConnectionId,
    activeDatabase,
    schemas,
    refreshSchemas,
    pushToast,
  } = useAppStore();

  const activeEngine: DbEngine =
    connections.find((c) => c.id === activeConnectionId)?.engine ?? 'postgres';
  const availableTypes = ENGINE_TYPES[activeEngine];

  const [schema, setSchema] = useState(createTableSchema || 'public');
  const [tableName, setTableName] = useState('');
  const [columns, setColumns] = useState<DraftCol[]>(() => defaultColumnsForEngine(activeEngine));
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!showCreateTableModal) return;
    const defaultSchema =
      activeEngine === 'sqlite'
        ? 'main'
        : schemas.some((s) => s.name === createTableSchema)
          ? createTableSchema
          : (schemas[0]?.name ?? (activeEngine === 'mysql' ? activeDatabase || 'mysql' : 'public'));
    setSchema(defaultSchema);
    setColumns(defaultColumnsForEngine(activeEngine));
  }, [showCreateTableModal, createTableSchema, activeEngine]);

  const ddlPreview = useMemo(() => {
    const tbl = tableName.trim() || 'new_table';
    const quote = (ident: string) =>
      activeEngine === 'mysql' ? `\`${ident}\`` : `"${ident}"`;

    const colLines = columns
      .filter((c) => c.name.trim())
      .map((c) => {
        let s = `    ${quote(c.name.trim())} ${c.dataType}`;
        if (c.notNull && !c.isPk) s += ' NOT NULL';
        if (c.isUnique && !c.isPk) s += ' UNIQUE';
        if (c.defaultVal.trim()) s += ` DEFAULT ${c.defaultVal.trim()}`;
        return s;
      });
    const pks = columns.filter((c) => c.isPk && c.name.trim()).map((c) => quote(c.name.trim()));
    if (pks.length > 0) {
      colLines.push(`    PRIMARY KEY (${pks.join(', ')})`);
    }
    const qualifiedTable =
      activeEngine === 'sqlite' ? quote(tbl) : `${quote(schema)}.${quote(tbl)}`;
    return `CREATE TABLE ${qualifiedTable} (\n${colLines.join(',\n')}\n);`;
  }, [schema, tableName, columns, activeEngine]);

  if (!showCreateTableModal) return null;

  const handleCreate = async () => {
    if (!activeConnectionId || !activeDatabase || !tableName.trim()) {
      pushToast('error', 'Please enter a table name');
      return;
    }
    setSubmitting(true);
    try {
      await api.executeSql(activeConnectionId, activeDatabase, ddlPreview);
      const label = activeEngine === 'sqlite' ? tableName : `${schema}.${tableName}`;
      pushToast('success', `Created table ${label}`);
      await refreshSchemas();
      setTableName('');
      closeCreateTableModal();
    } catch (e) {
      pushToast('error', (e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11161f] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Visual Table Designer
          </h2>
          <button
            onClick={closeCreateTableModal}
            className="p-1 rounded text-slate-400 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[76vh] overflow-y-auto">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Schema</label>
              <select
                value={schema}
                disabled={activeEngine === 'sqlite'}
                onChange={(e) => setSchema(e.target.value)}
                className="w-full h-8 px-2.5 rounded text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                {schemas.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] text-slate-500 mb-1">Table Name</label>
              <input
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder="e.g. audit_logs"
                className="w-full h-8 px-2.5 rounded text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Columns
              </span>
              <button
                type="button"
                onClick={() =>
                  setColumns((prev) => [
                    ...prev,
                    {
                      id: String(Date.now()),
                      name: '',
                      dataType: 'TEXT',
                      isPk: false,
                      notNull: false,
                      isUnique: false,
                      defaultVal: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Add Column
              </button>
            </div>

            {columns.map((col, idx) => (
              <div key={col.id} className="grid grid-cols-12 gap-2 items-center">
                <input
                  value={col.name}
                  onChange={(e) =>
                    setColumns((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                    )
                  }
                  placeholder="column_name"
                  className="col-span-3 h-7 px-2 rounded text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
                <select
                  value={col.dataType}
                  onChange={(e) =>
                    setColumns((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, dataType: e.target.value } : c))
                    )
                  }
                  className="col-span-3 h-7 px-2 rounded text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                >
                  {availableTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <input
                  value={col.defaultVal}
                  onChange={(e) =>
                    setColumns((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, defaultVal: e.target.value } : c))
                    )
                  }
                  placeholder="Default"
                  className="col-span-2 h-7 px-2 rounded text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
                <div className="col-span-3 flex items-center gap-2 text-[11px] text-slate-400">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={col.isPk}
                      onChange={(e) =>
                        setColumns((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, isPk: e.target.checked } : c))
                        )
                      }
                    />
                    PK
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={col.notNull}
                      onChange={(e) =>
                        setColumns((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, notNull: e.target.checked } : c))
                        )
                      }
                    />
                    NN
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={col.isUnique}
                      onChange={(e) =>
                        setColumns((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, isUnique: e.target.checked } : c))
                        )
                      }
                    />
                    UQ
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setColumns((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 flex justify-center text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div>
            <div className="text-[11px] font-medium text-slate-500 mb-1">Live SQL Preview</div>
            <pre className="p-3 rounded-lg bg-slate-100 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-800 text-xs font-mono text-sky-400 whitespace-pre-wrap">
              {ddlPreview}
            </pre>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1117]">
          <button
            onClick={closeCreateTableModal}
            className="h-8 px-3 rounded text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => void handleCreate()}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 h-8 px-4 rounded text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer disabled:opacity-50"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create Table
          </button>
        </div>
      </div>
    </div>
  );
};
