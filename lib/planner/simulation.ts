import { PORTFOLIOS, type Market } from './assumptions.ts';
import {
  bandSuccessCurve, compareMethods, safeBandRate, spendingFans, walkSpending,
  type MethodComparison, type SpendingMarket, type SpendingPlan, type SpendingRun, type SpendRule,
} from './spending.ts';
import { CONFIDENCE, findUnluckyYear, quantiles, toFanPoint, type FanPoint } from './stats.ts';

// 提領蒙地卡羅，全部以「今天的購買力」計算（報酬先扣通膨，提領金額因此固定）。
//
// 資產每期先提領 w 再成長，展開後：第 t 期末餘額 = G_t × (1 − w × S_t)
//   G_t = 累積成長倍數；S_t = Σ 1/G（每次提領當下）＝「累積提領負擔」
// 只要存 G 與 S，改提領金額就不必重跑隨機路徑，成功率等於 S ≤ 1/w 的路徑比例。

export const PATH_COUNT = 100_000;
export const MAX_YEARS = 50;

export interface SimulationParams {
  market: Market;
  crash: boolean;
  years: number;
  freq: 1 | 12;
  seed: number;
}

export interface PortfolioPaths {
  growth: Float32Array[]; // [年 − 1][路徑]
  burden: Float32Array[];
  finalBurdenSorted: Float32Array;
}

export interface Simulation {
  paths: number;
  years: number;
  freq: 1 | 12;
  portfolios: PortfolioPaths[];
}

export interface PortfolioSummary {
  success: number;
  survival: number[]; // 索引 = 年，0 為起點
  safeRate: number; // 九成把握下的最高年提領率
  medianEnd: number; // 期末餘額中位數（起始資產 = 1）
  unluckyYear: number | null; // 最差一成從第幾年開始領不滿；null = 期間內沒發生
  badStartFailure: number | null; // 前兩年連跌時領不滿的機率
  badYearChance: number; // 單一年度實質跌逾 20% 的機率
}

export interface RatePoint {
  rate: number;
  success: number[]; // 依 PORTFOLIOS 順序
}

export interface Analysis {
  summaries: PortfolioSummary[];
  fan: FanPoint[];
  rateCurve: RatePoint[];
  income: FanPoint[] | null; // 上下限法每年領到的金額；固定提領每年都一樣，不需要
  methods: MethodComparison; // 選中的買法，兩種領法對照
}

// 股災：每年 10% 機率額外暴跌，幅度以各資產自身波動率為單位，兩者同時發生。
// 平均報酬、波動率與相關係數都補償回原設定，只改變「跌的時候跌很深」的形狀。
const CRASH = { chance: 0.1, mean: -1.5, spread: 0.5 };
const CRASH_VARIANCE = CRASH.chance * CRASH.spread ** 2
  + CRASH.chance * (1 - CRASH.chance) * CRASH.mean ** 2;

const BAD_YEAR = 0.8;

// 標準常態分布的 65,536 個等機率點。每月模式要用掉 7 千萬個常態亂數，查表比逐一計算快很多；
// 以梯形法累積機率後反查，並校正成變異數剛好為 1。
const NORMAL_TABLE = ((): Float64Array => {
  const size = 65_536;
  const table = new Float64Array(size);
  const step = 1e-4;
  const density = (x: number): number => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
  let x = 0, probability = 0.5, squares = 0;
  for (let i = size / 2; i < size; i++) {
    const target = (i + 0.5) / size;
    while (probability < target) {
      probability += step * density(x + step / 2);
      x += step;
    }
    table[i] = x - (probability - target) / density(x);
    squares += 2 * table[i] ** 2;
  }
  const scale = 1 / Math.sqrt(squares / size);
  for (let i = size / 2; i < size; i++) {
    table[i] *= scale;
    table[size - 1 - i] = -table[i];
  }
  return table;
})();

export interface Random {
  uniform: () => number;
  normal: () => number;
}

// sfc32：速度快、週期遠大於每次約 1 億個亂數的用量
export function createRandom(seed: number): Random {
  let a = seed | 0, b = 0x9e3779b9 | 0, c = 0x243f6a88 | 0, counter = 1;
  const uniform = (): number => {
    const t = (((a + b) | 0) + counter) | 0;
    counter = (counter + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 20; i++) uniform();

  // 一個 32 位元亂數拆成兩個 16 位元索引，查表取得兩個常態值
  let spare = -1;
  const normal = (): number => {
    if (spare >= 0) {
      const index = spare;
      spare = -1;
      return NORMAL_TABLE[index];
    }
    const bits = uniform() * 4294967296;
    spare = bits & 0xffff;
    return NORMAL_TABLE[bits >>> 16];
  };
  return { uniform, normal };
}

interface StepModel {
  twDrift: number;
  vtDrift: number;
  twSigma: number; // 整年波動率，股災幅度用
  vtSigma: number;
  twStep: number; // 每期一般波動
  vtStep: number;
  correlation: number;
  independent: number;
}

type SamplerParams = Pick<SimulationParams, 'market' | 'crash' | 'freq'>;

function buildStepModel({ market, crash, freq }: SamplerParams): StepModel {
  const driftOf = (growth: number, sigma: number): number =>
    (Math.log((1 + growth) / (1 + market.inflation)) - (crash ? CRASH.chance * CRASH.mean * sigma : 0)) / freq;
  const calm = crash ? 1 - CRASH_VARIANCE : 1;
  const raw = crash ? (market.correlation - CRASH_VARIANCE) / calm : market.correlation;
  const correlation = Math.max(-1, Math.min(1, raw));
  const twSigma = market.tw.volatility;
  const vtSigma = market.vt.volatility;
  return {
    twDrift: driftOf(market.tw.growth, twSigma),
    vtDrift: driftOf(market.vt.growth, vtSigma),
    twSigma,
    vtSigma,
    twStep: twSigma * Math.sqrt(calm / freq),
    vtStep: vtSigma * Math.sqrt(calm / freq),
    correlation,
    independent: Math.sqrt(1 - correlation ** 2),
  };
}

export interface MarketSampler {
  gains: Float64Array; // 本期實質成長倍數 [0050, VT]；重複使用同一陣列，避免每期配置物件
  startYear: () => void;
  step: () => void;
}

export function createSampler(params: SamplerParams, { uniform, normal }: Random): MarketSampler {
  const { crash, freq } = params;
  const model = buildStepModel(params);
  const gains = new Float64Array(2);
  let crashStep = -1, current = 0;
  return {
    gains,
    startYear: () => {
      current = 0;
      crashStep = crash && uniform() < CRASH.chance ? Math.floor(uniform() * freq) : -1;
    },
    step: () => {
      const z = normal();
      let twLog = model.twDrift + model.twStep * z;
      let vtLog = model.vtDrift + model.vtStep * (model.correlation * z + model.independent * normal());
      if (current++ === crashStep) {
        const jump = CRASH.mean + CRASH.spread * normal();
        twLog += jump * model.twSigma;
        vtLog += jump * model.vtSigma;
      }
      gains[0] = Math.exp(twLog);
      gains[1] = Math.exp(vtLog);
    },
  };
}

export function simulate(params: SimulationParams, paths = PATH_COUNT): Simulation {
  const { years, freq } = params;
  const { gains, startYear, step: nextStep } = createSampler(params, createRandom(params.seed));
  const allocate = (): Float32Array[] => Array.from({ length: years }, () => new Float32Array(paths));
  const growth = PORTFOLIOS.map(allocate);
  const burden = PORTFOLIOS.map(allocate);
  const count = PORTFOLIOS.length;
  const weights = PORTFOLIOS.map(({ twWeight }) => twWeight);
  const twLeg = new Float64Array(count);
  const vtLeg = new Float64Array(count);
  const load = new Float64Array(count);

  for (let path = 0; path < paths; path++) {
    twLeg.fill(1);
    vtLeg.fill(0);
    load.fill(0);
    for (let year = 0; year < years; year++) {
      for (let p = 0; p < count; p++) {
        // 每年年初再平衡回目標比例
        const total = twLeg[p] + vtLeg[p];
        twLeg[p] = total * weights[p];
        vtLeg[p] = total * (1 - weights[p]);
      }
      startYear();
      for (let step = 0; step < freq; step++) {
        nextStep();
        for (let p = 0; p < count; p++) {
          load[p] += 1 / (twLeg[p] + vtLeg[p]);
          twLeg[p] *= gains[0];
          vtLeg[p] *= gains[1];
        }
      }
      for (let p = 0; p < count; p++) {
        growth[p][year][path] = twLeg[p] + vtLeg[p];
        burden[p][year][path] = load[p];
      }
    }
  }

  return {
    paths,
    years,
    freq,
    portfolios: growth.map((g, p) => ({
      growth: g,
      burden: burden[p],
      finalBurdenSorted: burden[p][years - 1].slice().sort(),
    })),
  };
}

// 排序陣列中 ≤ limit 的比例
function shareWithin(sorted: Float32Array, limit: number): number {
  let low = 0, high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] <= limit) low = mid + 1; else high = mid;
  }
  return low / sorted.length;
}

function balancesAt(paths: PortfolioPaths, yearIndex: number, perStep: number): Float32Array {
  const growth = paths.growth[yearIndex];
  const burden = paths.burden[yearIndex];
  const balances = new Float32Array(growth.length);
  for (let i = 0; i < balances.length; i++) {
    balances[i] = Math.max(0, growth[i] * (1 - perStep * burden[i]));
  }
  return balances;
}

function countWithin(values: Float32Array, limit: number): number {
  let count = 0;
  for (let i = 0; i < values.length; i++) if (values[i] <= limit) count++;
  return count;
}

function badStartFailure(paths: PortfolioPaths, isShort: (path: number) => boolean): number | null {
  if (paths.growth.length < 2) return null;
  const [first, second] = paths.growth;
  let starts = 0, failures = 0;
  for (let i = 0; i < first.length; i++) {
    if (first[i] >= 1 || second[i] >= first[i]) continue;
    starts++;
    if (isShort(i)) failures++;
  }
  return starts === 0 ? null : failures / starts;
}

function badYearChance(paths: PortfolioPaths): number {
  // 各年獨立同分布，第一年的 10 萬個樣本就足以估計
  const first = paths.growth[0];
  return countWithin(first, BAD_YEAR) / first.length;
}

function summarize(sim: Simulation, paths: PortfolioPaths, perStep: number): PortfolioSummary {
  const limit = perStep > 0 ? 1 / perStep : Infinity;
  const survival = [1, ...paths.burden.map((values) => countWithin(values, limit) / sim.paths)];
  const last = paths.burden[sim.years - 1];
  return {
    success: survival[sim.years],
    survival,
    safeRate: sim.freq / paths.finalBurdenSorted[Math.min(sim.paths - 1, Math.floor(sim.paths * CONFIDENCE))],
    medianEnd: quantiles(balancesAt(paths, sim.years - 1, perStep), [0.5])[0],
    unluckyYear: findUnluckyYear(survival),
    badStartFailure: badStartFailure(paths, (path) => last[path] > limit),
    badYearChance: badYearChance(paths),
  };
}

function buildFan(paths: PortfolioPaths, perStep: number): FanPoint[] {
  const start: FanPoint = { year: 0, p10: 1, p25: 1, p50: 1, p75: 1, p90: 1 };
  return [start, ...paths.growth.map((_, index) => {
    return toFanPoint(index + 1, balancesAt(paths, index, perStep));
  })];
}

// 2%～12%，每 0.5% 一點
const RATE_STEPS = Array.from({ length: 21 }, (_, i) => (4 + i) / 200);

const toMarket = (sim: Simulation, { growth, burden }: PortfolioPaths): SpendingMarket =>
  ({ freq: sim.freq, origin: null, growth, burden });

function summarizeBand(sim: Simulation, paths: PortfolioPaths, { survival, alive, end }: SpendingRun): PortfolioSummary {
  return {
    success: survival[sim.years],
    survival,
    safeRate: safeBandRate(toMarket(sim, paths)),
    medianEnd: quantiles(end, [0.5])[0],
    unluckyYear: findUnluckyYear(survival),
    badStartFailure: badStartFailure(paths, (path) => alive[path] === 0),
    badYearChance: badYearChance(paths),
  };
}

function analyzeBand(sim: Simulation, plan: SpendingPlan, portfolioIndex: number): Analysis {
  const markets = sim.portfolios.map((paths) => toMarket(sim, paths));
  const { run, assets, income } = spendingFans(markets[portfolioIndex], { ...plan, rule: 'band' });
  const runs = markets.map((market, index) => (index === portfolioIndex ? run : walkSpending(market, { ...plan, rule: 'band' })));
  const curves = markets.map((market) => bandSuccessCurve(market, RATE_STEPS));
  return {
    summaries: sim.portfolios.map((paths, index) => summarizeBand(sim, paths, runs[index])),
    fan: assets,
    rateCurve: RATE_STEPS.map((rate, step) => ({ rate, success: curves.map((curve) => curve[step]) })),
    income,
    methods: compareMethods(markets[portfolioIndex], plan, { rule: 'band', run }),
  };
}

// annualRate：每年（上下限法為第一年）提領總額 ÷ 起始資產
export function analyze(sim: Simulation, annualRate: number, portfolioIndex: number, rule: SpendRule = 'fixed'): Analysis {
  const plan: SpendingPlan = { rate: annualRate, start: null, amount: annualRate };
  if (rule === 'band') return analyzeBand(sim, plan, portfolioIndex);
  const perStep = annualRate / sim.freq;
  const selected = sim.portfolios[portfolioIndex];
  return {
    summaries: sim.portfolios.map((paths) => summarize(sim, paths, perStep)),
    fan: buildFan(selected, perStep),
    rateCurve: RATE_STEPS.map((rate) => ({
      rate,
      success: sim.portfolios.map((paths) => shareWithin(paths.finalBurdenSorted, sim.freq / rate)),
    })),
    income: null,
    methods: compareMethods(toMarket(sim, selected), plan, null),
  };
}
