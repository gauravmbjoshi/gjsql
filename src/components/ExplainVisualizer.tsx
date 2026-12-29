import React, { useState } from 'react';
import { AlertTriangle, Clock, Cpu, Database, Layers } from 'lucide-react';
import type { ExplainResult } from '../types/pg';

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  Alias?: string;
  'Startup Cost'?: number;
  'Total Cost'?: number;
  'Plan Rows'?: number;
  'Actual Rows'?: number;
  'Actual Total Time'?: number;
  'Actual Loops'?: number;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  Filter?: string;
  'Index Cond'?: string;
  'Join Type'?: string;
  'Hash Cond'?: string;
  Plans?: PlanNode[];
}

export const ExplainVisualizer: React.FC<{ explain: ExplainResult | null }> = ({ explain }) => {
  const [showRawJson, setShowRawJson] = useState(false);

  if (!explain) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-slate-500">
        Click <span className="font-semibold text-sky-400 mx-1">Explain Analyze</span> in the SQL
        toolbar to inspect the visual query plan.
      </div>
    );
  }

  const rootObj = Array.isArray(explain.planJson) ? explain.planJson[0] : explain.planJson;
  const rootPlan: PlanNode | undefined = (rootObj as { Plan?: PlanNode })?.Plan;
  const rootTime =
    rootPlan?.['Actual Total Time'] ?? explain.executionTimeMs ?? 1;

  return (
    <div className="h-full flex flex-col min-h-0 bg-white dark:bg-[#0b0e14]">
      {/* KPI Strip */}
      <div className="shrink-0 flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a]">
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-400" />
            <span className="text-slate-500">Execution:</span>
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {explain.executionTimeMs.toFixed(2)} ms
            </span>
          </div>
          {explain.planningTimeMs != null && (
            <div className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-violet-400" />
              <span className="text-slate-500">Planning:</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {explain.planningTimeMs.toFixed(2)} ms
              </span>
            </div>
          )}
          {explain.totalCost != null && (
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-slate-500">Total Cost:</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {explain.totalCost.toFixed(1)}
              </span>
            </div>
          )}
        </div>

        <button
          onClick={() => setShowRawJson((v) => !v)}
          className="h-6.5 px-2.5 rounded text-[11px] font-medium border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          {showRawJson ? 'Visual Tree' : 'Raw JSON'}
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-auto p-4">
        {showRawJson ? (
          <pre className="text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
            {JSON.stringify(explain.planJson, null, 2)}
          </pre>
        ) : rootPlan ? (
          <PlanNodeCard node={rootPlan} totalTime={Math.max(rootTime, 0.01)} depth={0} />
        ) : (
          <div className="text-xs text-slate-500">Unable to parse plan tree.</div>
        )}
      </div>
    </div>
  );
};

const PlanNodeCard: React.FC<{ node: PlanNode; totalTime: number; depth: number }> = ({
  node,
  totalTime,
  depth,
}) => {
  const loops = node['Actual Loops'] ?? 1;
  const actualTime = (node['Actual Total Time'] ?? 0) * loops;
  const pct = Math.min(100, Math.max(0, (actualTime / totalTime) * 100));
  const isSeqScan = node['Node Type'] === 'Seq Scan';
  const estRows = node['Plan Rows'] ?? 0;
  const actRows = node['Actual Rows'];
  const rowDrift =
    actRows !== undefined && estRows > 0
      ? Math.max(actRows / estRows, estRows / Math.max(actRows, 1))
      : 1;
  const isHotspot = pct >= 40 || (isSeqScan && (actRows ?? 0) > 500);

  return (
    <div className={depth > 0 ? 'ml-6 mt-2.5 pl-3 border-l-2 border-slate-700/60' : ''}>
      <div
        className={`rounded-lg border p-3 transition-colors ${
          isHotspot
            ? 'border-amber-500/50 bg-amber-500/5'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#11161f]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-xs text-slate-900 dark:text-slate-100">
              {node['Node Type']}
            </span>
            {node['Relation Name'] && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono bg-sky-500/15 text-sky-400">
                <Database className="w-3 h-3" />
                {node['Relation Name']}
                {node.Alias && node.Alias !== node['Relation Name'] ? ` (${node.Alias})` : ''}
              </span>
            )}
            {node['Index Name'] && (
              <span className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-emerald-500/15 text-emerald-400">
                idx: {node['Index Name']}
              </span>
            )}
            {isSeqScan && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/20 text-amber-400">
                <AlertTriangle className="w-3 h-3" />
                Seq Scan
              </span>
            )}
            {rowDrift > 10 && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-rose-500/20 text-rose-400">
                Est. drift {rowDrift.toFixed(0)}x
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] font-mono">
            {node['Actual Total Time'] !== undefined && (
              <span className={pct > 45 ? 'text-amber-400 font-semibold' : 'text-slate-400'}>
                {actualTime.toFixed(2)} ms ({pct.toFixed(0)}%)
              </span>
            )}
            <span className="text-slate-500">
              rows: {actRows !== undefined ? `${actRows.toLocaleString()} (est ${estRows.toLocaleString()})` : estRows.toLocaleString()}
            </span>
            {node['Total Cost'] !== undefined && (
              <span className="text-slate-500">cost: {node['Total Cost'].toFixed(1)}</span>
            )}
          </div>
        </div>

        {/* Percentage Time Bar */}
        {node['Actual Total Time'] !== undefined && (
          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              style={{ width: `${Math.max(2, pct)}%` }}
              className={`h-full rounded-full ${
                pct > 60 ? 'bg-rose-500' : pct > 30 ? 'bg-amber-400' : 'bg-sky-500'
              }`}
            />
          </div>
        )}

        {/* Filter / Index Cond / Buffers */}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          {node['Index Cond'] && <span>Index Cond: {node['Index Cond']}</span>}
          {node['Hash Cond'] && <span>Hash Cond: {node['Hash Cond']}</span>}
          {node.Filter && <span>Filter: {node.Filter}</span>}
          {(node['Shared Hit Blocks'] !== undefined || node['Shared Read Blocks'] !== undefined) && (
            <span>
              Buffers: hit={node['Shared Hit Blocks'] ?? 0}, read={node['Shared Read Blocks'] ?? 0}
            </span>
          )}
        </div>
      </div>

      {node.Plans?.map((child, idx) => (
        <PlanNodeCard key={idx} node={child} totalTime={totalTime} depth={depth + 1} />
      ))}
    </div>
  );
};
