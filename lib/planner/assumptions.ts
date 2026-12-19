// 試算假設：預設值全部由真實歷史資料算出，來源與期間寫在 PRESETS 內，更新時兩者要一起改。

export interface AssetAssumption {
  growth: number; // 名目年化報酬（幾何平均，含息、台幣計）
  volatility: number; // 年化波動率（月對數報酬標準差 × √12）
}

export interface Market {
  tw: AssetAssumption; // 0050
  vt: AssetAssumption; // VT，已扣 30% 美股股息稅
  correlation: number;
  inflation: number;
}

export const PORTFOLIOS = [
  { id: '0050', label: '0050', twWeight: 1, color: '#3b82f6' },
  { id: 'half', label: '各半', twWeight: 0.5, color: '#a855f7' },
  { id: 'vt', label: 'VT', twWeight: 0, color: '#d97706' },
] as const;

export type PortfolioId = typeof PORTFOLIOS[number]['id'];

// 報酬／波動／相關：0050（FinMind 收盤價＋除息還原、2025/6 一拆四已調整）、
// VT（Yahoo 收盤價＋配息扣 30%，乘當月 USDTWD）。通膨：主計總處 CPI 年平均指數。
export const PRESETS = [
  {
    id: 'history',
    label: '歷史平均',
    note: '2008/6～2026/11 實際數據，物價取 2007～2025 年。台股近三年漲特別多，把 0050 的平均拉高了。',
    market: {
      tw: { growth: 0.148, volatility: 0.198 },
      vt: { growth: 0.083, volatility: 0.145 },
      correlation: 0.63,
      inflation: 0.013,
    },
  },
  {
    id: 'cautious',
    label: '保守',
    note: '同樣是實際數據，但只算到 2023 年底，不含近三年大漲；物價取近五年平均。',
    market: {
      tw: { growth: 0.096, volatility: 0.183 },
      vt: { growth: 0.065, volatility: 0.152 },
      correlation: 0.66,
      inflation: 0.022,
    },
  },
] as const satisfies readonly { id: string; label: string; note: string; market: Market }[];

export function isSameMarket(a: Market, b: Market): boolean {
  return a.tw.growth === b.tw.growth && a.tw.volatility === b.tw.volatility
    && a.vt.growth === b.vt.growth && a.vt.volatility === b.vt.volatility
    && a.correlation === b.correlation && a.inflation === b.inflation;
}

// 混合配置的年化報酬不是兩者平均：再平衡會多出「分散紅利」，用對數報酬二階近似補上
export function blendedGrowth(market: Market, twWeight: number): number {
  const { tw, vt, correlation } = market;
  const vtWeight = 1 - twWeight;
  const variance = (twWeight * tw.volatility) ** 2 + (vtWeight * vt.volatility) ** 2
    + 2 * twWeight * vtWeight * correlation * tw.volatility * vt.volatility;
  const diversification = (twWeight * tw.volatility ** 2 + vtWeight * vt.volatility ** 2 - variance) / 2;
  return Math.exp(
    twWeight * Math.log(1 + tw.growth) + vtWeight * Math.log(1 + vt.growth) + diversification
  ) - 1;
}
