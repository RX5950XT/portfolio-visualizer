'use client';

import { useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  ReferenceLine,
  LabelList,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import BenchmarkToggle from '@/components/charts/BenchmarkToggle';

// 「實際績效」與「組合回測」共用的數字卡與圖表，確保兩邊外觀與讀法相同

export interface YearReturn {
  year: number;
  return: number;
  startDate: string;
  endDate: string;
}

export interface PeriodReturns {
  total: number | null;
  ytd: number | null;
  annualized: number | null;
  years: YearReturn[];
}

export interface BenchmarkSummary {
  name: string;
  total: number | null;
  excess: number | null;
}

export interface DrawdownSummary {
  trough: number;
  peakDate: string | null;
  troughDate: string | null;
  recoveryDate: string | null;
  durationDays: number;
  recoveryDays: number | null;
  recovered: boolean;
}

const UP = '#22c55e';
const DOWN = '#ef4444';

export const pct = (v: number | null, sign = false): string => {
  if (v === null || !Number.isFinite(v)) return 'N/A';
  const s = sign && v > 0 ? '+' : '';
  return `${s}${(v * 100).toFixed(1)}%`;
};

// 跨年的序列才顯示年份
export function chartDateFormatter(points: { date: string }[]): (date: string) => string {
  const spansYears = points.length > 0
    && points[0].date.slice(0, 4) !== points[points.length - 1].date.slice(0, 4);
  return (date) => {
    const [year, month, day] = date.split('-');
    return spansYears ? `${year.slice(2)}/${Number(month)}/${Number(day)}` : `${Number(month)}/${Number(day)}`;
  };
}

export function BenchmarkComparison({
  portfolioTotal,
  benchmark,
  since,
  ownLabel = '我的投組',
}: {
  portfolioTotal: number;
  benchmark?: BenchmarkSummary;
  since?: string;
  ownLabel?: string;
}): ReactElement | null {
  if (!benchmark || benchmark.total === null) return null;
  const beat = benchmark.excess === null || benchmark.excess >= 0;
  const values = [
    { label: ownLabel, value: portfolioTotal },
    { label: `同期 ${benchmark.name}`, value: benchmark.total },
    { label: beat ? '贏過大盤' : '落後大盤', value: benchmark.excess },
  ];

  return (
    <div className="border-y border-border py-3 mb-4">
      <div className="flex items-baseline justify-between gap-2 mb-2.5">
        <h4 className="text-xs font-medium">跟大盤比</h4>
        <span className="text-xs text-muted">{since ? `${since} 至今` : '同一段時間'} · 台幣計（含匯率）</span>
      </div>
      <div className="grid grid-cols-3 divide-x divide-border">
        {values.map(({ label, value }) => (
          <div key={label} className="min-w-0 px-2 first:pl-0 last:pr-0">
            <p className="truncate text-xs text-muted">{label}</p>
            <p
              className={`mt-1 text-sm font-semibold tabular-nums ${
                value === null ? 'text-foreground' : value >= 0 ? 'text-up' : 'text-down'
              }`}
            >
              {pct(value, true)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HeroReturn({
  label,
  value,
  sub,
}: {
  label: string;
  value: number | null;
  sub?: string;
}): ReactElement {
  const up = value !== null && value >= 0;
  return (
    <div className="bg-background border border-border rounded-xl p-4">
      <p className="text-sm font-medium text-muted mb-2">{label}</p>
      <p
        className={`text-2xl sm:text-3xl font-bold tabular-nums ${value === null ? 'text-muted' : up ? 'text-up' : 'text-down'}`}
      >
        {pct(value, true)}
      </p>
      {sub && <p className="text-xs text-muted mt-1.5">{sub}</p>}
    </div>
  );
}

export function Metric({
  label,
  value,
  sub,
  positive,
}: {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean;
}): ReactElement {
  const color =
    positive === undefined ? 'text-foreground' : positive ? 'text-up' : 'text-down';
  return (
    <div className="min-w-0 bg-background border border-border rounded-lg p-2.5 sm:p-3">
      <p className="text-xs text-muted mb-1">{label}</p>
      <p className={`text-base sm:text-lg font-bold tabular-nums ${color}`}>{value}</p>
      {sub && <p className="text-xs text-muted mt-0.5">{sub}</p>}
    </div>
  );
}

export function RiskSection({ title, volatility, sharpe, sortino, children }: {
  title: string;
  volatility: number;
  sharpe: number | null;
  sortino: number | null;
  children: ReactNode; // 第四格：實際績效放勝率、回測放最差一年
}): ReactElement {
  return (
    <section className="mb-5">
      <h3 className="text-sm font-semibold mb-3">{title}</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Metric label="年化波動率" value={pct(volatility)} />
        <Metric label="Sharpe" value={sharpe === null ? 'N/A' : sharpe.toFixed(2)}
          positive={sharpe !== null && sharpe >= 1} />
        <Metric label="Sortino" value={sortino === null ? 'N/A' : sortino.toFixed(2)}
          positive={sortino !== null && sortino >= 1} />
        {children}
      </div>
    </section>
  );
}

export function YearReturnsChart({ years, title = '各年度報酬（TWR）' }: { years: YearReturn[]; title?: string }): ReactElement {
  const values = years.map((y) => y.return);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  // 年份多時長條變窄，標籤只留整數才不會疊在一起
  const compact = years.length > 7;
  // 上下各留 22% headroom 給長條端點的數值標籤，避免貼邊或被 XAxis 切到
  const pad = (max - min || 0.1) * 0.22;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs text-muted mb-2">
        <span>{title}</span>
        <span>{compact ? '單位 % · 今年為 YTD' : '今年為 YTD'}</span>
      </div>
      <div className="h-52">
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          initialDimension={{ width: 300, height: 208 }}
        >
          <BarChart
            data={years}
            margin={{ top: 22, right: 8, left: 8, bottom: 4 }}
            barCategoryGap={compact ? '18%' : '28%'}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#1f1f1f" vertical={false} />
            <XAxis
              dataKey="year"
              stroke="#bdbdbd"
              fontSize={12}
              tickLine={false}
              axisLine={false}
            />
            <YAxis hide domain={[min - pad, max + pad]} />
            <ReferenceLine y={0} stroke="#404040" />
            <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={<YearTooltip />} />
            <Bar dataKey="return" radius={[4, 4, 0, 0]} maxBarSize={72} isAnimationActive={false}>
              {years.map((y) => (
                <Cell key={y.year} fill={y.return >= 0 ? UP : DOWN} />
              ))}
              <LabelList dataKey="return" content={<YearBarLabel compact={compact} />} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// 長條端點數值標籤：正報酬標於頂端上方、負報酬標於底端下方，並套用漲跌色。
// Recharts v3 LabelList 把幾何放在 props.viewBox（非頂層），且負值長條 height 為負、
// y 落在長條尖端；故以 min/max 取上下緣，對正負號皆穩健，不直接依賴 height 正負。
function YearBarLabel(props: {
  value?: number;
  compact?: boolean;
  viewBox?: { x?: number; y?: number; width?: number; height?: number };
}): ReactElement | null {
  const { value, compact, viewBox } = props;
  if (value === undefined || !viewBox) return null;
  const { x, y, width, height } = viewBox;
  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return null;
  }
  const r = Number(value);
  const top = Math.min(y, y + height);
  const bottom = Math.max(y, y + height);
  const labelY = r >= 0 ? top - 7 : bottom + 14;
  return (
    <text
      x={x + width / 2}
      y={labelY}
      textAnchor="middle"
      fontSize={compact ? 11 : 12}
      fontWeight={600}
      fill={r >= 0 ? UP : DOWN}
    >
      {compact ? Math.round(r * 100) : pct(r, true)}
    </text>
  );
}

function YearTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: YearReturn }[];
}): ReactElement | null {
  if (active && payload && payload.length && payload[0].payload) {
    const y = payload[0].payload;
    const up = y.return >= 0;
    return (
      <div className="bg-card border border-border rounded-lg p-2.5 shadow-lg">
        <p className="text-xs text-muted mb-1">
          {y.year} 年 · {y.startDate} ~ {y.endDate}
        </p>
        <p className={`text-sm font-semibold ${up ? 'text-up' : 'text-down'}`}>
          {pct(y.return, true)}
        </p>
      </div>
    );
  }
  return null;
}

export interface UnderwaterPoint {
  date: string;
  drawdown: number;
  benchmark?: number | null;
}

// 回撤走勢：標題摘要、S&P 500 對照開關與圖表
export function DrawdownSection({
  points,
  summary,
}: {
  points: UnderwaterPoint[];
  summary?: DrawdownSummary;
}): ReactElement {
  const [showBenchmark, setShowBenchmark] = useState(true);
  const formatDate = chartDateFormatter(points);
  const trough = points.reduce((min, p) => Math.min(min, p.drawdown), 0);
  const hasBenchmark = points.some((p) => typeof p.benchmark === 'number');
  const benchmarkTrough = hasBenchmark && showBenchmark
    ? points.reduce((min, p) => Math.min(min, p.benchmark ?? 0), 0)
    : null;
  const chartTrough = Math.min(trough, benchmarkTrough ?? 0);

  return (
    <section>
      <DrawdownHeader
        summary={summary}
        fallbackTrough={trough}
        benchmarkTrough={benchmarkTrough}
        toggle={hasBenchmark ? <BenchmarkToggle on={showBenchmark} onToggle={() => setShowBenchmark((v) => !v)} /> : null}
      />
      <div className="h-48">
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          initialDimension={{ width: 300, height: 192 }}
        >
          <AreaChart
            data={points}
            margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
          >
            <defs>
              <linearGradient id="ddFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ef4444" stopOpacity={0.05} />
                <stop offset="100%" stopColor="#ef4444" stopOpacity={0.5} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatDate}
              stroke="#bdbdbd"
              fontSize={12}
              tickLine={false}
              minTickGap={32}
            />
            <YAxis
              tickFormatter={(v) => `${(v * 100).toFixed(0)}%`}
              stroke="#bdbdbd"
              fontSize={12}
              tickLine={false}
              axisLine={false}
              domain={[Math.min(chartTrough * 1.1, -0.01), 0]}
            />
            <Tooltip content={<UnderwaterTooltip formatDate={formatDate} />} />
            <Area
              type="monotone"
              dataKey="drawdown"
              stroke="#ef4444"
              fill="url(#ddFill)"
              strokeWidth={1.5}
            />
            {showBenchmark && hasBenchmark && (
              <Area
                type="monotone"
                dataKey="benchmark"
                stroke="#ffffff"
                fill="none"
                strokeWidth={1.25}
                connectNulls
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function UnderwaterTooltip({
  active,
  payload,
  label,
  formatDate,
}: {
  active?: boolean;
  payload?: { value?: number; dataKey?: string }[];
  label?: string;
  formatDate: (date: string) => string;
}): ReactElement | null {
  if (!active || !payload?.length) return null;
  const value = (key: string) => payload.find((p) => p.dataKey === key)?.value;
  const bench = value('benchmark');
  return (
    <div className="bg-card border border-border rounded-lg p-2 shadow-lg">
      <p className="text-xs text-muted mb-0.5">{formatDate(String(label))}</p>
      <p className="text-sm font-semibold text-down">投組回撤 {pct(Number(value('drawdown') ?? 0))}</p>
      {typeof bench === 'number' && <p className="text-sm font-semibold text-foreground">S&amp;P 500 {pct(bench)}</p>}
    </div>
  );
}

function DrawdownHeader({
  summary,
  fallbackTrough,
  benchmarkTrough,
  toggle,
}: {
  summary?: DrawdownSummary;
  fallbackTrough: number;
  benchmarkTrough: number | null;
  toggle: ReactElement | null;
}): ReactElement {
  const trough = summary?.trough ?? fallbackTrough;
  const timing =
    trough >= 0
      ? '尚無回撤'
      : summary?.recovered
      ? `歷時 ${summary.durationDays} 天 · 谷底後 ${summary.recoveryDays ?? 0} 天復原`
      : summary
        ? `已持續 ${summary.durationDays} 天 · 尚未復原`
        : null;

  return (
    <div className="mb-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">最大回撤走勢</h3>
        {toggle}
      </div>
      <p className="mt-1 text-xs text-muted tabular-nums">
        {trough < 0 ? `投組谷底 ${pct(trough)}${timing ? ` · ${timing}` : ''}` : timing}
        {benchmarkTrough !== null && benchmarkTrough < 0 && ` ｜ S&P 500 谷底 ${pct(benchmarkTrough)}`}
      </p>
    </div>
  );
}
