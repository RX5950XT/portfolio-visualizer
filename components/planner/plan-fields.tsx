import type { ReactElement } from 'react';
import { BAND_HINT, RULE_OPTIONS, spendLabel } from '@/components/planner/compare-table';
import { NumberField, ResetButton, Segmented } from '@/components/planner/fields';
import { formatPercent, formatWan } from '@/components/planner/format';
import { LIMITS, type PlannerSettings } from '@/lib/planner/settings';

// 存錢與提領的輸入欄位，分開試算與「存到領」共用同一組設定

interface FieldsProps {
  settings: PlannerSettings;
  onChange: (patch: Partial<PlannerSettings>) => void;
}

const DEFAULT_RATE = 0.04;

export const defaultSpend = (assets: number): number => assets * DEFAULT_RATE;

interface AssetsFieldProps {
  label: string;
  value: number | null; // null = 跟著目前總資產
  currentAssets: number;
  range: readonly [number, number];
  slider: { min: number; max: number; step: number };
  onChange: (value: number | null) => void;
}

export function AssetsField({ label, value, currentAssets, range, slider, onChange }: AssetsFieldProps): ReactElement {
  const current = Math.max(range[0], currentAssets);
  return (
    <NumberField label={label} unit="萬" value={value ?? current} decimals={1} range={range} slider={slider} onChange={onChange}
      aside={value === null ? '目前總資產' : (
        <ResetButton label={`改回目前總資產 ${formatWan(current)}`} onClick={() => onChange(null)}>目前 {formatWan(current)}</ResetButton>
      )} />
  );
}

export function SavingFields({ settings, currentAssets, onChange }: FieldsProps & { currentAssets: number }): ReactElement {
  return (
    <>
      <AssetsField label="現在有" value={settings.saveInitial} currentAssets={currentAssets} range={LIMITS.money}
        slider={{ min: 0, max: 3000, step: 10 }} onChange={(saveInitial) => onChange({ saveInitial })} />
      <NumberField label="每月投入" unit="萬" value={settings.monthly} decimals={2} range={LIMITS.money}
        slider={{ min: 0, max: 20, step: 0.1 }} onChange={(monthly) => onChange({ monthly })} />
      <NumberField label="每年多投入" unit="%" value={settings.annualRaise * 100} decimals={1}
        range={[0, LIMITS.raise[1] * 100]} slider={{ min: 0, max: 20, step: 0.5 }}
        onChange={(raise) => onChange({ annualRaise: raise / 100 })} />
      <NumberField label="投入幾年" unit="年" value={settings.saveYears} range={LIMITS.years}
        slider={{ min: 1, max: LIMITS.years[1], step: 1 }}
        onChange={(years) => onChange({ saveYears: Math.round(years) })} />
    </>
  );
}

interface SpendingFieldsProps extends FieldsProps {
  spendKey: 'annualSpend' | 'lifeSpend';
  base: number; // 提領開始時的資產，用來換算提領率與 4% 預設值
  baseLabel: string;
}

export function SpendingFields({ settings, spendKey, base, baseLabel, onChange }: SpendingFieldsProps): ReactElement {
  const { freq, rule } = settings;
  const annualSpend = settings[spendKey] ?? defaultSpend(base);
  return (
    <>
      <Segmented layout="row" label="怎麼領" value={rule} options={RULE_OPTIONS} onChange={(next) => onChange({ rule: next })} />
      {rule === 'band' && <p className="text-xs text-muted">{BAND_HINT}</p>}
      <Segmented layout="row" label="多久領一次" value={freq}
        options={[{ value: 1, label: '每年' }, { value: 12, label: '每月' }]}
        onChange={(next) => onChange({ freq: next })} />
      <NumberField label={`${spendLabel(rule, freq)}領`} unit="萬" value={annualSpend / freq} decimals={2}
        range={[LIMITS.money[0], LIMITS.money[1] / freq]}
        slider={{ min: 0, max: Math.ceil((base * 0.15) / freq), step: freq === 12 ? 0.1 : 1 }}
        onChange={(amount) => onChange({ [spendKey]: amount * freq })}
        aside={settings[spendKey] !== null && (
          <ResetButton label={`改回${baseLabel}的 4%`} onClick={() => onChange({ [spendKey]: null })}>4%</ResetButton>
        )}
        hint={[
          freq === 12 ? `一年共 ${formatWan(annualSpend)}` : `平均每月 ${formatWan(annualSpend / 12)}`,
          ...(base > 0 ? [`${baseLabel}的 ${formatPercent(annualSpend / base)}`] : []),
        ].join('，')} />
      <NumberField label="要領幾年" unit="年" value={settings.spendYears} range={LIMITS.spendYears}
        slider={{ min: LIMITS.spendYears[0], max: LIMITS.spendYears[1], step: 1 }}
        onChange={(years) => onChange({ spendYears: Math.round(years) })} />
    </>
  );
}

export function CrashToggle({ settings, onChange }: FieldsProps): ReactElement {
  return (
    <label className="flex min-h-8 cursor-pointer items-center justify-between gap-3 text-sm pointer-coarse:min-h-11">
      <span>加入股災 <span className="text-xs text-muted">每年 10% 機率大跌</span></span>
      <input type="checkbox" role="switch" checked={settings.crash}
        onChange={(event) => onChange({ crash: event.target.checked })} className="switch" />
    </label>
  );
}
