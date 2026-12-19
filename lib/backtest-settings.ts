// 績效分頁的檢視與回測條件；記在瀏覽器，下次打開沿用

export const BACKTEST_PERIODS = ['actual', '3', '5', '10', 'max'] as const;
export type BacktestPeriod = typeof BACKTEST_PERIODS[number];

export interface BacktestSettings {
  view: 'actual' | 'backtest';
  period: BacktestPeriod;
  rebalance: 'yearly' | 'none';
}

const STORAGE_KEY = 'backtest-settings';
const DEFAULTS: BacktestSettings = { view: 'actual', period: '5', rebalance: 'yearly' };

export function loadBacktestSettings(): BacktestSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<BacktestSettings> | null;
    return {
      view: raw?.view === 'backtest' ? 'backtest' : DEFAULTS.view,
      period: BACKTEST_PERIODS.find((period) => period === raw?.period) ?? DEFAULTS.period,
      rebalance: raw?.rebalance === 'none' ? 'none' : DEFAULTS.rebalance,
    };
  } catch {
    return DEFAULTS; // 無痕、封鎖儲存或內容損壞時用預設值
  }
}

export function saveBacktestSettings(settings: BacktestSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch { /* 儲存失敗只影響下次是否記得 */ }
}
