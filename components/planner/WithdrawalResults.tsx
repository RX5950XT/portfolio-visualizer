'use client';

import type { ReactElement } from 'react';
import { CompareTable, MethodTable, spendLabel } from '@/components/planner/compare-table';
import { Stat } from '@/components/planner/fields';
import { formatChance, formatPercent, formatWan } from '@/components/planner/format';
import { SuccessHeadline } from '@/components/planner/simulation-status';
import { FanChart, IncomeChart, RateChart, SurvivalChart } from '@/components/planner/withdrawal-charts';
import { blendedGrowth, PORTFOLIOS } from '@/lib/planner/assumptions';
import type { Analysis, PortfolioSummary } from '@/lib/planner/simulation';
import type { SimulationRequest } from '@/lib/planner/simulation-client';

interface Props {
  request: SimulationRequest;
  analysis: Analysis;
  pending: boolean;
  onResample: () => void;
}

export default function WithdrawalResults({ request, analysis, pending, onResample }: Props): ReactElement {
  const { initial, portfolioIndex, annualRate, rule, params: { years, freq } } = request;
  const summary = analysis.summaries[portfolioIndex];

  return (
    <div className="space-y-6">
      <SuccessHeadline years={years} success={summary.success} pending={pending} onResample={onResample}
        note={`模擬 10 萬種未來。金額都是今天的購買力，提領會跟著物價調高${rule === 'band' ? '，也會隨市場增減' : ''}。`} />

      {/* 重算時保留上一次結果並變淡，畫面不跳動；很快算完就不會閃 */}
      <div className={`space-y-6 transition-opacity ${pending ? 'opacity-50 delay-500' : ''}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label={`九成把握，${spendLabel(rule, freq)}最多領`} value={formatWan((summary.safeRate * initial) / freq)}
            note={`${rule === 'band' ? '第一年' : '每年'}領起始資產的 ${formatPercent(summary.safeRate)}`} />
          <Stat label={`${years} 年後還剩`} value={formatWan(summary.medianEnd * initial)} note="運氣普通時" />
          <Stat label="運氣最差的一成"
            value={summary.unluckyYear === null ? `也能領滿 ${years} 年` : `第 ${summary.unluckyYear} 年前後領完`}
            note={summary.unluckyYear === null ? '領不滿的機會不到一成' : '有些情況會更早'} />
        </div>
        <FanChart fan={analysis.fan} initial={initial} portfolio={PORTFOLIOS[portfolioIndex]} />
        {analysis.income && (
          <IncomeChart income={analysis.income} freq={freq} scale={initial} portfolio={PORTFOLIOS[portfolioIndex]} />
        )}
        <MethodTable methods={analysis.methods} rule={rule} years={years} freq={freq} scale={initial}
          note="第一年領一樣多，差別在之後會不會隨市場增減" />
        <div className="grid min-w-0 gap-6 xl:grid-cols-2">
          <SurvivalChart summaries={analysis.summaries} selected={portfolioIndex} />
          <RateChart curve={analysis.rateCurve} rate={annualRate} initial={initial} freq={freq} years={years} selected={portfolioIndex} rule={rule} />
        </div>
        <ComparisonTable request={request} summaries={analysis.summaries} />
        <p className="border-t border-border pt-4 text-xs text-muted">
          提領在每{freq === 12 ? '月月' : '年年'}初。結果取決於你選的報酬假設，過去的報酬不代表以後也一樣。VT 的預設報酬已扣 30% 美股股息稅，其他稅費未計；「各半」每年年初調回一半一半。
        </p>
      </div>
    </div>
  );
}

function ComparisonTable({ request, summaries }: { request: SimulationRequest; summaries: PortfolioSummary[] }): ReactElement {
  const { initial, rule, params: { market, freq, years } } = request;
  const row = (label: string, read: (summary: PortfolioSummary, index: number) => string): { label: string; cells: string[] } =>
    ({ label, cells: summaries.map(read) });
  return (
    <CompareTable
      title="三種買法比一比"
      corner="同樣的提領方式"
      columns={PORTFOLIOS}
      selected={request.portfolioIndex}
      rows={[
        row(`領滿 ${years} 年`, (s) => formatChance(s.success)),
        row(`九成把握${spendLabel(rule, freq)}可領`, (s) => formatWan((s.safeRate * initial) / freq)),
        row('最後剩下（運氣普通）', (s) => formatWan(s.medianEnd * initial)),
        row('年報酬（扣掉物價）', (_, i) =>
          formatPercent((1 + blendedGrowth(market, PORTFOLIOS[i].twWeight)) / (1 + market.inflation) - 1)),
        row('一年跌超過 20%', (s) => formatChance(s.badYearChance)),
        row('頭兩年連跌時領不滿', (s) => (s.badStartFailure === null ? '沒發生' : formatChance(s.badStartFailure))),
      ]}
    />
  );
}
