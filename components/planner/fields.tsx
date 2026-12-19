'use client';

import { useId, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

interface NumberFieldProps {
  label: string;
  unit: string;
  value: number;
  range: readonly [number, number]; // 可輸入的上下限
  onChange: (value: number) => void;
  slider?: { min: number; max: number; step: number };
  decimals?: number;
  hint?: ReactNode;
}

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

export function NumberField({ label, unit, value, range, onChange, slider, decimals = 0, hint }: NumberFieldProps): ReactElement {
  const id = useId();
  // 打字途中保留原始文字，避免清空或輸入小數點時被格式化打斷
  const [draft, setDraft] = useState<string | null>(null);
  const [min, max] = range;
  const shown = String(Number(value.toFixed(decimals)));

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
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm">{label}</label>
        <span className="flex shrink-0 items-center gap-1.5">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step="any"
            value={draft ?? shown}
            onChange={(event) => type(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={finish}
            className="no-spinner h-10 w-24 text-right text-base font-semibold tabular-nums"
          />
          <span className="w-5 text-sm text-muted">{unit}</span>
        </span>
      </div>
      {slider && (
        <input
          type="range"
          aria-label={`${label}滑桿`}
          min={slider.min}
          max={slider.max}
          step={slider.step}
          value={Math.min(slider.max, Math.max(slider.min, value))}
          onChange={(event) => { setDraft(null); onChange(Number(event.target.value)); }}
          className={`block h-8 w-full cursor-pointer border-0! bg-transparent! p-0! accent-primary scheme-dark ${FOCUS}`}
        />
      )}
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}

interface SegmentedProps<T extends string | number> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  hideLabel?: boolean;
}

export function Segmented<T extends string | number>({ label, options, value, onChange, hideLabel }: SegmentedProps<T>): ReactElement {
  return (
    <div className="min-w-0">
      {!hideLabel && <p className="mb-1.5 text-sm" aria-hidden="true">{label}</p>}
      <div role="group" aria-label={label} className="flex rounded-lg border border-border p-0.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={`min-h-9 flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors ${FOCUS} ${
              option.value === value ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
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
