'use client';

import { useState, useEffect, useCallback } from 'react';
import type { ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import BacktestView from '@/components/charts/BacktestView';
import {
  BenchmarkComparison,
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
import { Segmented } from '@/components/planner/fields';
import { loadBacktestSettings, saveBacktestSettings, type BacktestSettings } from '@/lib/backtest-settings';

interface PriorPeriod {
  start: string;
  end: string;
  total: number | null;
  drawdown: number;
  realizedPnlTwd: number;
}

interface Metrics {
  xirr: number | null;
  volatility: number;
  sharpe: number | null;
  sortino: number | null;
  winRate: { wins: number; total: number; rate: number };
  returns?: PeriodReturns;
  benchmark?: BenchmarkSummary;
  drawdown?: DrawdownSummary;
  windowStart?: string;
  historyStart?: string;
  prior?: PriorPeriod | null;
  underwater: (UnderwaterPoint & { growth: number })[];
}

interface Props {
  portfolioId?: string | null;
  refreshKey?: number;
}

export default function MetricsPanel({ portfolioId, refreshKey }: Props): ReactElement {
  const [data, setData] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<BacktestSettings>(loadBacktestSettings);
  const change = (patch: Partial<BacktestSettings>): void => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveBacktestSettings(next);
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = portfolioId
        ? `/api/charts/metrics?portfolio_id=${portfolioId}`
        : '/api/charts/metrics';
      const res = await fetch(url);
      const { data: metrics, error: apiError } = await res.json();
      if (apiError) throw new Error(apiError);
      setData(metrics);
      setLoaded(true);
    } catch {
      setError('無法載入績效指標');
    } finally {
      setLoading(false);
    }
  }, [portfolioId]);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  return (
    <div className="min-w-0">
      <div className="mb-5 sm:w-72">
        <Segmented
          label="績效檢視"
          layout="tabs"
          value={settings.view}
          options={[{ value: 'actual', label: '實際績效' }, { value: 'backtest', label: '組合回測' }]}
          onChange={(view) => change({ view })}
        />
      </div>
      {settings.view === 'backtest' ? (
        <BacktestView
          portfolioId={portfolioId}
          refreshKey={refreshKey}
          settings={settings}
          onChange={change}
          actual={data?.windowStart && data.returns && data.returns.total !== null
            ? { start: data.windowStart, total: data.returns.total, points: data.underwater }
            : null}
          actualPending={loading && !loaded}
        />
      ) : loading && !loaded ? (
        <div className="h-40 flex items-center justify-center">
          <RefreshCw className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : error ? (
        <div className="h-40 flex items-center justify-center text-danger">{error}</div>
      ) : !data ? (
        <div className="h-40 flex items-center justify-center text-muted">
          尚無足夠資料計算績效指標
        </div>
      ) : (
        <>
          <ReturnsSection
            returns={data.returns}
            xirr={data.xirr}
            benchmark={data.benchmark}
            historyStart={data.historyStart}
            windowStart={data.windowStart}
            prior={data.prior}
          />
          <RiskSection title="風險與交易品質" volatility={data.volatility} sharpe={data.sharpe} sortino={data.sortino}>
            <Metric
              label="勝率"
              value={data.winRate.total > 0 ? `${(data.winRate.rate * 100).toFixed(0)}%` : 'N/A'}
              sub={data.winRate.total > 0 ? `${data.winRate.wins}/${data.winRate.total}` : undefined}
            />
          </RiskSection>
          <DrawdownSection points={data.underwater} summary={data.drawdown} />
        </>
      )}
    </div>
  );
}

// TWR 與 XIRR 分別回答策略表現、實際資金結果，不應混為單一報酬口徑。
function ReturnsSection({
  returns,
  xirr,
  benchmark,
  historyStart,
  windowStart,
  prior,
}: {
  returns?: PeriodReturns;
  xirr: number | null;
  benchmark?: BenchmarkSummary;
  historyStart?: string;
  windowStart?: string;
  prior?: PriorPeriod | null;
}): ReactElement | null {
  if (!returns || returns.total === null) return null;

  const { total, ytd, annualized, years } = returns;
  const firstDate = years[0]?.startDate;
  const currentYear = years[years.length - 1]?.year;
  const ytdStart = years[years.length - 1]?.startDate;

  return (
    <section className="mb-5">
      <div className="flex items-baseline justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold">報酬表現</h3>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <HeroReturn
          label="累積報酬"
          value={total}
          sub={firstDate ? `自 ${firstDate} 起` : undefined}
        />
        <HeroReturn
          label="今年至今 (YTD)"
          value={ytd}
          sub={currentYear ? `${currentYear} 年${ytdStart ? ` · 起於 ${ytdStart}` : ''}` : undefined}
        />
        <HeroReturn label="TWR 年化" value={annualized} sub={annualized === null ? '未滿一年，不年化' : '策略表現 · 排除資金進出'} />
        <HeroReturn label="XIRR 年化" value={xirr} sub={xirr === null ? '未滿一年，不年化' : '實際資金 · 納入金額與時點'} />
      </div>
      <p className="text-xs leading-5 text-muted mt-2.5 mb-4">
        前三項為 TWR（時間加權），比較投資策略用；XIRR 檢視個人實際成果。兩者不同屬正常現象。
        {prior
          ? ` 更早的已結清部位 ${prior.start}～${prior.end} 分開算：持有期間 ${pct(prior.total, true)}，最大回撤 ${pct(prior.drawdown)}，落袋 ${prior.realizedPnlTwd.toLocaleString('zh-TW')} 元。金額和現在這本不同，所以不併進上面的百分比。`
          : historyStart && windowStart && historyStart < windowStart
            ? ` 更早的紀錄從 ${historyStart} 起，但中間曾空手超過 21 天，這頁百分比自 ${windowStart} 重新起算。交易紀錄沒有刪。`
            : ''}
      </p>

      {/* 比較區間與績效頁相同：最後一次空手超過 21 天之後重新起算 */}
      <BenchmarkComparison portfolioTotal={total} benchmark={benchmark} since={firstDate} />
      {years.length > 0 && <YearReturnsChart years={years} />}

      <div className="border-t border-border mt-5" />
    </section>
  );
}
