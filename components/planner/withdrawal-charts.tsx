'use client';

import { useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Area, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, ChartTooltip, formatAxisWan, GRID, LEGEND_STYLE } from '@/components/planner/chart-theme';
import { formatChance, formatPercent, formatWan } from '@/components/planner/format';
import { PORTFOLIOS } from '@/lib/planner/assumptions';
import type { PortfolioSummary, RatePoint } from '@/lib/planner/simulation';
import type { SpendRule } from '@/lib/planner/spending';
import type { FanPoint } from '@/lib/planner/stats';

const MARGIN = { top: 5, right: 20, left: 0, bottom: 5 };

interface ChartFrameProps {
  title: string;
  note: string;
  action?: ReactNode;
  height: string;
  children: ReactElement;
}

function ChartFrame({ title, note, action, height, children }: ChartFrameProps): ReactElement {
  return (
    <section className="min-w-0">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs text-muted">{note}</p>
        </div>
        {action}
      </div>
      <div className={height}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 300, height: 256 }}>
          {children}
        </ResponsiveContainer>
      </div>
    </section>
  );
}

interface FanRow {
  year: number;
  wide: [number, number];
  middle: [number, number];
  median: number;
  source: FanPoint;
}

const toFanRows = (fan: FanPoint[], scale: number): FanRow[] => fan.map((point) => ({
  year: point.year,
  wide: [point.p10 * scale, point.p90 * scale],
  middle: [point.p25 * scale, point.p75 * scale],
  median: point.p50 * scale,
  source: point,
}));

const fanMarks = (color: string): ReactElement[] => [
  <Area key="wide" dataKey="wide" type="monotone" stroke="none" fill={color} fillOpacity={0.16} activeDot={false} isAnimationActive={false} />,
  <Area key="middle" dataKey="middle" type="monotone" stroke="none" fill={color} fillOpacity={0.28} activeDot={false} isAnimationActive={false} />,
  <Line key="median" dataKey="median" type="monotone" stroke={color} strokeWidth={2.5} dot={false} isAnimationActive={false} />,
];

const fanTooltipRows = ({ p10, p25, p50, p75, p90 }: FanPoint, scale: number, color: string): { label: string; value: string; color?: string }[] => [
  { label: '運氣很好', value: formatWan(p90 * scale) },
  { label: '運氣不錯', value: formatWan(p75 * scale) },
  { label: '運氣普通', value: formatWan(p50 * scale), color },
  { label: '運氣不好', value: formatWan(p25 * scale) },
  { label: '運氣很差', value: formatWan(p10 * scale) },
];

function fanTitle(year: number, retireYear?: number): string {
  if (retireYear === undefined) return `第 ${year} 年底`;
  if (year < retireYear) return `第 ${year} 年底，存錢中`;
  return year === retireYear ? `第 ${year} 年底，開始提領` : `第 ${year} 年底，已提領 ${year - retireYear} 年`;
}

interface FanChartProps {
  fan: FanPoint[];
  initial: number;
  portfolio: typeof PORTFOLIOS[number];
  retireYear?: number; // 前面還有存錢期時，從第幾年底開始提領
}

export function FanChart({ fan, initial, portfolio: { color, label }, retireYear }: FanChartProps): ReactElement {
  // 運氣好的路徑會漲到幾十倍，全部畫出來就看不到真正要注意的低處，所以預設放大低處
  const [zoomed, setZoomed] = useState(true);
  const rows = toFanRows(fan, initial);
  const peak = Math.max(...fan.map(({ p90 }) => p90));
  const focus = Math.max(1.5, ...fan.map(({ p50 }) => p50 * 1.1));
  const canZoom = peak > focus * 1.2;
  const top = canZoom && zoomed ? focus * initial : peak * initial * 1.05;

  return (
    <ChartFrame
      title={retireYear === undefined ? `資產會剩多少（${label}）` : `從存錢到提領（${label}）`}
      note="線是運氣普通的情況；十種未來裡，五種落在深色、八種落在淺色範圍內"
      height="h-72"
      action={canZoom ? (
        <button
          type="button"
          aria-pressed={zoomed}
          onClick={() => setZoomed((on) => !on)}
          className={`min-h-9 shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
            zoomed ? 'bg-primary text-white' : 'bg-border/50 text-muted hover:bg-border hover:text-foreground'
          }`}
        >
          放大低處
        </button>
      ) : undefined}
    >
      <ComposedChart data={rows} margin={MARGIN}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="year" type="number" domain={[0, 'dataMax']} allowDecimals={false} unit="年" {...AXIS} />
        <YAxis tickFormatter={formatAxisWan} width={64} axisLine={false} allowDataOverflow domain={[0, top]} {...AXIS} />
        <Tooltip content={({ active, payload }) => {
          const row = payload?.[0]?.payload as FanRow | undefined;
          return active && row
            ? <ChartTooltip title={fanTitle(row.year, retireYear)} rows={fanTooltipRows(row.source, initial, color)} />
            : null;
        }} />
        {fanMarks(color)}
        {retireYear === undefined ? (
          <ReferenceLine y={initial} stroke="#bdbdbd" strokeDasharray="6 3"
            label={{ value: '起始資產', position: 'insideBottomRight', fill: '#c8c8c8', fontSize: 12 }} />
        ) : (
          <ReferenceLine x={retireYear} stroke="#ededed" strokeDasharray="6 3"
            label={{ value: '開始提領', position: retireYear > fan.length * 0.7 ? 'insideTopRight' : 'insideTopLeft', fill: '#ededed', fontSize: 12 }} />
        )}
      </ComposedChart>
    </ChartFrame>
  );
}

interface IncomeChartProps {
  income: FanPoint[];
  freq: 1 | 12;
  scale: number; // 結果換算成萬元的倍數
  portfolio: typeof PORTFOLIOS[number];
}

export function IncomeChart({ income, freq, scale, portfolio: { color } }: IncomeChartProps): ReactElement {
  const perPeriod = scale / freq;
  const period = freq === 12 ? '月' : '年';
  return (
    <ChartFrame title={`每${period}能領多少`} note="今天的購買力。線是運氣普通的情況，深淺色的意思與上圖相同" height="h-64">
      <ComposedChart data={toFanRows(income, perPeriod)} margin={MARGIN}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="year" type="number" domain={[1, 'dataMax']} allowDecimals={false} unit="年" {...AXIS} />
        <YAxis tickFormatter={formatAxisWan} width={64} axisLine={false} domain={[0, 'auto']} {...AXIS} />
        <Tooltip content={({ active, payload }) => {
          const row = payload?.[0]?.payload as FanRow | undefined;
          return active && row
            ? <ChartTooltip title={`提領第 ${row.year} 年，每${period}領`} rows={fanTooltipRows(row.source, perPeriod, color)} />
            : null;
        }} />
        {fanMarks(color)}
      </ComposedChart>
    </ChartFrame>
  );
}

// 被選的買法畫粗，其他兩條變細當對照；顏色固定跟著買法走
function portfolioLines(selected: number): ReactElement[] {
  return PORTFOLIOS.map(({ id, label, color }, index) => (
    <Line
      key={id}
      name={label}
      dataKey={(row: { success: number[] }) => row.success[index]}
      type="monotone"
      stroke={color}
      strokeWidth={index === selected ? 2.5 : 1.5}
      strokeOpacity={index === selected ? 1 : 0.7}
      dot={false}
      isAnimationActive={false}
    />
  ));
}

const portfolioRows = (success: number[]): { label: string; value: string; color: string }[] =>
  PORTFOLIOS.map(({ label, color }, index) => ({ label, color, value: formatChance(success[index]) }));

const CHANCE_AXIS = {
  ...AXIS,
  axisLine: false,
  width: 48,
  domain: [0, 1] as [number, number],
  ticks: [0, 0.25, 0.5, 0.75, 1],
  tickFormatter: (value: number) => formatPercent(value, 0),
};

export function SurvivalChart({ summaries, selected }: { summaries: PortfolioSummary[]; selected: number }): ReactElement {
  const rows = summaries[0].survival.map((_, year) => ({
    year,
    success: summaries.map(({ survival }) => survival[year]),
  }));
  return (
    <ChartFrame title="錢撐到每一年的機會" note="線越早往下掉，代表越早有人把錢領完" height="h-64">
      <LineChart data={rows} margin={MARGIN}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="year" type="number" domain={[0, 'dataMax']} allowDecimals={false} unit="年" {...AXIS} />
        <YAxis {...CHANCE_AXIS} />
        <Tooltip content={({ active, payload }) => {
          const row = payload?.[0]?.payload as typeof rows[number] | undefined;
          return active && row
            ? <ChartTooltip title={`領滿 ${row.year} 年的機會`} rows={portfolioRows(row.success)} />
            : null;
        }} />
        <Legend wrapperStyle={LEGEND_STYLE} itemSorter={null} />
        {portfolioLines(selected)}
      </LineChart>
    </ChartFrame>
  );
}

interface RateChartProps {
  curve: RatePoint[];
  rate: number;
  initial: number;
  freq: 1 | 12;
  years: number;
  selected: number;
  rule: SpendRule;
}

export function RateChart({ curve, rate, initial, freq, years, selected, rule }: RateChartProps): ReactElement {
  const first = curve[0].rate;
  const last = curve[curve.length - 1].rate;
  return (
    <ChartFrame title="多領一點會怎樣" note={`${rule === 'band' ? '第一年' : '每年'}領起始資產的幾 %，對應領滿 ${years} 年的機會`} height="h-64">
      <LineChart data={curve} margin={MARGIN}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="rate" type="number" domain={[first, last]} ticks={[0.02, 0.04, 0.06, 0.08, 0.1, 0.12]}
          tickFormatter={(value: number) => formatPercent(value, 0)} {...AXIS} />
        <YAxis {...CHANCE_AXIS} />
        <Tooltip content={({ active, payload }) => {
          const row = payload?.[0]?.payload as RatePoint | undefined;
          if (!active || !row) return null;
          const amount = formatWan((row.rate * initial) / freq);
          return (
            <ChartTooltip title={`領 ${formatPercent(row.rate)}（每${freq === 12 ? '月' : '年'} ${amount}）`}
              rows={portfolioRows(row.success)} />
          );
        }} />
        <Legend wrapperStyle={LEGEND_STYLE} itemSorter={null} />
        {rate >= first && rate <= last && (
          <ReferenceLine x={rate} stroke="#ededed" strokeDasharray="6 3"
            label={{ value: '目前', position: rate > 0.1 ? 'insideBottomRight' : 'insideBottomLeft', fill: '#ededed', fontSize: 12 }} />
        )}
        {portfolioLines(selected)}
      </LineChart>
    </ChartFrame>
  );
}
