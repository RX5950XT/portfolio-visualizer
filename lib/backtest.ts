// 投資組合回測（純函式）：以「日曆日」逐日計算，與 lib/metrics.ts 的年化口徑一致

export interface PricePoint {
  date: string;
  close: number;
}

export interface DividendEvent {
  date: string; // 除息日
  amount: number; // 每股，原幣
}

export interface PriceSeries {
  closes: PricePoint[];
  dividends: DividendEvent[];
}

export type Rebalance = 'yearly' | 'none';

// Yahoo 的 0050 在 2013 年前沒有配息、2014 年那筆沒跟著一拆四調整；
// 以下為 FinMind 除息結果換算成分割後的每股金額。這段歷史不會再變，故直接寫死。
const VERIFIED_0050_DIVIDENDS: DividendEvent[] = [
  { date: '2009-10-23', amount: 0.25 },
  { date: '2010-10-25', amount: 0.55 },
  { date: '2011-10-26', amount: 0.4875 },
  { date: '2012-10-24', amount: 0.4625 },
  { date: '2013-10-24', amount: 0.3375 },
  { date: '2014-10-24', amount: 0.3875 },
];
const TW_ETF_RELIABLE_FROM = '2015-01-01'; // 更早的台股 ETF 配息在 Yahoo 缺漏或未調整
const TW_0050_RELIABLE_FROM = '2009-04-01'; // 2009/3/6 以前有 20 天記成漲跌停價，與實際收盤差 7%

// 台股單日漲跌最多 10%，超過 25% 的跳動必為分割未還原或壞點，把更早的價格接上來
export function repairJumps(closes: PricePoint[]): PricePoint[] {
  const repaired: PricePoint[] = new Array(closes.length);
  let factor = 1;
  for (let i = closes.length - 1; i >= 0; i--) {
    const next = closes[i + 1];
    if (next) {
      const ratio = next.close / closes[i].close;
      if (ratio > 1.25 || ratio < 0.75) factor *= ratio;
    }
    repaired[i] = { date: closes[i].date, close: closes[i].close * factor };
  }
  return repaired;
}

export function cleanTaiwanSeries(symbol: string, series: PriceSeries): PriceSeries {
  const closes = repairJumps(series.closes);
  if (!/^00\d/.test(symbol)) return { ...series, closes };
  const is0050 = symbol === '0050.TW';
  const from = is0050 ? TW_0050_RELIABLE_FROM : TW_ETF_RELIABLE_FROM;
  const dividends = series.dividends.filter(({ date }) => date >= TW_ETF_RELIABLE_FROM);
  return {
    closes: closes.filter(({ date }) => date >= from),
    dividends: is0050 ? [...VERIFIED_0050_DIVIDENDS, ...dividends] : dividends,
  };
}

// 匯率不會一天變動一成；Yahoo 在 2011、2014 各有一天的壞點（1.80、3.67）
export function dropFxOutliers(points: PricePoint[]): PricePoint[] {
  let last: number | null = null;
  return points.filter(({ close }) => {
    if (last !== null && Math.abs(close / last - 1) > 0.1) return false;
    last = close;
    return true;
  });
}

// 補滿每個日曆日；早於第一筆資料的日期為 null
export function fillDaily(points: PricePoint[], dates: string[]): (number | null)[] {
  let next = 0;
  let last: number | null = null;
  return dates.map((date) => {
    while (next < points.length && points[next].date <= date) last = points[next++].close;
    return last;
  });
}

// 台幣計含息總報酬指數（首日 = 1）：配息扣預扣稅後，除息日以收盤價買回同一檔
export function totalReturnIndex(
  series: PriceSeries,
  dates: string[],
  rates: number[],
  withholding: number,
): number[] {
  const prices = fillDaily(series.closes, dates);
  const base = (prices[0] ?? 0) * rates[0];
  if (!(base > 0)) throw new Error('回測起日沒有價格');
  const payouts = new Map(series.dividends.map(({ date, amount }) => [date, amount]));
  let shares = 1;
  return dates.map((date, i) => {
    const price = prices[i] as number;
    const payout = i > 0 ? payouts.get(date) ?? 0 : 0;
    shares *= 1 + (payout * (1 - withholding)) / price;
    return (shares * price * rates[i]) / base;
  });
}

// 依權重合成組合指數；每年再平衡在每年第一天把各檔調回原比例
export function combineIndexes(
  indexes: number[][],
  weights: number[],
  dates: string[],
  rebalance: Rebalance,
): number[] {
  let units = weights.map((weight, k) => weight / indexes[k][0]);
  return dates.map((date, i) => {
    const value = units.reduce((sum, unit, k) => sum + unit * indexes[k][i], 0);
    if (rebalance === 'yearly' && i > 0 && date.slice(0, 4) !== dates[i - 1].slice(0, 4)) {
      units = weights.map((weight, k) => (weight * value) / indexes[k][i]);
    }
    return value;
  });
}

// 任一天買進後抱滿一年的最差結果；資料不到一年為 null
export function worstYear(index: number[]): number | null {
  let worst: number | null = null;
  for (let i = 365; i < index.length; i++) {
    const change = index[i] / index[i - 365] - 1;
    if (worst === null || change < worst) worst = change;
  }
  return worst;
}

// 圖表不需要逐日畫：等距取樣，但保留頭尾與指定的關鍵點（如回撤谷底）
export function sampleIndexes(length: number, max: number, keep: number[] = []): number[] {
  const step = Math.max(1, Math.ceil(length / max));
  const picked = new Set(keep.filter((i) => i >= 0 && i < length));
  for (let i = 0; i < length; i += step) picked.add(i);
  if (length > 0) picked.add(length - 1);
  return [...picked].sort((a, b) => a - b);
}
