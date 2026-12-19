'use client';

import type { ReactElement } from 'react';
import { ArrowRight } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import AssumptionsEditor from '@/components/planner/AssumptionsEditor';
import { AXIS, ChartTooltip, formatAxisWan, GRID, LEGEND_STYLE } from '@/components/planner/chart-theme';
import { NumberField, Stat, StickyAnswer, TextButton } from '@/components/planner/fields';
import { formatPercent, formatWan } from '@/components/planner/format';
import { accumulate, type AccumulationPoint } from '@/lib/planner/accumulation';
import { blendedGrowth, PORTFOLIOS } from '@/lib/planner/assumptions';
import { LIMITS, type PlannerSettings } from '@/lib/planner/settings';

interface Props {
  settings: PlannerSettings;
  currentAssets: number; // 萬元
  onChange: (patch: Partial<PlannerSettings>) => void;
}

export default function AccumulationView({ settings, currentAssets, onChange }: Props): ReactElement {
  const portfolio = PORTFOLIOS.find(({ id }) => id === settings.portfolio) ?? PORTFOLIOS[0];
  const initial = settings.saveInitial ?? currentAssets;
  const points = accumulate({
    initial,
    monthly: settings.monthly,
    annualRaise: settings.annualRaise,
    years: settings.saveYears,
    growth: blendedGrowth(settings.market, portfolio.twWeight),
    inflation: settings.market.inflation,
  });
  const end = points[points.length - 1];
  const gain = end.value - end.principal;

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <StickyAnswer label={`${settings.saveYears} 年後大約有`} value={formatWan(end.value)} />
        <NumberField label="現在有" unit="萬" value={initial} decimals={1} range={LIMITS.money}
          slider={{ min: 0, max: 3000, step: 10 }} onChange={(saveInitial) => onChange({ saveInitial })}
          hint={settings.saveInitial === null
            ? '自動帶入目前總資產'
            : <TextButton onClick={() => onChange({ saveInitial: null })}>改回目前總資產 {formatWan(currentAssets)}</TextButton>} />
        <NumberField label="每月投入" unit="萬" value={settings.monthly} decimals={2} range={LIMITS.money}
          slider={{ min: 0, max: 20, step: 0.1 }} onChange={(monthly) => onChange({ monthly })} />
        <NumberField label="每年多投入" unit="%" value={settings.annualRaise * 100} decimals={1}
          range={[0, LIMITS.raise[1] * 100]} slider={{ min: 0, max: 20, step: 0.5 }}
          onChange={(raise) => onChange({ annualRaise: raise / 100 })} />
        <NumberField label="投入幾年" unit="年" value={settings.saveYears} range={LIMITS.years}
          slider={{ min: 1, max: LIMITS.years[1], step: 1 }}
          onChange={(years) => onChange({ saveYears: Math.round(years) })} />
        <AssumptionsEditor settings={settings} onChange={onChange} />
      </div>

      <div className="min-w-0 space-y-5">
        <div>
          <p className="text-sm text-muted">{settings.saveYears} 年後大約有</p>
          <p className="mt-1 text-3xl font-bold sm:text-4xl">{formatWan(end.value)}</p>
          <p className="mt-1 text-sm text-muted">物價也會漲，這筆錢約等於今天的 {formatWan(end.realValue)}</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Stat label="自己投入" value={formatWan(end.principal)} />
          <Stat label={gain >= 0 ? '投資賺到' : '投資虧損'} value={formatWan(Math.abs(gain))}
            note={end.principal > 0 ? `投入金額的 ${formatPercent(Math.abs(gain) / end.principal, 0)}` : undefined} />
        </div>
        <section>
          <h3 className="mb-3 text-sm font-semibold">資產成長</h3>
          <GrowthChart points={points} />
        </section>
        <YearlyTable points={points} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-xs text-muted">假設每年報酬都一樣；實際上每年有好有壞。未計稅費。</p>
          <button
            type="button"
            disabled={end.realValue < LIMITS.startMoney[0]}
            onClick={() => onChange({
              mode: 'spend',
              // 提領頁全用今天的購買力計算，所以帶過去的是扣掉物價後的金額
              spendInitial: Math.min(LIMITS.startMoney[1], Math.round(end.realValue)),
              annualSpend: null,
            })}
            className="btn-primary flex min-h-11 items-center gap-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            用這筆錢試算提領
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function GrowthChart({ points }: { points: AccumulationPoint[] }): ReactElement {
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 300, height: 288 }}>
        <ComposedChart data={points} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="year" type="number" domain={[0, 'dataMax']} allowDecimals={false} unit="年" {...AXIS} />
          <YAxis tickFormatter={formatAxisWan} width={64} axisLine={false} {...AXIS} />
          <Tooltip content={({ active, payload }) => {
            const point = payload?.[0]?.payload as AccumulationPoint | undefined;
            if (!active || !point) return null;
            return (
              <ChartTooltip title={`第 ${point.year} 年`} rows={[
                { label: '總資產', value: formatWan(point.value), color: '#3b82f6' },
                { label: '自己投入', value: formatWan(point.principal), color: '#bdbdbd' },
                { label: '等於今天的', value: formatWan(point.realValue) },
              ]} />
            );
          }} />
          <Legend wrapperStyle={LEGEND_STYLE} />
          <Area name="總資產" dataKey="value" type="monotone" stroke="#3b82f6" strokeWidth={2}
            fill="#3b82f6" fillOpacity={0.15} isAnimationActive={false} />
          <Line name="自己投入" dataKey="principal" type="monotone" stroke="#bdbdbd" strokeWidth={1.5}
            strokeDasharray="6 3" dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function YearlyTable({ points }: { points: AccumulationPoint[] }): ReactElement {
  return (
    <details>
      <summary className="min-h-9 cursor-pointer py-2 text-sm text-muted hover:text-foreground">每年明細</summary>
      <div className="max-h-72 overflow-auto">
        <table className="w-full text-right text-sm tabular-nums">
          <thead className="sticky top-0 bg-card text-muted">
            <tr className="border-b border-border">
              <th className="py-2 text-left font-medium">年</th>
              <th className="py-2 font-medium">自己投入</th>
              <th className="py-2 font-medium">總資產</th>
              <th className="py-2 font-medium">等於今天的</th>
            </tr>
          </thead>
          <tbody>
            {points.slice(1).map((point) => (
              <tr key={point.year} className="border-b border-border/50">
                <td className="py-2 text-left">{point.year}</td>
                <td className="py-2">{formatWan(point.principal)}</td>
                <td className="py-2 font-medium">{formatWan(point.value)}</td>
                <td className="py-2">{formatWan(point.realValue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
