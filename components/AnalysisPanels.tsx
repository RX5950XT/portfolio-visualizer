'use client';

import { useRef, useSyncExternalStore } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { Activity, BarChart3, Briefcase, Calculator, Coins, History, Layers, RefreshCw } from 'lucide-react';

function LoadingPanel(): ReactElement {
  return <div className="flex h-32 items-center justify-center" role="status" aria-label="載入分析資料"><RefreshCw className="h-5 w-5 animate-spin text-primary" /></div>;
}

const MetricsPanel = dynamic(() => import('@/components/charts/MetricsPanel'), { loading: LoadingPanel });
const TransactionsPanel = dynamic(() => import('@/components/transactions/TransactionsPanel'), { loading: LoadingPanel });
const DividendsPanel = dynamic(() => import('@/components/insights/DividendsPanel'), { loading: LoadingPanel });
const DailyPnLChart = dynamic(() => import('@/components/charts/DailyPnLChart'), { loading: LoadingPanel });
const LookthroughPanel = dynamic(() => import('@/components/insights/LookthroughPanel'), { loading: LoadingPanel });
const PlannerPanel = dynamic(() => import('@/components/planner/PlannerPanel'), { loading: LoadingPanel });

const PANELS = [
  { id: 'holdings', label: '持股清單', icon: Briefcase },
  { id: 'performance', label: '績效分析', icon: Activity },
  { id: 'daily', label: '每日損益', icon: BarChart3 },
  { id: 'transactions', label: '賣出紀錄', icon: History },
  { id: 'dividends', label: '配息追蹤', icon: Coins },
  { id: 'lookthrough', label: '配置透視', icon: Layers },
  { id: 'planner', label: '未來試算', icon: Calculator },
] as const;

type PanelId = typeof PANELS[number]['id'];

interface Props {
  portfolioId: string | null;
  refreshKey: number;
  totalAssets: number;
  holdings: ReactNode; // 資料與編輯操作都在首頁，直接傳入畫面
  onTransactionsChange: () => void;
}

const DEFAULT_TAB: PanelId = 'holdings';
const STORAGE_KEY = 'analysis-tab';
const listeners = new Set<() => void>();
let current: PanelId | undefined; // 本頁狀態以記憶體為準，儲存只負責跨次造訪

// 記住上次看的分頁；沒有紀錄或無法讀取時顯示持股清單
function readTab(): PanelId {
  if (current !== undefined) return current;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return PANELS.find(({ id }) => id === stored)?.id ?? DEFAULT_TAB;
  } catch {
    return DEFAULT_TAB;
  }
}

function writeTab(id: PanelId): void {
  current = id;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch { /* 儲存失敗只影響下次是否記得 */ }
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export default function AnalysisPanels({ portfolioId, refreshKey, totalAssets, holdings, onTransactionsChange }: Props): ReactElement {
  const active = useSyncExternalStore(subscribe, readTab, () => DEFAULT_TAB);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const contentProps = { portfolioId, refreshKey };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const focused = tabRefs.current.findIndex((el) => el === document.activeElement);
    tabRefs.current[(focused + step + PANELS.length) % PANELS.length]?.focus();
  };

  return (
    <section aria-label="投資分析" className="mb-6 min-w-0 rounded-xl border border-border bg-card">
      <div role="tablist" aria-label="投資分析" onKeyDown={onKeyDown}
        className="grid grid-cols-4 border-b border-border sm:grid-cols-7 lg:flex lg:gap-1 lg:px-2">
        {PANELS.map(({ id, label, icon: Icon }, index) => {
          const selected = id === active;
          return (
            <button key={id} type="button" role="tab" id={`${id}-tab`}
              ref={(el) => { tabRefs.current[index] = el; }}
              aria-selected={selected} aria-controls={selected ? `${id}-panel` : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => writeTab(id)}
              className={`relative flex min-h-12 items-center justify-center gap-2 px-1 text-sm font-medium transition-colors lg:px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:transition-colors ${selected ? 'text-primary after:bg-primary' : 'text-muted hover:text-foreground after:bg-transparent'}`}>
              <Icon className="hidden h-4 w-4 shrink-0 lg:block" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${active}-panel`} aria-labelledby={`${active}-tab`} className="min-w-0 p-3 sm:p-4">
        {active === 'holdings' && holdings}
        {active === 'performance' && <MetricsPanel key={portfolioId} {...contentProps} />}
        {active === 'daily' && <div className="h-[320px]"><DailyPnLChart key={portfolioId} {...contentProps} /></div>}
        {active === 'transactions' && <TransactionsPanel key={portfolioId} {...contentProps} onChange={onTransactionsChange} />}
        {active === 'dividends' && <DividendsPanel key={portfolioId} {...contentProps} />}
        {active === 'lookthrough' && <LookthroughPanel key={portfolioId} {...contentProps} />}
        {active === 'planner' && <PlannerPanel totalAssets={totalAssets} />}
      </div>
    </section>
  );
}
