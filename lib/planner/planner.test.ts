import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accumulate } from './accumulation.ts';
import { blendedGrowth, PRESETS, type Market } from './assumptions.ts';
import { analyzeLifetime, simulateLifetime, type LifetimeParams } from './lifetime.ts';
import { DEFAULT_SETTINGS, parseSettings } from './settings.ts';
import { analyze, simulate, type SimulationParams } from './simulation.ts';
import { BAND } from './spending.ts';

const near = (actual: number, expected: number, tolerance: number): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected} ± ${tolerance}`);

const market: Market = PRESETS[0].market;
const params = (patch: Partial<SimulationParams> = {}): SimulationParams =>
  ({ market, crash: false, years: 30, freq: 1, seed: 7, ...patch });

const moments = (values: number[]): { mean: number; sd: number } => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { mean, sd: Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1)) };
};

describe('定期定額', () => {
  it('零報酬時資產等於投入本金，並逐年調升', () => {
    const points = accumulate({ initial: 100, monthly: 1, annualRaise: 0.1, years: 2, growth: 0, inflation: 0 });
    near(points[2].value, 100 + 12 + 13.2, 1e-9);
    near(points[2].principal, points[2].value, 1e-9);
  });

  it('符合期初年金終值公式，並換算今天的購買力', () => {
    const points = accumulate({ initial: 0, monthly: 2, annualRaise: 0, years: 20, growth: 0.07, inflation: 0.02 });
    const m = 1.07 ** (1 / 12);
    const expected = 2 * m * ((m ** 240 - 1) / (m - 1));
    near(points[20].value, expected, 1e-6);
    near(points[20].realValue, expected / 1.02 ** 20, 1e-6);
  });
});

describe('提領模擬', () => {
  const calm: Market = {
    tw: { growth: 0.05, volatility: 0 },
    vt: { growth: 0.05, volatility: 0 },
    correlation: 0.5,
    inflation: 0,
  };

  it('零波動時等於期初年金公式', () => {
    for (const freq of [1, 12] as const) {
      const sim = simulate(params({ market: calm, freq }), 10);
      const step = 1.05 ** (1 / freq);
      const n = 30 * freq;
      const safe = freq * ((1 - 1 / step) / (1 - step ** -n));
      const result = analyze(sim, 0.05, 0);
      near(result.summaries[0].safeRate, safe, 1e-5);
      assert.equal(analyze(sim, safe * 1.001, 0).summaries[0].success, 0);
      assert.equal(analyze(sim, safe * 0.999, 0).summaries[0].success, 1);
    }
  });

  it('與逐年扣款的直接模擬完全一致', () => {
    const sim = simulate(params(), 2000);
    const rate = 0.09;
    sim.portfolios.forEach((paths, index) => {
      const result = analyze(sim, rate, index);
      const balances = Array.from({ length: 2000 }, (_, i) => {
        let balance = 1, alive = true, previous = 1;
        for (const growth of paths.growth) {
          if (balance < rate) { alive = false; balance = 0; }
          balance = alive ? (balance - rate) * (growth[i] / previous) : 0;
          previous = growth[i];
        }
        return { balance, alive };
      });
      near(result.summaries[index].success, balances.filter(({ alive }) => alive).length / 2000, 0.001);
      const sorted = balances.map(({ balance }) => balance).sort((a, b) => a - b);
      near(result.fan[30].p50, sorted[1000], 1e-3);
      near(result.fan[30].p90, sorted[1800], 1e-2 * Math.max(1, sorted[1800]));
    });
  });

  it('股災模式維持原本的平均報酬、波動率與相關係數', () => {
    for (const freq of [1, 12] as const) {
      for (const crash of [false, true]) {
        const sim = simulate(params({ crash, freq, years: 1 }), 100_000);
        const tw = Array.from(sim.portfolios[0].growth[0], Math.log);
        const vt = Array.from(sim.portfolios[2].growth[0], Math.log);
        const a = moments(tw), b = moments(vt);
        near(a.mean, Math.log(1.148 / 1.013), 0.003);
        near(a.sd, 0.198, 0.003);
        near(b.mean, Math.log(1.083 / 1.013), 0.003);
        near(b.sd, 0.145, 0.003);
        const covariance = tw.reduce((sum, x, i) => sum + (x - a.mean) * (vt[i] - b.mean), 0) / tw.length;
        near(covariance / (a.sd * b.sd), 0.63, 0.012);
      }
    }
  });

  it('九成把握的提領率代回去，成功率約九成；提領越多成功率越低', () => {
    const sim = simulate(params({ market: PRESETS[1].market }), 20_000);
    const { safeRate } = analyze(sim, 0.04, 1).summaries[1];
    near(analyze(sim, safeRate * 0.9999, 1).summaries[1].success, 0.9, 0.001);
    const curve = analyze(sim, 0.04, 1).rateCurve.map(({ success }) => success[1]);
    assert.ok(curve.every((value, i) => i === 0 || value <= curve[i - 1]));
  });

  it('同種子可重現，不提領必定成功', () => {
    const run = (): unknown => analyze(simulate(params(), 500), 0, 0);
    assert.deepEqual(run(), run());
    assert.equal(analyze(simulate(params(), 500), 0, 0).summaries[0].success, 1);
  });
});

describe('存到領', () => {
  const life = (patch: Partial<LifetimeParams> = {}): LifetimeParams => ({
    market, crash: false, twWeight: 0.5, saveYears: 20, annualRaise: 0.03, spendYears: 30, freq: 1, seed: 7, ...patch,
  });
  const steady: Market = {
    tw: { growth: 0.06, volatility: 0 }, vt: { growth: 0.06, volatility: 0 }, correlation: 0.5, inflation: 0.02,
  };

  it('零波動時，存錢段等於定期定額、提領段等於期初年金公式', () => {
    for (const freq of [1, 12] as const) {
      const sim = simulateLifetime(life({ market: steady, freq }), 10);
      const saved = accumulate({ initial: 100, monthly: 2, annualRaise: 0.03, years: 20, growth: 0.06, inflation: 0.02 });
      const result = analyzeLifetime(sim, { initial: 100, monthly: 2, annualSpend: 40, spendRate: 0 });
      saved.forEach(({ realValue }, year) => near(result.fan[year].p50, realValue, 1e-2));
      const step = (1.06 / 1.02) ** (1 / freq);
      const safe = saved[20].realValue * freq * ((1 - 1 / step) / (1 - step ** -(30 * freq)));
      near(result.methods.fixed.safeFirst, safe, 1e-2);
      if (freq === 1) near(result.fan[21].p50, (saved[20].realValue - 40) * step, 1e-2);
      const at = (annualSpend: number): number => analyzeLifetime(sim, { initial: 100, monthly: 2, annualSpend, spendRate: 0 }).success;
      assert.deepEqual([at(safe * 0.999), at(safe * 1.001)], [1, 0]);
    }
  });

  it('不投入也不提領時，一年後中位數等於混合配置的實質報酬', () => {
    const sim = simulateLifetime(life({ saveYears: 1 }), 100_000);
    const { success, retire } = analyzeLifetime(sim, { initial: 100, monthly: 0, annualSpend: 0, spendRate: 0 });
    assert.equal(success, 1);
    near(retire.p50, 100 * (1 + blendedGrowth(market, 0.5)) / 1.013, 1);
  });

  it('九成把握的提領金額代回去，成功率約九成', () => {
    const sim = simulateLifetime(life({ crash: true }), 20_000);
    const amounts = { initial: 300, monthly: 2, annualSpend: 0, spendRate: 0 };
    const { safeFirst: safeSpend } = analyzeLifetime(sim, amounts).methods.fixed;
    near(analyzeLifetime(sim, { ...amounts, annualSpend: safeSpend * 0.9999 }).success, 0.9, 0.001);
    const tooMuch = analyzeLifetime(sim, { ...amounts, annualSpend: safeSpend * 1.5 });
    assert.ok(tooMuch.unluckyYear !== null && tooMuch.unluckyYear <= 30);
  });
});

describe('上下限法', () => {
  it('與逐年直接推算完全一致，每年增減不超過上下限', () => {
    const rate = 0.06;
    const sim = simulate(params(), 2000);
    const paths = sim.portfolios[1];
    const result = analyze(sim, rate, 1, 'band');
    const runs = Array.from({ length: 2000 }, (_, i) => {
      let balance = 1, spend = rate, alive = true, lowest = Infinity, previous = 1;
      paths.growth.forEach((growth, year) => {
        if (year > 0) spend = Math.min(spend * (1 + BAND.up), Math.max(spend * (1 - BAND.down), rate * balance));
        const paid = alive ? Math.min(spend, balance) : 0;
        if (balance < spend) alive = false;
        lowest = Math.min(lowest, paid);
        balance = alive ? (balance - spend) * (growth[i] / previous) : 0;
        previous = growth[i];
      });
      return { balance, alive, lowest };
    });
    const pick = (values: number[], level: number): number => values.sort((a, b) => a - b)[Math.floor(2000 * level)];
    near(result.summaries[1].success, runs.filter(({ alive }) => alive).length / 2000, 0.001);
    near(result.fan[30].p50, pick(runs.map(({ balance }) => balance), 0.5), 1e-3);
    near(result.methods.band.lowestTypical, pick(runs.map(({ lowest }) => lowest), 0.5), 1e-5);
    near(result.methods.band.lowestUnlucky, pick(runs.map(({ lowest }) => lowest), 0.1), 1e-5);
  });

  it('零波動每月提領：每年固定調降 2.5%，資產照期初年金扣款', () => {
    const flat: Market = { tw: { growth: 0, volatility: 0 }, vt: { growth: 0, volatility: 0 }, correlation: 0, inflation: 0 };
    const { income, fan } = analyze(simulate(params({ market: flat, freq: 12, years: 5 }), 10), 0.06, 1, 'band');
    // 資產每年少 6%，依比例要減超過 2.5%，所以剛好卡在下限
    income?.forEach(({ p50 }, year) => near(p50, 0.06 * 0.975 ** year, 1e-6));
    near(fan[5].p50, 1 - 0.06 * ((1 - 0.975 ** 5) / 0.025), 1e-5);
  });

  it('逐年推算的固定提領與公式解相同；九成把握的比例代回去成功率約九成', () => {
    for (const freq of [1, 12] as const) {
      const sim = simulate(params({ market: PRESETS[1].market, freq }), 30_000);
      const { summaries, methods, fan } = analyze(sim, 0.045, 1);
      near(methods.fixed.success, summaries[1].success, 1e-4);
      near(methods.fixed.medianEnd, fan[30].p50, 1e-3);
      near(methods.fixed.safeFirst, summaries[1].safeRate, 1e-4);
      const { safeFirst } = methods.band;
      near(analyze(sim, safeFirst, 1, 'band').summaries[1].success, 0.9, 0.003);
      assert.ok(safeFirst > methods.fixed.safeFirst);
    }
  });

  it('存到領：第一年按退休時實際資產的比例領', () => {
    const sim = simulateLifetime({
      market, crash: false, twWeight: 0.5, saveYears: 10, annualRaise: 0, spendYears: 30, freq: 12, seed: 3,
    }, 5000);
    const result = analyzeLifetime(sim, { initial: 100, monthly: 2, annualSpend: 20, spendRate: 0.05 }, 'band');
    near(result.income[0].p10, result.retire.p10 * 0.05, 1e-3);
    near(result.income[0].p90, result.retire.p90 * 0.05, 1e-3);
    assert.equal(result.fan.length, 41);
  });
});

describe('假設與設定', () => {
  it('混合配置年化報酬接近歷史每年再平衡的實際值 11.8%', () => {
    near(blendedGrowth(market, 0.5), 0.118, 0.003);
    near(blendedGrowth(market, 1), 0.148, 1e-12);
  });

  it('損壞或越界的儲存內容退回預設', () => {
    assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
    assert.equal(parseSettings({ mode: 'life' }).mode, 'life');
    const parsed = parseSettings({ spendYears: 9999, portfolio: 'x', market: { tw: { growth: 'a' } }, freq: 12, rule: 'x' });
    assert.deepEqual(parsed, { ...DEFAULT_SETTINGS, freq: 12 });
  });
});
