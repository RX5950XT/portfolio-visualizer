'use client';

import { useState } from 'react';
import type { ReactElement } from 'react';
import AssumptionsEditor from '@/components/planner/AssumptionsEditor';
import { ControlGroup, ControlPanel, StickyAnswer } from '@/components/planner/fields';
import { formatChance } from '@/components/planner/format';
import { AssetsField, defaultSpend, SpendingFields } from '@/components/planner/plan-fields';
import { FIRST_SEED, randomSeed, SimulationStatus } from '@/components/planner/simulation-status';
import { useSimulation } from '@/components/planner/useSimulation';
import WithdrawalResults from '@/components/planner/WithdrawalResults';
import { PORTFOLIOS } from '@/lib/planner/assumptions';
import { LIMITS, type PlannerSettings } from '@/lib/planner/settings';

interface Props {
  settings: PlannerSettings;
  currentAssets: number; // 萬元
  onChange: (patch: Partial<PlannerSettings>) => void;
}

export default function WithdrawalView({ settings, currentAssets, onChange }: Props): ReactElement {
  const [seed, setSeed] = useState(FIRST_SEED);
  const { freq } = settings;
  const portfolioIndex = PORTFOLIOS.findIndex(({ id }) => id === settings.portfolio);
  const initial = settings.spendInitial ?? Math.max(LIMITS.startMoney[0], currentAssets);
  const annualSpend = settings.annualSpend ?? defaultSpend(initial);
  const rate = annualSpend / initial;
  const { response, pending, failed, retry } = useSimulation({
    kind: 'spend',
    params: { market: settings.market, crash: settings.crash, years: settings.spendYears, freq, seed },
    rule: settings.rule,
    annualRate: rate,
    portfolioIndex,
    initial,
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <ControlPanel answer={(
        <StickyAnswer label={`能領滿 ${settings.spendYears} 年的機會`}
          value={pending || !response?.analysis ? '計算中' : formatChance(response.analysis.summaries[portfolioIndex].success)} />
      )}>
        <ControlGroup title="提領">
          <AssetsField label="開始提領時有" value={settings.spendInitial} currentAssets={currentAssets} range={LIMITS.startMoney}
            slider={{ min: 100, max: 5000, step: 10 }} onChange={(spendInitial) => onChange({ spendInitial })} />
          <SpendingFields settings={settings} spendKey="annualSpend" base={initial} baseLabel="起始資產" onChange={onChange} />
        </ControlGroup>
        <AssumptionsEditor settings={settings} onChange={onChange} hasCrash />
      </ControlPanel>

      <SimulationStatus pending={pending} failed={failed} ready={Boolean(response?.analysis)} retry={retry}>
        {response?.analysis && (
          <WithdrawalResults request={response.request} analysis={response.analysis} pending={pending}
            onResample={() => setSeed(randomSeed())} />
        )}
      </SimulationStatus>
    </div>
  );
}
