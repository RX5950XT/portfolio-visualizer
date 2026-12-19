import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanTaiwanSeries, combineIndexes, dropFxOutliers, fillDaily, repairJumps,
  sampleIndexes, totalReturnIndex, worstYear,
} from './backtest.ts';

const near = (actual: number, expected: number): void =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
const point = (date: string, close: number) => ({ date, close });

test('分割未還原的舊價會接上新價，正常漲跌不動', () => {
  const fixed = repairJumps([point('2013-12-30', 58), point('2013-12-31', 60), point('2014-01-02', 15), point('2014-01-03', 16)]);
  near(fixed[0].close, 14.5);
  near(fixed[1].close, 15);
  near(fixed[3].close, 16);
});

test('單日壞點不影響前後價格', () => {
  const fixed = repairJumps([point('a', 100), point('b', 10), point('c', 101)]);
  near(fixed[2].close, 101);
  near(fixed[0].close, 101);
});

test('0050 補回早年配息並換掉錯誤的 2014 年那筆；其他台股 ETF 只用 2015 年後', () => {
  const series = {
    closes: [point('2009-01-05', 36), point('2010-01-04', 56), point('2015-01-05', 60)],
    dividends: [{ date: '2014-10-24', amount: 1.55 }, { date: '2015-10-26', amount: 0.5 }],
  };
  const etf = cleanTaiwanSeries('0050.TW', series);
  assert.equal(etf.closes[0].date, '2010-01-04');
  assert.equal(etf.dividends.find(({ date }) => date === '2014-10-24')?.amount, 0.3875);
  assert.equal(etf.dividends.length, 7);
  const other = cleanTaiwanSeries('0056.TW', series);
  assert.equal(other.closes[0].date, '2015-01-05');
  assert.equal(other.dividends.length, 1);
  assert.equal(cleanTaiwanSeries('2330.TW', series).closes.length, 3);
});

test('匯率壞點被剔除，正常波動保留', () => {
  assert.deepEqual(dropFxOutliers([point('a', 29.2), point('b', 1.8), point('c', 30.1)]).map(({ close }) => close), [29.2, 30.1]);
});

test('休市日沿用前一個收盤，首筆之前為 null', () => {
  assert.deepEqual(fillDaily([point('2020-01-02', 5), point('2020-01-04', 6)], ['2020-01-01', '2020-01-02', '2020-01-03', '2020-01-04']), [null, 5, 5, 6]);
});

test('含息報酬：除息日配息扣稅後再投入，匯率一併計入', () => {
  const dates = ['2020-01-01', '2020-01-02', '2020-01-03'];
  const series = {
    closes: [point(dates[0], 100), point(dates[1], 90), point(dates[2], 99)],
    dividends: [{ date: dates[0], amount: 50 }, { date: dates[1], amount: 10 }],
  };
  const index = totalReturnIndex(series, dates, [30, 30, 33], 0.3);
  near(index[0], 1); // 起日當天收盤才買，拿不到當天的配息
  near(index[1], 0.9 * (1 + 7 / 90));
  near(index[2], 0.99 * (1 + 7 / 90) * 1.1);
});

test('每年再平衡與買了不動的差別', () => {
  const dates = ['2020-12-31', '2021-01-01', '2021-01-02'];
  const indexes = [[1, 2, 4], [1, 1, 1]];
  near(combineIndexes(indexes, [0.5, 0.5], dates, 'none')[2], 2.5);
  near(combineIndexes(indexes, [0.5, 0.5], dates, 'yearly')[2], 2.25); // 1.5 → 各 0.75 → 1.5 + 0.75
});

test('最差一年與取樣', () => {
  assert.equal(worstYear(new Array(365).fill(1)), null);
  const index = new Array(400).fill(1).map((_, i) => (i === 370 ? 0.5 : 1));
  near(worstYear(index) as number, -0.5);
  assert.deepEqual(sampleIndexes(10, 4, [5]), [0, 3, 5, 6, 9]);
  assert.deepEqual(sampleIndexes(3, 100), [0, 1, 2]);
});
