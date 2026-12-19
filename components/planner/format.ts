// 試算頁金額一律以「萬元」為單位
export function formatWan(value: number): string {
  if (Math.abs(value) >= 10_000) {
    return `${(value / 10_000).toLocaleString('zh-TW', { maximumFractionDigits: 2 })} 億`;
  }
  return `${value.toLocaleString('zh-TW', { maximumFractionDigits: Math.abs(value) < 100 ? 1 : 0 })} 萬`;
}

export const formatPercent = (value: number, digits = 1): string => `${(value * 100).toFixed(digits)}%`;

// 抽樣結果不會是絕對的，四捨五入到 100% 或 0% 時改用大於／小於表示
export function formatChance(value: number): string {
  if (value > 0.999) return '>99.9%';
  if (value < 0.001) return '<0.1%';
  return formatPercent(value);
}
