'use client';

import type { ReactElement } from 'react';
import { NumberField, Segmented } from '@/components/planner/fields';
import { formatPercent } from '@/components/planner/format';
import { blendedGrowth, isSameMarket, PORTFOLIOS, PRESETS, type Market } from '@/lib/planner/assumptions';
import { LIMITS, type PlannerSettings } from '@/lib/planner/settings';

interface Props {
  settings: PlannerSettings;
  onChange: (patch: Partial<PlannerSettings>) => void;
}

interface PercentFieldProps {
  label: string;
  value: number;
  range: readonly [number, number];
  onChange: (value: number) => void;
}

function PercentField({ label, value, range, onChange }: PercentFieldProps): ReactElement {
  return (
    <NumberField
      label={label}
      unit="%"
      decimals={2}
      value={value * 100}
      range={[range[0] * 100, range[1] * 100]}
      onChange={(next) => onChange(next / 100)}
    />
  );
}

export default function AssumptionsEditor({ settings, onChange }: Props): ReactElement {
  const { market } = settings;
  const preset = PRESETS.find((item) => isSameMarket(item.market, market));
  const portfolio = PORTFOLIOS.find(({ id }) => id === settings.portfolio) ?? PORTFOLIOS[0];
  const setMarket = (patch: Partial<Market>): void => onChange({ market: { ...market, ...patch } });

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <Segmented
        label="買什麼"
        value={settings.portfolio}
        options={PORTFOLIOS.map(({ id, label }) => ({ value: id, label }))}
        onChange={(id) => onChange({ portfolio: id })}
      />
      <Segmented
        label="報酬假設"
        value={preset?.id ?? null}
        options={PRESETS.map(({ id, label }) => ({ value: id, label }))}
        onChange={(id) => onChange({ market: PRESETS.find((item) => item.id === id)?.market ?? market })}
      />
      <p className="text-xs text-muted">
        <span className="text-foreground">
          年報酬 {formatPercent(blendedGrowth(market, portfolio.twWeight))}，物價每年漲 {formatPercent(market.inflation)}。
        </span>
        {preset ? preset.note : '目前使用自訂數字。'}
      </p>
      <details>
        <summary className="min-h-9 cursor-pointer py-2 text-sm text-muted hover:text-foreground">自己改數字</summary>
        <div className="space-y-2 pt-2">
          <PercentField label="0050 年報酬" value={market.tw.growth} range={LIMITS.growth}
            onChange={(growth) => setMarket({ tw: { ...market.tw, growth } })} />
          <PercentField label="0050 波動率" value={market.tw.volatility} range={LIMITS.volatility}
            onChange={(volatility) => setMarket({ tw: { ...market.tw, volatility } })} />
          <PercentField label="VT 年報酬" value={market.vt.growth} range={LIMITS.growth}
            onChange={(growth) => setMarket({ vt: { ...market.vt, growth } })} />
          <PercentField label="VT 波動率" value={market.vt.volatility} range={LIMITS.volatility}
            onChange={(volatility) => setMarket({ vt: { ...market.vt, volatility } })} />
          <PercentField label="兩者同漲同跌程度" value={market.correlation} range={LIMITS.correlation}
            onChange={(correlation) => setMarket({ correlation })} />
          <PercentField label="物價年漲幅" value={market.inflation} range={LIMITS.inflation}
            onChange={(inflation) => setMarket({ inflation })} />
        </div>
      </details>
    </div>
  );
}
