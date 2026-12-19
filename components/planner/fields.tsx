'use client';

import { useId, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

interface ControlPanelProps {
  answer?: ReactNode; // 手機上固定在頂端的答案
  children: ReactNode;
}

// 桌面固定在左側，調整時右邊結果不會捲走；平板排成兩欄，手機單欄
export function ControlPanel({ answer, children }: ControlPanelProps): ReactElement {
  return (
    <div className="min-w-0 lg:sticky lg:top-4 lg:-ml-1 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto lg:border-r lg:border-border lg:py-1 lg:pl-1 lg:pr-5 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
      {answer}
      <div className="grid gap-x-10 gap-y-5 pt-3 sm:grid-cols-2 lg:grid-cols-1 lg:pt-0">{children}</div>
    </div>
  );
}

export function ControlGroup({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="min-w-0 space-y-2 lg:border-t lg:border-border lg:pt-4 lg:first:border-t-0 lg:first:pt-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

interface NumberInputProps {
  label?: string; // 沒有可見標籤時給讀屏用
  id?: string;
  value: number;
  range: readonly [number, number]; // 可輸入的上下限
  onChange: (value: number) => void;
  decimals?: number;
  className?: string;
}

export function NumberInput({ label, id, value, range, onChange, decimals = 0, className = 'w-20' }: NumberInputProps): ReactElement {
  // 打字途中保留原始文字，避免清空或輸入小數點時被格式化打斷
  const [draft, setDraft] = useState<string | null>(null);
  const [min, max] = range;

  const type = (text: string): void => {
    setDraft(text);
    const next = Number(text);
    if (text.trim() !== '' && Number.isFinite(next) && next >= min && next <= max) onChange(next);
  };
  const finish = (): void => {
    const next = Number(draft);
    if (draft !== null && draft.trim() !== '' && Number.isFinite(next)) {
      const clamped = Math.min(max, Math.max(min, next));
      if (clamped !== next) onChange(clamped);
    }
    setDraft(null);
  };

  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step="any"
      value={draft ?? String(Number(value.toFixed(decimals)))}
      onChange={(event) => type(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={finish}
      className={`no-spinner value-input ${className}`}
    />
  );
}

interface NumberFieldProps {
  label: string;
  unit: string;
  value: number;
  range: readonly [number, number];
  onChange: (value: number) => void;
  slider: { min: number; max: number; step: number };
  decimals?: number;
  aside?: ReactNode; // 標籤旁的小字或還原鈕
  hint?: ReactNode;
}

export function NumberField({ label, unit, value, range, onChange, slider, decimals, aside, hint }: NumberFieldProps): ReactElement {
  const id = useId();
  const position = Math.min(slider.max, Math.max(slider.min, value));
  const fill = slider.max > slider.min ? ((position - slider.min) / (slider.max - slider.min)) * 100 : 0;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="shrink-0 text-sm">{label}</label>
        <span className="min-w-0 flex-1 truncate text-xs text-muted">{aside}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          <NumberInput id={id} value={value} range={range} decimals={decimals} onChange={onChange} />
          <span className="w-4 text-sm text-muted">{unit}</span>
        </span>
      </div>
      <input
        type="range"
        aria-label={`${label}滑桿`}
        min={slider.min}
        max={slider.max}
        step={slider.step}
        value={position}
        onChange={(event) => onChange(Number(event.target.value))}
        className="slider"
        style={{ '--fill': `${fill}%` } as CSSProperties}
      />
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

interface SegmentedProps<T extends string | number> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  // tabs：切換頁面；row：設定項，標籤在左；fill：設定項，占滿整列不顯示標籤
  layout: 'tabs' | 'row' | 'fill';
}

export function Segmented<T extends string | number>({ label, options, value, onChange, layout }: SegmentedProps<T>): ReactElement {
  const isTabs = layout === 'tabs';
  const size = isTabs ? 'min-h-9 px-3' : 'min-h-7 px-2.5 pointer-coarse:min-h-9';
  const active = isTabs ? 'bg-primary text-white' : 'bg-primary/20 text-foreground ring-1 ring-inset ring-primary/60';
  const group = (
    <div role="group" aria-label={label}
      className={`flex rounded-lg border border-border p-0.5 ${layout === 'row' ? 'shrink-0' : ''}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`flex-1 whitespace-nowrap rounded-md text-sm font-medium transition-colors ${size} ${FOCUS} ${
            option.value === value ? active : 'text-muted hover:text-foreground'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
  if (layout !== 'row') return group;
  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <span className="text-sm" aria-hidden="true">{label}</span>
      {group}
    </div>
  );
}

export function TextButton({ children, onClick }: { children: ReactNode; onClick: () => void }): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-6 rounded text-xs text-primary underline-offset-2 hover:underline ${FOCUS}`}
    >
      {children}
    </button>
  );
}

// 改過預設值後才出現；文字就是會還原成的值
export function ResetButton({ label, children, onClick }: { label: string; children: ReactNode; onClick: () => void }): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`-outline-offset-2! inline-flex min-h-6 items-center gap-1 rounded px-1 text-xs text-primary hover:underline pointer-coarse:min-h-9 ${FOCUS}`}
    >
      <RotateCcw className="h-3 w-3" aria-hidden="true" />
      {children}
    </button>
  );
}

// 手機上輸入與結果分成上下兩段，捲動調整時把答案固定在頂端；完整結果在下方，故對讀屏隱藏
export function StickyAnswer({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div aria-hidden="true"
      className="sticky top-0 z-10 -mx-3 flex items-baseline justify-between gap-3 border-b border-border bg-card px-3 py-2.5 sm:-mx-4 sm:px-4 lg:hidden">
      <span className="text-sm text-muted">{label}</span>
      <span className="text-lg font-bold">{value}</span>
    </div>
  );
}

// 與績效分析的數字卡同一外觀
export function Stat({ label, value, note }: { label: string; value: string; note?: string }): ReactElement {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-background p-3 sm:p-4">
      <p className="mb-1 text-xs text-muted">{label}</p>
      <p className="text-lg font-bold sm:text-xl">{value}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}
