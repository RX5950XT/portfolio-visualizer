import type { Market } from './assumptions.ts';
import { createRandom, createSampler, PATH_COUNT } from './simulation.ts';
import { compareMethods, spendingFans, type MethodComparison, type SpendingMarket, type SpendRule } from './spending.ts';
import { findUnluckyYear, toFanPoint, type FanPoint } from './stats.ts';

// 從存錢一路算到提領，同一條隨機路徑走到底，全部以「今天的購買力」計算。
//
//   存錢期餘額 = G_t × (起始資產 + 每月投入 × C_t)，C_t = Σ 當月投入比例／G
//   提領期由 spending.ts 從退休時的資產逐年推算，S_t = Σ 1/G（從開始提領起算）
// 只存 G 與 C／S，改起始資產、每月投入、提領金額與領法都不必重跑隨機路徑。

export interface LifetimeParams {
  market: Market;
  crash: boolean;
  twWeight: number;
  saveYears: number;
  annualRaise: number;
  spendYears: number;
  freq: 1 | 12;
  seed: number;
}

export interface LifetimeAmounts {
  initial: number;
  monthly: number; // 名目金額，與定期定額頁一致：不調升就會被物價吃掉一些
  annualSpend: number; // 今天的購買力；固定提領每年都領這麼多
  spendRate: number; // 上下限法：退休時實際存到多少，就從這個比例開始領
}

export interface Lifetime {
  params: LifetimeParams;
  growth: Float32Array[]; // [年 − 1][路徑]
  flow: Float32Array[]; // 存錢期為 C，提領期為 S
}

export interface LifetimeAnalysis {
  success: number;
  retire: FanPoint; // 開始提領時的資產
  unluckyYear: number | null; // 最差一成從提領第幾年開始領不滿
  fan: FanPoint[];
  income: FanPoint[]; // 提領期每年領到的金額
  methods: MethodComparison;
}

// 每月投入 1 元時，各月投入換算成今天的購買力
function contributionSchedule({ saveYears, annualRaise, market }: LifetimeParams): Float64Array {
  return Float64Array.from({ length: saveYears * 12 }, (_, month) =>
    (1 + annualRaise) ** Math.floor(month / 12) / (1 + market.inflation) ** (month / 12));
}

export function simulateLifetime(params: LifetimeParams, paths = PATH_COUNT): Lifetime {
  const { market, crash, twWeight, saveYears, spendYears, freq } = params;
  const random = createRandom(params.seed);
  const saving = createSampler({ market, crash, freq: 12 }, random);
  const spending = createSampler({ market, crash, freq }, random);
  const schedule = contributionSchedule(params);
  const years = saveYears + spendYears;
  const allocate = (): Float32Array[] => Array.from({ length: years }, () => new Float32Array(paths));
  const growth = allocate();
  const flow = allocate();

  for (let path = 0; path < paths; path++) {
    let total = 1, sum = 0;
    for (let year = 0; year < years; year++) {
      const isSaving = year < saveYears;
      const { gains, startYear, step: nextStep } = isSaving ? saving : spending;
      const steps = isSaving ? 12 : freq;
      if (year === saveYears) sum = 0;
      // 每年年初再平衡回目標比例
      let tw = total * twWeight, vt = total * (1 - twWeight);
      startYear();
      for (let step = 0; step < steps; step++) {
        sum += (isSaving ? schedule[year * 12 + step] : 1) / (tw + vt);
        nextStep();
        tw *= gains[0];
        vt *= gains[1];
      }
      total = tw + vt;
      growth[year][path] = total;
      flow[year][path] = sum;
    }
  }
  return { params, growth, flow };
}

export function analyzeLifetime(
  { params, growth, flow }: Lifetime, { initial, monthly, annualSpend, spendRate }: LifetimeAmounts, rule: SpendRule = 'fixed',
): LifetimeAnalysis {
  const { saveYears, freq } = params;
  const savedAt = (index: number): Float32Array =>
    growth[index].map((total, i) => total * (initial + monthly * flow[index][i]));
  const saving = Array.from({ length: saveYears - 1 }, (_, index) => toFanPoint(index + 1, savedAt(index)));

  const market: SpendingMarket = {
    freq, origin: growth[saveYears - 1], growth: growth.slice(saveYears), burden: flow.slice(saveYears),
  };
  const plan = { rate: spendRate, start: savedAt(saveYears - 1), amount: annualSpend };
  const { run, assets, income } = spendingFans(market, { ...plan, rule });
  const now: FanPoint = { year: 0, p10: initial, p25: initial, p50: initial, p75: initial, p90: initial };
  return {
    success: run.survival[run.survival.length - 1],
    retire: assets[0],
    unluckyYear: findUnluckyYear(run.survival),
    fan: [now, ...saving, ...assets.map((point) => ({ ...point, year: point.year + saveYears }))],
    income,
    methods: compareMethods(market, plan, { rule, run }),
  };
}
