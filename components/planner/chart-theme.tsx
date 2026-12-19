import type { ReactElement } from 'react';

// 與走勢圖、回撤圖同一套軸線與格線
export const AXIS = { stroke: '#bdbdbd', fontSize: 12, tickLine: false } as const;
export const GRID = { strokeDasharray: '3 3', stroke: '#333', vertical: false } as const;
export const LEGEND_STYLE = { fontSize: 12, color: '#c8c8c8' } as const;

export function formatAxisWan(value: number): string {
  if (value === 0) return '0';
  if (value >= 10_000) return `${Number((value / 10_000).toFixed(1))}億`;
  return `${Number(value.toFixed(1)).toLocaleString('zh-TW')}萬`;
}

interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

export function ChartTooltip({ title, rows }: { title: string; rows: TooltipRow[] }): ReactElement {
  return (
    <div className="rounded-lg border border-border bg-card p-3 shadow-lg">
      <p className="mb-1.5 text-xs text-muted">{title}</p>
      {rows.map(({ label, value, color }) => (
        <p key={label} className="flex items-center justify-between gap-4 text-sm">
          <span className="flex items-center gap-1.5 text-muted">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color ?? 'transparent' }} aria-hidden="true" />
            {label}
          </span>
          <span className="font-semibold tabular-nums">{value}</span>
        </p>
      ))}
    </div>
  );
}
