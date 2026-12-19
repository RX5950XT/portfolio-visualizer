'use client';

import { useState } from 'react';
import type { ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import AssumptionsEditor from '@/components/planner/AssumptionsEditor';
import { NumberField, Segmented, StickyAnswer, TextButton } from '@/components/planner/fields';
import { formatChance, formatPercent, formatWan } from '@/components/planner/format';
import { useSimulation } from '@/components/planner/useSimulation';
import WithdrawalResults from '@/components/planner/WithdrawalResults';
import { PORTFOLIOS } from '@/lib/planner/assumptions';
import { LIMITS, type PlannerSettings } from '@/lib/planner/settings';

interface Props {
  settings: PlannerSettings;
  currentAssets: number; // 萬元
  onChange: (patch: Partial<PlannerSettings>) => void;
}

const DEFAULT_RATE = 0.04;
// 固定種子：同樣的條件每次打開都得到同樣的答案
const FIRST_SEED = 20261219;

export default function WithdrawalView({ settings, currentAssets, onChange }: Props): ReactElement {
  const [seed, setSeed] = useState(FIRST_SEED);
  const { freq } = settings;
  const portfolioIndex = PORTFOLIOS.findIndex(({ id }) => id === settings.portfolio);
  const initial = settings.spendInitial ?? Math.max(LIMITS.startMoney[0], currentAssets);
  const annualSpend = settings.annualSpend ?? initial * DEFAULT_RATE;
  const rate = annualSpend / initial;
  const { response, pending, failed, retry } = useSimulation({
    params: { market: settings.market, crash: settings.crash, years: settings.spendYears, freq, seed },
    annualRate: rate,
    portfolioIndex,
    initial,
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <StickyAnswer label={`能領滿 ${settings.spendYears} 年的機會`}
          value={pending || !response?.analysis ? '計算中' : formatChance(response.analysis.summaries[portfolioIndex].success)} />
        <NumberField label="開始提領時有" unit="萬" value={initial} decimals={1} range={LIMITS.startMoney}
          slider={{ min: 100, max: 5000, step: 10 }} onChange={(spendInitial) => onChange({ spendInitial })}
          hint={settings.spendInitial === null
            ? '自動帶入目前總資產'
            : <TextButton onClick={() => onChange({ spendInitial: null })}>改回目前總資產 {formatWan(currentAssets)}</TextButton>} />
        <Segmented label="多久領一次" value={freq}
          options={[{ value: 1, label: '每年年初' }, { value: 12, label: '每月月初' }]}
          onChange={(next) => onChange({ freq: next })} />
        <NumberField label={freq === 12 ? '每月領' : '每年領'} unit="萬" value={annualSpend / freq} decimals={2}
          range={[LIMITS.money[0], LIMITS.money[1] / freq]}
          slider={{ min: 0, max: Math.ceil((initial * 0.15) / freq), step: freq === 12 ? 0.1 : 1 }}
          onChange={(amount) => onChange({ annualSpend: amount * freq })}
          hint={(
            <>
              {freq === 12 ? `一年共 ${formatWan(annualSpend)}` : `平均每月 ${formatWan(annualSpend / 12)}`}
              ，每年領起始資產的 {formatPercent(rate)}
              {settings.annualSpend !== null && (
                <span className="ml-2"><TextButton onClick={() => onChange({ annualSpend: null })}>改回 4%</TextButton></span>
              )}
            </>
          )} />
        <NumberField label="要領幾年" unit="年" value={settings.spendYears} range={LIMITS.spendYears}
          slider={{ min: LIMITS.spendYears[0], max: LIMITS.spendYears[1], step: 1 }}
          onChange={(years) => onChange({ spendYears: Math.round(years) })} />
        <AssumptionsEditor settings={settings} onChange={onChange} />
        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
          <input type="checkbox" checked={settings.crash}
            onChange={(event) => onChange({ crash: event.target.checked })}
            className="mt-0.5 h-5 w-5 shrink-0 accent-primary scheme-dark" />
          <span>
            加入股災
            <span className="block text-xs text-muted">每年 10% 機率突然大跌，長期平均不變</span>
          </span>
        </label>
      </div>

      <div className="min-w-0" aria-busy={pending}>
        {failed ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 text-center text-sm" role="alert">
            <p>模擬沒有跑完，可能是裝置記憶體不足。可以少算幾年再試。</p>
            <button type="button" onClick={retry} className="btn-primary min-h-11 text-sm">再算一次</button>
          </div>
        ) : !response?.analysis ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 text-sm text-muted" role="status">
            <RefreshCw className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
            正在模擬 10 萬種未來
          </div>
        ) : (
          <WithdrawalResults request={response.request} analysis={response.analysis} pending={pending}
            onResample={() => setSeed(Math.floor(Math.random() * 2 ** 31))} />
        )}
      </div>
    </div>
  );
}
