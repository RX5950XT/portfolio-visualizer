'use client';

import type { ReactElement } from 'react';
import { ChevronDown } from 'lucide-react';
import { ControlGroup, NumberInput, Segmented } from '@/components/planner/fields';
import { formatPercent } from '@/components/planner/format';
import { CrashToggle } from '@/components/planner/plan-fields';
import { blendedGrowth, isSameMarket, PORTFOLIOS, PRESETS, type Market } from '@/lib/planner/assumptions';
import { LIMITS, type PlannerSettings } from '@/lib/planner/settings';

interface Props {
  settings: PlannerSettings;
  onChange: (patch: Partial<PlannerSettings>) => void;
  hasCrash?: boolean; // 定期定額用固定報酬，沒有股災情境
}

interface PercentInputProps {
  label: string;
  value: number;
  range: readonly [number, number];
  onChange: (value: number) => void;
}

function PercentInput({ label, value, range, onChange }: PercentInputProps): ReactElement {
  return (
    <NumberInput label={label} decimals={2} value={value * 100} range={[range[0] * 100, range[1] * 100]}
      onChange={(next) => onChange(next / 100)} className="w-full" />
  );
}

export default function AssumptionsEditor({ settings, onChange, hasCrash }: Props): ReactElement {
  const { market } = settings;
  const preset = PRESETS.find((item) => isSameMarket(item.market, market));
  const portfolio = PORTFOLIOS.find(({ id }) => id === settings.portfolio) ?? PORTFOLIOS[0];

  return (
    <ControlGroup title="投資假設">
      <Segmented layout="row" label="買什麼" value={settings.portfolio}
        options={PORTFOLIOS.map(({ id, label }) => ({ value: id, label }))}
        onChange={(id) => onChange({ portfolio: id })} />
      <Segmented layout="row" label="報酬" value={preset?.id ?? null}
        options={PRESETS.map(({ id, label }) => ({ value: id, label }))}
        onChange={(id) => onChange({ market: PRESETS.find((item) => item.id === id)?.market ?? market })} />
      {hasCrash && <CrashToggle settings={settings} onChange={onChange} />}
      {/* 左欄可能已到螢幕底，展開後捲到看得見 */}
      <details className="group" onToggle={(event) => {
        if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: 'nearest' });
      }}>
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 rounded text-xs text-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
          <span>年報酬 {formatPercent(blendedGrowth(market, portfolio.twWeight))}，物價漲 {formatPercent(market.inflation)}</span>
          <span className="flex shrink-0 items-center gap-1">
            自己改
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
          </span>
        </summary>
        <MarketTable market={market} onChange={(next) => onChange({ market: next })} />
        <p className="mt-3 text-xs text-muted">{preset ? preset.note : '目前使用自訂數字。'}</p>
      </details>
    </ControlGroup>
  );
}

function MarketTable({ market, onChange }: { market: Market; onChange: (market: Market) => void }): ReactElement {
  const assets = [{ key: 'tw', label: '0050' }, { key: 'vt', label: 'VT' }] as const;
  return (
    <div className="mt-1 grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-x-2 gap-y-1.5 text-sm">
      <span className="text-xs text-muted">單位 %</span>
      <span className="pr-2 text-right text-xs text-muted" aria-hidden="true">年報酬</span>
      <span className="pr-2 text-right text-xs text-muted" aria-hidden="true">波動率</span>
      {assets.map(({ key, label }) => (
        <div key={key} className="contents">
          <span aria-hidden="true">{label}</span>
          <PercentInput label={`${label} 年報酬`} value={market[key].growth} range={LIMITS.growth}
            onChange={(growth) => onChange({ ...market, [key]: { ...market[key], growth } })} />
          <PercentInput label={`${label} 波動率`} value={market[key].volatility} range={LIMITS.volatility}
            onChange={(volatility) => onChange({ ...market, [key]: { ...market[key], volatility } })} />
        </div>
      ))}
      <span className="col-span-2" aria-hidden="true">兩者同漲同跌程度</span>
      <PercentInput label="兩者同漲同跌程度" value={market.correlation} range={LIMITS.correlation}
        onChange={(correlation) => onChange({ ...market, correlation })} />
      <span className="col-span-2" aria-hidden="true">物價年漲幅</span>
      <PercentInput label="物價年漲幅" value={market.inflation} range={LIMITS.inflation}
        onChange={(inflation) => onChange({ ...market, inflation })} />
    </div>
  );
}
