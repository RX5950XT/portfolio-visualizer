'use client';

import { useState } from 'react';
import type { ReactElement } from 'react';
import AssumptionsEditor from '@/components/planner/AssumptionsEditor';
import { MethodTable, spendLabel } from '@/components/planner/compare-table';
import { ControlGroup, ControlPanel, Stat, StickyAnswer } from '@/components/planner/fields';
import { formatChance, formatPercent, formatWan } from '@/components/planner/format';
import { defaultSpend, SavingFields, SpendingFields } from '@/components/planner/plan-fields';
import { FIRST_SEED, randomSeed, SimulationStatus, SuccessHeadline } from '@/components/planner/simulation-status';
import { useSimulation } from '@/components/planner/useSimulation';
import { FanChart, IncomeChart } from '@/components/planner/withdrawal-charts';
import { accumulate } from '@/lib/planner/accumulation';
import { blendedGrowth, PORTFOLIOS } from '@/lib/planner/assumptions';
import type { LifetimeAnalysis } from '@/lib/planner/lifetime';
import type { PlannerSettings } from '@/lib/planner/settings';
import type { LifetimeRequest } from '@/lib/planner/simulation-client';

interface Props {
  settings: PlannerSettings;
  currentAssets: number; // 萬元
  onChange: (patch: Partial<PlannerSettings>) => void;
}

export default function LifetimeView({ settings, currentAssets, onChange }: Props): ReactElement {
  const [seed, setSeed] = useState(FIRST_SEED);
  const { market, crash, monthly, annualRaise, saveYears, spendYears, freq } = settings;
  const portfolio = PORTFOLIOS.find(({ id }) => id === settings.portfolio) ?? PORTFOLIOS[0];
  const initial = settings.saveInitial ?? currentAssets;
  // 4% 預設值用固定報酬估退休資產，不必等模擬跑完
  const expected = accumulate({
    initial, monthly, annualRaise, years: saveYears,
    growth: blendedGrowth(market, portfolio.twWeight), inflation: market.inflation,
  })[saveYears].realValue;
  const annualSpend = settings.lifeSpend ?? defaultSpend(expected);
  const { response, pending, failed, retry } = useSimulation<LifetimeRequest>({
    kind: 'life',
    params: { market, crash, twWeight: portfolio.twWeight, saveYears, annualRaise, spendYears, freq, seed },
    rule: settings.rule,
    amounts: { initial, monthly, annualSpend, spendRate: expected > 0 ? annualSpend / expected : 0 },
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <ControlPanel answer={(
        <StickyAnswer label={`存 ${saveYears} 年，能領滿 ${spendYears} 年的機會`}
          value={pending || !response?.analysis ? '計算中' : formatChance(response.analysis.success)} />
      )}>
        <ControlGroup title="存錢">
          <SavingFields settings={settings} currentAssets={currentAssets} onChange={onChange} />
        </ControlGroup>
        <ControlGroup title="提領">
          <SpendingFields settings={settings} spendKey="lifeSpend" base={expected} baseLabel="退休時資產" onChange={onChange} />
        </ControlGroup>
        <AssumptionsEditor settings={settings} onChange={onChange} hasCrash />
      </ControlPanel>

      <SimulationStatus pending={pending} failed={failed} ready={Boolean(response?.analysis)} retry={retry}>
        {response?.analysis && (
          <LifetimeResults request={response.request} analysis={response.analysis} pending={pending}
            onResample={() => setSeed(randomSeed())} />
        )}
      </SimulationStatus>
    </div>
  );
}

interface ResultsProps {
  request: LifetimeRequest;
  analysis: LifetimeAnalysis;
  pending: boolean;
  onResample: () => void;
}

function LifetimeResults({ request, analysis, pending, onResample }: ResultsProps): ReactElement {
  const { saveYears, spendYears, freq, twWeight } = request.params;
  const { rule, amounts: { spendRate } } = request;
  const { retire, unluckyYear, income, methods } = analysis;
  const isBand = rule === 'band';
  const portfolio = PORTFOLIOS.find((item) => item.twWeight === twWeight) ?? PORTFOLIOS[0];
  return (
    <div className="space-y-6">
      <SuccessHeadline years={spendYears} success={analysis.success} pending={pending} onResample={onResample}
        note={`模擬 10 萬種未來，存錢和提領都有好有壞。金額都是今天的購買力，提領會跟著物價調高。${
          isBand ? `退休時不管存到多少，都從資產的 ${formatPercent(spendRate)} 開始領，所以存得好不好主要影響領多少。` : ''}`} />
      <div className={`space-y-6 transition-opacity ${pending ? 'opacity-50 delay-500' : ''}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label={`${saveYears} 年後開始提領時有`} value={formatWan(retire.p50)}
            note={`運氣很差 ${formatWan(retire.p10)}，很好 ${formatWan(retire.p90)}`} />
          <Stat label={`九成把握，${spendLabel(rule, freq)}最多領`} value={formatWan(methods[rule].safeFirst / freq)}
            note={isBand ? `退休時資產的 ${formatPercent(methods.band.safeFirst / retire.p50)}，這是存錢運氣普通時` : '不管退休時存到多少都領這麼多'} />
          <Stat label={`再過 ${spendYears} 年還剩`} value={formatWan(methods[rule].medianEnd)} note="運氣普通時" />
          <Stat label="運氣最差的一成"
            value={unluckyYear === null ? `也能領滿 ${spendYears} 年` : `提領第 ${unluckyYear} 年前後領完`}
            note={unluckyYear === null ? '領不滿的機會不到一成' : '有些情況會更早'} />
        </div>
        <FanChart fan={analysis.fan} initial={1} portfolio={portfolio} retireYear={saveYears} />
        {isBand && <IncomeChart income={income} freq={freq} scale={1} portfolio={portfolio} />}
        <MethodTable methods={methods} rule={rule} years={spendYears} freq={freq} scale={1}
          note="固定金額不管存到多少都領一樣多；上下限法按退休時的實際資產決定，表中第一年可領是存錢運氣普通時的金額" />
        <p className="border-t border-border pt-4 text-xs text-muted">
          投入在每月月初，提領在每{freq === 12 ? '月月' : '年年'}初。結果取決於你選的報酬假設，過去的報酬不代表以後也一樣。VT 的預設報酬已扣 30% 美股股息稅，其他稅費未計。
        </p>
      </div>
    </div>
  );
}
