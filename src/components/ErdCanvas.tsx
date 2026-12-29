import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Link2, Loader2, Maximize2, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { ErdGraph } from '../types/pg';

interface ErdCanvasProps {
  connectionId: string;
  database: string;
}

const CARD_W = 240;
const ROW_H = 24;
const HEADER_H = 34;

export const ErdCanvas: React.FC<ErdCanvasProps> = ({ connectionId, database }) => {
  const { openTab, pushToast } = useAppStore();
  const [graph, setGraph] = useState<ErdGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState<{
    key: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const g = await api.getErdGraph(connectionId, database, null);
      setGraph(g);
      const nextPos: Record<string, { x: number; y: number }> = {};
      const colsPerRow = Math.max(2, Math.ceil(Math.sqrt(g.tables.length)));
      g.tables.forEach((t, idx) => {
        const key = `${t.schema}.${t.name}`;
        const col = idx % colsPerRow;
        const row = Math.floor(idx / colsPerRow);
        nextPos[key] = {
          x: 60 + col * 320,
          y: 60 + row * 290,
        };
      });
      setPositions(nextPos);
    } catch (e) {
      pushToast('error', (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [connectionId, database, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    const dx = (e.clientX - dragging.startX) / zoom;
    const dy = (e.clientY - dragging.startY) / zoom;
    setPositions((prev) => ({
      ...prev,
      [dragging.key]: {
        x: Math.max(10, dragging.origX + dx),
        y: Math.max(10, dragging.origY + dy),
      },
    }));
  };

  if (loading && !graph) {
    return (
      <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
        Generating ER Diagram...
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0 bg-slate-100 dark:bg-[#090c11]">
      <div className="h-9 shrink-0 flex items-center justify-between px-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f131a]">
        <div className="text-xs text-slate-600 dark:text-slate-300 font-medium">
          Interactive Entity-Relationship Diagram ·{' '}
          <span className="font-mono text-sky-400">
            {graph?.tables.length ?? 0} tables, {graph?.relations.length ?? 0} foreign keys
          </span>
          <span className="text-slate-500 ml-2 hidden sm:inline">
            (Drag cards to arrange · Double-click header to browse data)
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}
            className="h-7 w-7 flex items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-slate-400 w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}
            className="h-7 w-7 flex items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setZoom(1)}
            title="Reset Zoom"
            className="h-7 w-7 flex items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void load()}
            title="Reload ERD"
            className="h-7 w-7 flex items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        className="flex-1 overflow-auto relative select-none"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(148,163,184,0.16) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
        onMouseMove={onMouseMove}
        onMouseUp={() => setDragging(null)}
        onMouseLeave={() => setDragging(null)}
      >
        <div
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: 'top left',
            width: 2400,
            height: 1800,
            position: 'relative',
          }}
        >
          {/* SVG Foreign Key Edges */}
          <svg
            width={2400}
            height={1800}
            className="absolute inset-0 pointer-events-none"
          >
            <defs>
              <marker
                id="fk-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
              </marker>
            </defs>
            {graph?.relations.map((rel) => {
              const srcKey = `${rel.sourceSchema}.${rel.sourceTable}`;
              const tgtKey = `${rel.targetSchema}.${rel.targetTable}`;
              const srcPos = positions[srcKey];
              const tgtPos = positions[tgtKey];
              if (!srcPos || !tgtPos) return null;

              const srcTbl = graph.tables.find((t) => `${t.schema}.${t.name}` === srcKey);
              const tgtTbl = graph.tables.find((t) => `${t.schema}.${t.name}` === tgtKey);
              const srcIdx = Math.max(
                0,
                srcTbl?.columns.findIndex((c) => c.name === rel.sourceColumn) ?? 0
              );
              const tgtIdx = Math.max(
                0,
                tgtTbl?.columns.findIndex((c) => c.name === rel.targetColumn) ?? 0
              );

              const srcRight = srcPos.x + CARD_W < tgtPos.x;
              const x1 = srcRight ? srcPos.x + CARD_W : srcPos.x;
              const y1 = srcPos.y + HEADER_H + srcIdx * ROW_H + ROW_H / 2;
              const x2 = srcRight ? tgtPos.x : tgtPos.x + CARD_W;
              const y2 = tgtPos.y + HEADER_H + tgtIdx * ROW_H + ROW_H / 2;
              const midX = (x1 + x2) / 2;

              return (
                <g key={`${rel.constraintName}-${srcKey}-${tgtKey}`}>
                  <path
                    d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke="#38bdf8"
                    strokeOpacity={0.75}
                    strokeWidth={1.75}
                    markerEnd="url(#fk-arrow)"
                  />
                  <circle cx={x1} cy={y1} r={3.5} fill="#a78bfa" />
                </g>
              );
            })}
          </svg>

          {/* Draggable Table Cards */}
          {graph?.tables.map((tbl) => {
            const key = `${tbl.schema}.${tbl.name}`;
            const pos = positions[key] ?? { x: 40, y: 40 };
            return (
              <div
                key={key}
                style={{
                  position: 'absolute',
                  left: pos.x,
                  top: pos.y,
                  width: CARD_W,
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700/90 bg-white dark:bg-[#11161f] shadow-lg overflow-hidden"
              >
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setDragging({
                      key,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: pos.x,
                      origY: pos.y,
                    });
                  }}
                  onDoubleClick={() =>
                    openTab({
                      type: 'table-data',
                      title: tbl.name,
                      connectionId,
                      database,
                      schema: tbl.schema,
                      table: tbl.name,
                    })
                  }
                  style={{ height: HEADER_H }}
                  className="px-3 flex items-center justify-between bg-slate-100 dark:bg-[#171e2b] border-b border-slate-200 dark:border-slate-700/80 cursor-grab active:cursor-grabbing"
                >
                  <span className="font-mono font-semibold text-xs text-slate-900 dark:text-sky-300 truncate">
                    {tbl.name}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">{tbl.schema}</span>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {tbl.columns.map((col) => (
                    <div
                      key={col.name}
                      style={{ height: ROW_H }}
                      className="px-2.5 flex items-center justify-between gap-2 text-[11px] font-mono"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {col.isPrimaryKey ? (
                          <KeyRound className="w-3 h-3 text-amber-400 shrink-0" />
                        ) : col.isForeignKey ? (
                          <Link2 className="w-3 h-3 text-violet-400 shrink-0" />
                        ) : (
                          <span className="w-3 inline-block shrink-0" />
                        )}
                        <span
                          className={`truncate ${
                            col.isPrimaryKey
                              ? 'font-semibold text-amber-300'
                              : 'text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {col.name}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 truncate max-w-[90px]">
                        {col.dataType}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
