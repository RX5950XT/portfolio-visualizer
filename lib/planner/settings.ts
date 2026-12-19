import { PORTFOLIOS, PRESETS, type Market, type PortfolioId } from './assumptions.ts';
import { MAX_YEARS } from './simulation.ts';
import type { SpendRule } from './spending.ts';

// 金額單位：萬元。null = 跟著目前總資產／4% 法則走，使用者改過才固定下來
export interface PlannerSettings {
  mode: 'save' | 'spend' | 'life';
  saveInitial: number | null;
  monthly: number;
  annualRaise: number;
  saveYears: number;
  spendInitial: number | null;
  annualSpend: number | null; // 上下限法為第一年的金額
  lifeSpend: number | null; // 「存到領」的提領金額；起始資產不同，與 annualSpend 分開記
  rule: SpendRule;
  freq: 1 | 12;
  spendYears: number;
  portfolio: PortfolioId;
  market: Market;
  crash: boolean;
}

export const LIMITS = {
  money: [0, 1_000_000],
  startMoney: [1, 1_000_000],
  raise: [0, 0.2],
  years: [1, MAX_YEARS],
  spendYears: [5, MAX_YEARS],
  growth: [-0.1, 0.3],
  volatility: [0, 0.6],
  correlation: [-0.5, 1],
  inflation: [0, 0.1],
} as const satisfies Record<string, readonly [number, number]>;

export const DEFAULT_SETTINGS: PlannerSettings = {
  mode: 'save',
  saveInitial: null,
  monthly: 1,
  annualRaise: 0,
  saveYears: 20,
  spendInitial: null,
  annualSpend: null,
  lifeSpend: null,
  rule: 'fixed',
  freq: 1,
  spendYears: 30,
  portfolio: 'half',
  market: PRESETS[0].market,
  crash: false,
};

const STORAGE_KEY = 'planner-settings';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function readNumber(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  return typeof value === 'number' && value >= min && value <= max ? value : fallback;
}

function readOptional(value: unknown, range: readonly [number, number]): number | null {
  return typeof value === 'number' && value >= range[0] && value <= range[1] ? value : null;
}

function readMarket(raw: unknown): Market {
  const source = isRecord(raw) ? raw : {};
  const base = DEFAULT_SETTINGS.market;
  const asset = (value: unknown, fallback: Market['tw']): Market['tw'] => {
    const item = isRecord(value) ? value : {};
    return {
      growth: readNumber(item.growth, LIMITS.growth, fallback.growth),
      volatility: readNumber(item.volatility, LIMITS.volatility, fallback.volatility),
    };
  };
  return {
    tw: asset(source.tw, base.tw),
    vt: asset(source.vt, base.vt),
    correlation: readNumber(source.correlation, LIMITS.correlation, base.correlation),
    inflation: readNumber(source.inflation, LIMITS.inflation, base.inflation),
  };
}

// localStorage 內容可能是舊版或被改過，逐欄驗證，不合格就退回預設
export function parseSettings(raw: unknown): PlannerSettings {
  const source = isRecord(raw) ? raw : {};
  const base = DEFAULT_SETTINGS;
  return {
    mode: source.mode === 'spend' || source.mode === 'life' ? source.mode : base.mode,
    saveInitial: readOptional(source.saveInitial, LIMITS.money),
    monthly: readNumber(source.monthly, LIMITS.money, base.monthly),
    annualRaise: readNumber(source.annualRaise, LIMITS.raise, base.annualRaise),
    saveYears: Math.round(readNumber(source.saveYears, LIMITS.years, base.saveYears)),
    spendInitial: readOptional(source.spendInitial, LIMITS.startMoney),
    annualSpend: readOptional(source.annualSpend, LIMITS.money),
    lifeSpend: readOptional(source.lifeSpend, LIMITS.money),
    rule: source.rule === 'band' ? 'band' : 'fixed',
    freq: source.freq === 12 ? 12 : 1,
    spendYears: Math.round(readNumber(source.spendYears, LIMITS.spendYears, base.spendYears)),
    portfolio: PORTFOLIOS.find(({ id }) => id === source.portfolio)?.id ?? base.portfolio,
    market: readMarket(source.market),
    crash: source.crash === true,
  };
}

export function loadSettings(): PlannerSettings {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return DEFAULT_SETTINGS; // 無痕、封鎖儲存或內容損壞時用預設值
  }
}

export function saveSettings(settings: PlannerSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch { /* 儲存失敗只影響下次是否記得 */ }
}
