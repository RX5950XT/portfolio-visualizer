'use client';

import type { ReactElement } from 'react';
import { Dices, RefreshCw } from 'lucide-react';
import { Stat } from '@/components/planner/fields';
import { formatChance, formatPercent, formatWan } from '@/components/planner/format';
import { FanChart, RateChart, SurvivalChart } from '@/components/planner/withdrawal-charts';
import { blendedGrowth, PORTFOLIOS } from '@/lib/planner/assumptions';
import type { Analysis, PortfolioSummary } from '@/lib/planner/simulation';
import type { SimulationRequest } from '@/lib/planner/simulation-client';

interface Props {
  request: SimulationRequest;
  analysis: Analysis;
  pending: boolean;
  onResample: () => void;
}

function verdict(success: number): { text: string; className: string } {
  if (success >= 0.9) return { text: '把握高', className: 'text-up' };
  if (success >= 0.75) return { text: '有風險', className: 'text-foreground' };
  return { text: '很可能不夠', className: 'text-down' };
}

export default function WithdrawalResults({ request, analysis, pending, onResample }: Props): ReactElement {
  const { initial, portfolioIndex, annualRate, params: { years, freq } } = request;
  const summary = analysis.summaries[portfolioIndex];
  const { text, className } = verdict(summary.success);
  const period = freq === 12 ? '月' : '年';

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0" aria-live="polite">
          <p className="text-sm text-muted">能領滿 {years} 年的機會</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
            <span className={`text-3xl font-bold sm:text-4xl ${className}`}>{formatChance(summary.success)}</span>
            <span className="text-sm font-medium">{text}</span>
          </p>
          <p className="mt-1 text-sm text-muted">模擬 10 萬種未來。金額都是今天的購買力，提領會跟著物價調高。</p>
        </div>
        <button
          type="button"
          onClick={onResample}
          disabled={pending}
          title="換一批隨機結果，看答案穩不穩"
          className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
        >
          {pending
            ? <RefreshCw className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
            : <Dices className="h-4 w-4" aria-hidden="true" />}
          {pending ? '計算中' : '重新抽樣'}
        </button>
      </div>

      {/* 重算時保留上一次結果並變淡，畫面不跳動；很快算完就不會閃 */}
      <div className={`space-y-6 transition-opacity ${pending ? 'opacity-50 delay-500' : ''}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label={`九成把握，最多每${period}領`} value={formatWan((summary.safeRate * initial) / freq)}
            note={`每年領起始資產的 ${formatPercent(summary.safeRate)}`} />
          <Stat label={`${years} 年後還剩`} value={formatWan(summary.medianEnd * initial)} note="運氣普通時" />
          <Stat label="運氣最差的一成"
            value={summary.unluckyYear === null ? `也能領滿 ${years} 年` : `第 ${summary.unluckyYear} 年前後領完`}
            note={summary.unluckyYear === null ? '領不滿的機會不到一成' : '有些情況會更早'} />
        </div>
        <FanChart fan={analysis.fan} initial={initial} portfolio={PORTFOLIOS[portfolioIndex]} />
        <div className="grid min-w-0 gap-6 xl:grid-cols-2">
          <SurvivalChart summaries={analysis.summaries} selected={portfolioIndex} />
          <RateChart curve={analysis.rateCurve} rate={annualRate} initial={initial} freq={freq} years={years} selected={portfolioIndex} />
        </div>
        <ComparisonTable request={request} summaries={analysis.summaries} />
        <p className="border-t border-border pt-4 text-xs text-muted">
          結果取決於你選的報酬假設，過去的報酬不代表以後也一樣。VT 的預設報酬已扣 30% 美股股息稅，其他稅費未計；「各半」每年年初調回一半一半。
        </p>
      </div>
    </div>
  );
}

function ComparisonTable({ request, summaries }: { request: SimulationRequest; summaries: PortfolioSummary[] }): ReactElement {
  const { initial, params: { market, freq, years } } = request;
  const rows: { label: string; cell: (summary: PortfolioSummary, index: number) => string }[] = [
    { label: `領滿 ${years} 年`, cell: (s) => formatChance(s.success) },
    { label: `九成把握每${freq === 12 ? '月' : '年'}可領`, cell: (s) => formatWan((s.safeRate * initial) / freq) },
    { label: '最後剩下（運氣普通）', cell: (s) => formatWan(s.medianEnd * initial) },
    {
      label: '年報酬（扣掉物價）',
      cell: (_, i) => formatPercent((1 + blendedGrowth(market, PORTFOLIOS[i].twWeight)) / (1 + market.inflation) - 1),
    },
    { label: '一年跌超過 20%', cell: (s) => formatChance(s.badYearChance) },
    { label: '頭兩年連跌時領不滿', cell: (s) => (s.badStartFailure === null ? '沒發生' : formatChance(s.badStartFailure)) },
  ];

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">三種買法比一比</h3>
      <table className="w-full text-right text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border">
            <th className="py-2 text-left font-medium text-muted">同樣的提領方式</th>
            {PORTFOLIOS.map(({ id, label, color }) => (
              <th key={id} className="py-2 pl-2 font-medium">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                  {label}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, cell }) => (
            <tr key={label} className="border-b border-border/50">
              <th scope="row" className="py-2.5 text-left font-normal text-muted">{label}</th>
              {summaries.map((summary, index) => (
                <td key={PORTFOLIOS[index].id}
                  className={`whitespace-nowrap py-2.5 pl-2 ${index === request.portfolioIndex ? 'font-semibold' : ''}`}>
                  {cell(summary, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
