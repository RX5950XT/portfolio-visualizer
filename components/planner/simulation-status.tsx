import type { ReactElement, ReactNode } from 'react';
import { Dices, RefreshCw } from 'lucide-react';
import { formatChance } from '@/components/planner/format';

// 固定種子：同樣的條件每次打開都得到同樣的答案
export const FIRST_SEED = 20261219;
export const randomSeed = (): number => Math.floor(Math.random() * 2 ** 31);

interface SimulationStatusProps {
  pending: boolean;
  failed: boolean;
  ready: boolean;
  retry: () => void;
  children: ReactNode;
}

export function SimulationStatus({ pending, failed, ready, retry, children }: SimulationStatusProps): ReactElement {
  return (
    <div className="min-w-0" aria-busy={pending}>
      {failed ? (
        <div className="flex h-64 flex-col items-center justify-center gap-3 text-center text-sm" role="alert">
          <p>模擬沒有跑完，可能是裝置記憶體不足。可以少算幾年再試。</p>
          <button type="button" onClick={retry} className="btn-primary min-h-11 text-sm">再算一次</button>
        </div>
      ) : !ready ? (
        <div className="flex h-64 flex-col items-center justify-center gap-3 text-sm text-muted" role="status">
          <RefreshCw className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          正在模擬 10 萬種未來
        </div>
      ) : children}
    </div>
  );
}

function verdict(success: number): { text: string; className: string } {
  if (success >= 0.9) return { text: '把握高', className: 'text-up' };
  if (success >= 0.75) return { text: '有風險', className: 'text-foreground' };
  return { text: '很可能不夠', className: 'text-down' };
}

interface SuccessHeadlineProps {
  years: number;
  success: number;
  note: string;
  pending: boolean;
  onResample: () => void;
}

export function SuccessHeadline({ years, success, note, pending, onResample }: SuccessHeadlineProps): ReactElement {
  const { text, className } = verdict(success);
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0" aria-live="polite">
        <p className="text-sm text-muted">能領滿 {years} 年的機會</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
          <span className={`text-3xl font-bold sm:text-4xl ${className}`}>{formatChance(success)}</span>
          <span className="text-sm font-medium">{text}</span>
        </p>
        <p className="mt-1 text-sm text-muted">{note}</p>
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
  );
}
