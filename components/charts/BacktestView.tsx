'use client';

import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  BenchmarkComparison,
  chartDateFormatter,
  DrawdownSection,
  HeroReturn,
  Metric,
  pct,
  RiskSection,
  YearReturnsChart,
  type BenchmarkSummary,
  type DrawdownSummary,
  type PeriodReturns,
  type UnderwaterPoint,
} from '@/components/charts/performance-parts';
import { AXIS, ChartTooltip, formatAxisWan, GRID, LEGEND_STYLE } from '@/components/planner/chart-theme';
import { ControlGroup, ControlPanel, Segmented, StickyAnswer, TextButton } from '@/components/planner/fields';
import { formatWan } from '@/components/planner/format';
import type { BacktestPeriod, BacktestSettings } from '@/lib/backtest-settings';
import { taipeiDate } from '@/lib/chart-period';

interface BacktestHolding {
  symbol: string;
  included: boolean;
  firstDate: string | null;
  weight: number;
  total: number | null;
}

interface BacktestPoint extends UnderwaterPoint {
  growth: number;
  benchmarkGrowth: number | null;
}

interface BacktestResult {
  start: string;
  end: string;
  returns: PeriodReturns;
  volatility: number;
  sharpe: number | null;
  sortino: number | null;
  worstYear: number | null;
  drawdown: DrawdownSummary;
  benchmark: BenchmarkSummary;
  points: BacktestPoint[];
}

interface BacktestData {
  holdings: BacktestHolding[];
  limitedBy: string | null;
  result: BacktestResult | null;
}

interface ActualPerformance {
  start: string;
  total: number;
  points: { date: string; growth: number }[];
}

interface Props {
  portfolioId?: string | null;
  refreshKey?: number;
  settings: BacktestSettings;
  onChange: (patch: Partial<BacktestSettings>) => void;
  actual: ActualPerformance | null;
  actualPending: boolean;
}

const START_WAN = 100; // 以 100 萬當起點，漲跌倍數最好心算
const ACTUAL_COLOR = '#d97706';

// null = 資料允許的最長期間
function startOf(period: BacktestPeriod, actualStart: string | undefined): string | null {
  if (period === 'max') return null;
  if (period === 'actual' && actualStart) return actualStart;
  const today = taipeiDate(new Date());
  const year = Number(today.slice(0, 4)) - Number(period === 'actual' ? 5 : period);
  return `${year}${today.slice(4).replace('-02-29', '-02-28')}`;
}

export default function BacktestView({ portfolioId, refreshKey, settings, onChange, actual, actualPending }: Props): ReactElement {
  const [excluded, setExcluded] = useState<string[]>([]);
  const period = settings.period === 'actual' && !actual ? '5' : settings.period;
  const waiting = settings.period === 'actual' && actualPending; // 起日取自實際績效，要等它載完

  const query = new URLSearchParams({ rebalance: settings.rebalance });
  if (portfolioId) query.set('portfolio_id', portfolioId);
  const start = startOf(period, actual?.start);
  if (start) query.set('start', start);
  if (excluded.length > 0) query.set('exclude', excluded.join(','));
  const { data, error, busy } = useBacktest(waiting ? null : query.toString(), refreshKey);

  if (!data) {
    return (
      <div className="flex h-40 items-center justify-center text-muted" role="status">
        {error ? <span className="text-danger">{error}</span>
          : busy ? <RefreshCw className="h-6 w-6 animate-spin text-primary" aria-label="回測計算中" />
            : '目前沒有持股可以回測'}
      </div>
    );
  }

  const { result } = data;
  const sameAsActual = actual && period === 'actual' && result?.start === actual.start ? actual : null;
  const toggle = (symbol: string): void => setExcluded(
    excluded.includes(symbol) ? excluded.filter((item) => item !== symbol) : [...excluded, symbol]);

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]" aria-busy={busy}>
      <ControlPanel answer={result && result.returns.total !== null && (
        <StickyAnswer label="100 萬變成" value={formatWan(START_WAN * (1 + result.returns.total))} />
      )}>
        <ControlGroup title="回測多久">
          <Segmented layout="fill" label="回測多久" value={period} onChange={(next) => onChange({ period: next })}
          options={[
            ...(actual ? [{ value: 'actual' as const, label: '實際同期' }] : []),
            { value: '3', label: '3年' }, { value: '5', label: '5年' },
            { value: '10', label: '10年' }, { value: 'max', label: '最長' },
          ]} />
          <Segmented layout="row" label="比例跑掉時" value={settings.rebalance} onChange={(rebalance) => onChange({ rebalance })}
          options={[{ value: 'yearly', label: '每年調回' }, { value: 'none', label: '放著不動' }]} />
        </ControlGroup>
        <HoldingPicker data={data} excluded={excluded} onToggle={toggle} onReset={() => setExcluded([])} />
      </ControlPanel>

      <div className={`min-w-0 transition-opacity ${busy ? 'opacity-50' : ''}`}>
        {error && <p className="mb-3 text-sm text-danger" role="alert">{error}</p>}
        {result ? <Results result={result} actual={sameAsActual} />
          : <p className="flex h-40 items-center justify-center text-muted">資料不足，請多勾選幾檔持股</p>}
      </div>
    </div>
  );
}

// 換條件時保留上一份結果，避免整塊閃爍；較慢的舊請求直接取消
function useBacktest(query: string | null, refreshKey: number | undefined): {
  data: BacktestData | null; error: string | null; busy: boolean;
} {
  const [state, setState] = useState<{ key: string | null; data: BacktestData | null; error: string | null }>(
    { key: null, data: null, error: null });
  const key = `${query}#${refreshKey}`;

  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    fetch(`/api/charts/backtest?${query}`, { signal: controller.signal })
      .then((res) => res.json())
      .then(({ data, error }: { data?: BacktestData | null; error?: string }) => {
        if (error) throw new Error(error);
        setState({ key, data: data ?? null, error: null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState((prev) => ({ ...prev, key, error: '回測失敗，請稍後再試' }));
      });
    return () => controller.abort();
  }, [query, key]);

  return { data: state.data, error: state.key === key ? state.error : null, busy: state.key !== key };
}

function HoldingPicker({ data, excluded, onToggle, onReset }: {
  data: BacktestData;
  excluded: string[];
  onToggle: (symbol: string) => void;
  onReset: () => void;
}): ReactElement {
  const { holdings, limitedBy } = data;
  const selected = holdings.filter(({ firstDate, symbol }) => firstDate && !excluded.includes(symbol));
  const limitDate = holdings.find(({ symbol }) => symbol === limitedBy)?.firstDate;

  return (
    <section className="min-w-0 lg:border-t lg:border-border lg:pt-4">
      <div className="flex min-h-6 items-center gap-2 text-xs text-muted">
        <h3 className="text-sm font-semibold text-foreground">目前持股</h3>
        <span className="flex-1">{excluded.length > 0 && <TextButton onClick={onReset}>全部選回</TextButton>}</span>
        <span>占比</span>
        <span className="w-18 text-right">同期報酬</span>
      </div>
      <ul className="mt-1">
        {holdings.map(({ symbol, firstDate, weight, total }) => {
          const checked = firstDate !== null && !excluded.includes(symbol);
          const hasResult = checked && total !== null;
          return (
            <li key={symbol}>
              <label className={`relative flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md text-sm hover:bg-border/40 has-disabled:cursor-default pointer-coarse:min-h-11 ${checked ? '' : 'text-muted'}`}>
                <input type="checkbox" checked={checked} onChange={() => onToggle(symbol)}
                  disabled={firstDate === null || (checked && selected.length === 1)}
                  className="h-4 w-4 shrink-0 accent-primary scheme-dark" />
                <span className="min-w-0 flex-1 truncate font-medium">{symbol}</span>
                {firstDate === null && <span className="text-xs">抓不到歷史價</span>}
                {hasResult && (
                  <>
                    <span className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-border" aria-hidden="true">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${weight * 100}%` }} />
                    </span>
                    <span className="w-11 text-right tabular-nums text-muted">{pct(weight)}</span>
                    <span className={`w-18 text-right font-semibold tabular-nums ${total >= 0 ? 'text-up' : 'text-down'}`}>
                      {pct(total, true)}
                    </span>
                  </>
                )}
              </label>
            </li>
          );
        })}
      </ul>
      {limitedBy && limitDate && (
        <p className="mt-2 text-xs text-muted">
          {limitedBy} 的資料從 {limitDate} 開始{selected.length > 1 ? '，取消勾選可看更久。' : '。'}
        </p>
      )}
    </section>
  );
}

function Results({ result, actual }: { result: BacktestResult; actual: ActualPerformance | null }): ReactElement | null {
  const { returns, benchmark, drawdown } = result;
  if (returns.total === null) return null;
  return (
    <>
      <section className="mb-5">
        <h3 className="text-sm font-semibold">如果一開始就抱現在這個組合</h3>
        <p className="mb-3 mt-1 text-xs text-muted">{result.start} 放入 100 萬，抱到 {result.end}</p>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <HeroCard label="100 萬變成" value={formatWan(START_WAN * (1 + returns.total))} />
          <HeroReturn label="累積報酬" value={returns.total} />
          <HeroReturn label="年化報酬" value={returns.annualized}
            sub={returns.annualized === null ? '未滿一年，不年化' : undefined} />
          <HeroReturn label="最大回撤" value={drawdown.trough} />
        </div>
      </section>

      {actual && <ActualComparison actual={actual.total} backtest={returns.total} />}
      <BenchmarkComparison portfolioTotal={returns.total} benchmark={benchmark} since={result.start} ownLabel="現在的組合" />

      <section className="mb-5">
        <h3 className="mb-3 text-sm font-semibold">100 萬的變化</h3>
        <GrowthChart points={result.points} actual={actual} />
      </section>
      <YearReturnsChart years={returns.years} title="各年度報酬" />
      <div className="my-5 border-t border-border" />

      <RiskSection title="風險" volatility={result.volatility} sharpe={result.sharpe} sortino={result.sortino}>
        <Metric label="最差的一年" value={pct(result.worstYear, true)}
          sub={result.worstYear === null ? '未滿一年' : '任一天買進抱滿一年'} />
      </RiskSection>
      <DrawdownSection points={result.points} summary={drawdown} />

      <p className="mt-4 text-xs leading-5 text-muted">
        已含配息再投入（美股配息扣 30% 稅）與匯率，不含現金、手續費和交易稅。
        現在的持股是看過結果才選的，回測通常會比當年真的去買漂亮，過去表現也不代表未來。
      </p>
    </>
  );
}

function HeroCard({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <p className="mb-2 text-sm font-medium text-muted">{label}</p>
      <p className="text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
    </div>
  );
}

function ActualComparison({ actual, backtest }: { actual: number; backtest: number }): ReactElement {
  const diff = actual - backtest;
  const rows = [
    { label: '我的實際績效', value: actual },
    { label: '一路抱現在的組合', value: backtest },
    { label: diff >= 0 ? '實際多賺' : '實際少賺', value: diff },
  ];
  return (
    <div className="mb-4 border-t border-border pt-3">
      <h4 className="mb-2.5 text-xs font-medium">跟實際績效比</h4>
      <div className="grid grid-cols-3 divide-x divide-border">
        {rows.map(({ label, value }) => (
          <div key={label} className="min-w-0 px-2 first:pl-0 last:pr-0">
            <p className="text-xs text-muted">{label}</p>
            <p className={`mt-1 text-sm font-semibold tabular-nums ${value >= 0 ? 'text-up' : 'text-down'}`}>{pct(value, true)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function GrowthChart({ points, actual }: { points: BacktestPoint[]; actual: ActualPerformance | null }): ReactElement {
  const actualByDate = new Map(actual?.points.map(({ date, growth }) => [date, growth]));
  const rows = points.map(({ date, growth, benchmarkGrowth }) => ({
    date,
    portfolio: growth * START_WAN,
    benchmark: benchmarkGrowth === null ? null : benchmarkGrowth * START_WAN,
    actual: actualByDate.has(date) ? actualByDate.get(date)! * START_WAN : null,
  }));
  const lines = [
    { key: 'benchmark', name: 'S&P 500', color: '#ffffff', width: 1.5 },
    ...(actual ? [{ key: 'actual', name: '我的實際績效', color: ACTUAL_COLOR, width: 2 }] : []),
    { key: 'portfolio', name: '現在的組合', color: '#3b82f6', width: 2 },
  ] as const;

  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 300, height: 288 }}>
        <LineChart data={rows} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="date" tickFormatter={chartDateFormatter(points)} minTickGap={40} {...AXIS} />
          <YAxis tickFormatter={formatAxisWan} width={64} axisLine={false} domain={['auto', 'auto']} {...AXIS} />
          <Tooltip content={({ active, payload, label }) => (active && payload?.length ? (
            <ChartTooltip title={String(label)} rows={lines.flatMap(({ key, name, color }) => {
              const value = payload.find((item) => item.dataKey === key)?.value;
              return typeof value === 'number' ? [{ label: name, value: formatWan(value), color }] : [];
            })} />
          ) : null)} />
          <Legend wrapperStyle={LEGEND_STYLE} />
          {lines.map(({ key, name, color, width }) => (
            <Line key={key} dataKey={key} name={name} stroke={color} strokeWidth={width}
              type="monotone" dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
