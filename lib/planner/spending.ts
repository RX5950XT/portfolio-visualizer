import { CONFIDENCE, quantiles, toFanPoint, type FanPoint } from './stats.ts';

// 兩種領法，金額都是今天的購買力：
//   fixed：每年領一樣多
//   band（上下限法，Vanguard dynamic spending）：每年領資產的固定比例，但與前一年相比有上下限
// 上下限法的金額取決於前一年，沒有公式解，改用已存的路徑逐年推算：
//   年底資產 = (年初資產 − 每期金額 × G_年初 × (S_年底 − S_年初)) × G_年底 ÷ G_年初

export type SpendRule = 'fixed' | 'band';
export const BAND = { up: 0.05, down: 0.025 } as const;

export interface SpendingMarket {
  freq: 1 | 12;
  origin: Float32Array | null; // 開始提領時的 G；null = 1
  growth: Float32Array[]; // 以下只含提領期：[提領第幾年 − 1][路徑]
  burden: Float32Array[]; // 從開始提領起累計的 Σ 1/G
}

export interface SpendingPlan {
  rate: number; // 上下限法每年領資產的比例
  start: Float32Array | null; // 各路徑開始提領時的資產；null = 1
  amount: number; // 固定提領的每年金額
}

type RulePlan = SpendingPlan & { rule: SpendRule };

export interface SpendingRun {
  survival: number[]; // 索引 = 提領年數，0 為起點
  alive: Uint8Array;
  end: Float32Array;
  lowest: Float32Array; // 領最少的那一年
  average: Float32Array;
}

type OnYear = (year: number, assets: Float32Array, income: Float32Array) => void;

export function walkSpending(
  { freq, origin, growth, burden }: SpendingMarket, { rule, rate, start, amount }: RulePlan, onYear?: OnYear,
): SpendingRun {
  const paths = growth[0].length;
  const years = growth.length;
  const assets = start ? start.slice() : new Float32Array(paths).fill(1);
  const spend = new Float32Array(paths);
  const income = new Float32Array(paths);
  const lowest = new Float32Array(paths).fill(Infinity);
  const average = new Float32Array(paths);
  const alive = new Uint8Array(paths);
  const ones = new Float32Array(paths).fill(1);
  const zeros = new Float32Array(paths);
  let funded = 0;
  for (let i = 0; i < paths; i++) {
    spend[i] = rule === 'band' ? rate * assets[i] : amount;
    if (assets[i] > 0) { alive[i] = 1; funded++; }
  }
  const survival = [funded / paths];

  for (let year = 0; year < years; year++) {
    const growthBefore = year === 0 ? origin ?? ones : growth[year - 1];
    const burdenBefore = year === 0 ? zeros : burden[year - 1];
    const growthAfter = growth[year];
    const burdenAfter = burden[year];
    const adjusts = year > 0 && rule === 'band';
    for (let i = 0; i < paths; i++) {
      if (alive[i] === 0) { income[i] = 0; lowest[i] = 0; continue; }
      const held = assets[i];
      const previous = spend[i];
      const planned = adjusts
        ? Math.min(previous * (1 + BAND.up), Math.max(previous * (1 - BAND.down), rate * held))
        : previous;
      const cost = (planned / freq) * growthBefore[i] * (burdenAfter[i] - burdenBefore[i]);
      const isShort = cost > held;
      const received = isShort ? planned * (held / cost) : planned; // 最後一年只領得到剩下的
      if (isShort) { alive[i] = 0; funded--; }
      spend[i] = planned;
      income[i] = received;
      assets[i] = isShort ? 0 : ((held - cost) * growthAfter[i]) / growthBefore[i];
      if (received < lowest[i]) lowest[i] = received;
      average[i] += received / years;
    }
    survival.push(funded / paths);
    onYear?.(year + 1, assets, income);
  }
  return { survival, alive, end: assets, lowest, average };
}

export function spendingFans(market: SpendingMarket, plan: RulePlan): { run: SpendingRun; assets: FanPoint[]; income: FanPoint[] } {
  const start = plan.start ? plan.start.slice() : new Float32Array([1]);
  const assetFan: FanPoint[] = [toFanPoint(0, start)];
  const incomeFan: FanPoint[] = [];
  const run = walkSpending(market, plan, (year, assets, income) => {
    assetFan.push(toFanPoint(year, assets.slice()));
    incomeFan.push(toFanPoint(year, income.slice()));
  });
  return { run, assets: assetFan, income: incomeFan };
}

// 上下限法的成功率只看第一年比例，與資產多少無關，所以同一批路徑只需算一次；以路徑陣列為鍵快取
const safeRates = new WeakMap<Float32Array, number>();
const curves = new WeakMap<Float32Array, number[]>();

function bandSuccess(market: SpendingMarket, rate: number): number {
  const { survival } = walkSpending(market, { rule: 'band', rate, start: null, amount: 0 });
  return survival[survival.length - 1];
}

// 曲線與搜尋範圍只需概略值，取前 2 萬條路徑（誤差約 ±0.3%）
const SAMPLE_PATHS = 20_000;

function sampleOf(market: SpendingMarket): SpendingMarket {
  const take = (values: Float32Array): Float32Array => values.subarray(0, SAMPLE_PATHS);
  return {
    freq: market.freq,
    origin: market.origin && take(market.origin),
    growth: market.growth.map(take),
    burden: market.burden.map(take),
  };
}

function searchBandRate(market: SpendingMarket, from: number, to: number, rounds: number): number {
  let low = from, high = to;
  for (let i = 0; i < rounds; i++) {
    const middle = (low + high) / 2;
    if (bandSuccess(market, middle) >= CONFIDENCE) low = middle; else high = middle;
  }
  return low;
}

// 九成把握下，第一年最多可領資產的比例：先用部分路徑找出大概位置，再用全部路徑找到 0.01% 以內
export function safeBandRate(market: SpendingMarket): number {
  const key = market.burden[market.burden.length - 1];
  const known = safeRates.get(key);
  if (known !== undefined) return known;
  const rough = searchBandRate(sampleOf(market), 0, 1, 12);
  const rate = searchBandRate(market, rough * 0.97, rough * 1.03, 5);
  safeRates.set(key, rate);
  return rate;
}

export function bandSuccessCurve(market: SpendingMarket, rates: readonly number[]): number[] {
  const key = market.burden[market.burden.length - 1];
  const known = curves.get(key);
  if (known) return known;
  const sample = sampleOf(market);
  const curve = rates.map((rate) => bandSuccess(sample, rate));
  curves.set(key, curve);
  return curve;
}

export interface MethodOutcome {
  success: number;
  average: number; // 平均每年領（運氣普通）
  lowestTypical: number; // 領最少的一年
  lowestUnlucky: number;
  medianEnd: number;
}

export type MethodComparison = Record<SpendRule, MethodOutcome & { safeFirst: number }>; // safeFirst：九成把握下第一年可領

function toOutcome({ survival, end, lowest, average }: SpendingRun): MethodOutcome {
  const [lowestUnlucky, lowestTypical] = quantiles(lowest, [0.1, 0.5]);
  return {
    success: survival[survival.length - 1],
    average: quantiles(average, [0.5])[0],
    lowestTypical,
    lowestUnlucky,
    medianEnd: quantiles(end, [0.5])[0],
  };
}

// 固定提領：每條路徑最多能領多少有公式解，取最差一成的門檻
export function safeFixedAmount({ freq, origin, burden }: SpendingMarket, start: Float32Array | null): number {
  const affordable = burden[burden.length - 1].map((sum, i) =>
    ((start ? start[i] : 1) * freq) / (sum * (origin ? origin[i] : 1)));
  return quantiles(affordable, [1 - CONFIDENCE])[0];
}

// done：已經算過的領法直接沿用
export function compareMethods(
  market: SpendingMarket, plan: SpendingPlan, done: { rule: SpendRule; run: SpendingRun } | null,
): MethodComparison {
  const runOf = (rule: SpendRule): SpendingRun => (done?.rule === rule ? done.run : walkSpending(market, { ...plan, rule }));
  const typicalStart = plan.start ? quantiles(plan.start.slice(), [0.5])[0] : 1;
  return {
    fixed: {
      ...toOutcome(runOf('fixed')),
      safeFirst: safeFixedAmount(market, plan.start),
    },
    band: {
      ...toOutcome(runOf('band')),
      safeFirst: safeBandRate(market) * typicalStart,
    },
  };
}
