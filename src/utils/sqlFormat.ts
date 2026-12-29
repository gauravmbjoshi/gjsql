import type { QueryColumn } from '../types/pg';

const KEYWORDS = [
  'SELECT',
  'FROM',
  'WHERE',
  'LEFT JOIN',
  'RIGHT JOIN',
  'INNER JOIN',
  'FULL OUTER JOIN',
  'CROSS JOIN',
  'JOIN',
  'ON',
  'GROUP BY',
  'ORDER BY',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION ALL',
  'UNION',
  'INSERT INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE FROM',
  'RETURNING',
  'WITH',
  'AND',
  'OR',
];

export function formatSql(sql: string): string {
  const normalized = sql.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  let formatted = normalized;
  for (const kw of KEYWORDS) {
    const regex = new RegExp(`\\b${kw}\\b`, 'gi');
    if (['AND', 'OR'].includes(kw)) {
      formatted = formatted.replace(regex, `\n  ${kw}`);
    } else if (kw === 'ON') {
      formatted = formatted.replace(regex, ` ON`);
    } else {
      formatted = formatted.replace(regex, `\n${kw}`);
    }
  }
  return formatted
    .replace(/^\n+/, '')
    .replace(/\n{2,}/g, '\n')
    .replace(/,\s*/g, ',\n  ')
    .trim();
}

export function exportAsCsv(columns: QueryColumn[], rows: (string | null)[][]): string {
  const esc = (v: string | null) => {
    if (v === null || v === undefined) return '';
    if (/[",\n\r]/.test(v)) {
      return `"${v.replace(/"/g, '""')}"`;
    }
    return v;
  };
  const header = columns.map((c) => esc(c.name)).join(',');
  const body = rows.map((row) => row.map(esc).join(',')).join('\n');
  return `${header}\n${body}`;
}

export function exportAsJson(columns: QueryColumn[], rows: (string | null)[][]): string {
  const objects = rows.map((row) => {
    const obj: Record<string, string | null> = {};
    columns.forEach((col, i) => {
      obj[col.name] = row[i] ?? null;
    });
    return obj;
  });
  return JSON.stringify(objects, null, 2);
}

export function exportAsSqlInserts(
  tableName: string,
  columns: QueryColumn[],
  rows: (string | null)[][]
): string {
  const colsSql = columns.map((c) => `"${c.name.replace(/"/g, '""')}"`).join(', ');
  return rows
    .map((row) => {
      const vals = row
        .map((v) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`))
        .join(', ');
      return `INSERT INTO ${tableName} (${colsSql}) VALUES (${vals});`;
    })
    .join('\n');
}

export function exportAsMarkdown(columns: QueryColumn[], rows: (string | null)[][]): string {
  const header = `| ${columns.map((c) => c.name).join(' | ')} |`;
  const sep = `| ${columns.map(() => '---').join(' | ')} |`;
  const body = rows
    .map((r) => `| ${r.map((v) => (v === null ? '*NULL*' : v.replace(/\|/g, '\\|'))).join(' | ')} |`)
    .join('\n');
  return `${header}\n${sep}\n${body}`;
}

export function triggerFileDownload(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatDuration(ms: number): string {
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${ms.toFixed(1)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(secs % 60)}s`;
}
