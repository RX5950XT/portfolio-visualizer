// 定期定額：固定報酬率複利，每月月初投入

export interface AccumulationInput {
  initial: number;
  monthly: number;
  annualRaise: number; // 每年投入金額調升比例
  years: number;
  growth: number;
  inflation: number;
}

export interface AccumulationPoint {
  year: number;
  principal: number;
  value: number;
  realValue: number; // 換算成今天的購買力
}

export function accumulate(input: AccumulationInput): AccumulationPoint[] {
  const monthlyGrowth = (1 + input.growth) ** (1 / 12);
  let value = input.initial;
  let principal = input.initial;
  const points: AccumulationPoint[] = [{ year: 0, principal, value, realValue: value }];

  for (let year = 1; year <= input.years; year++) {
    const contribution = input.monthly * (1 + input.annualRaise) ** (year - 1);
    for (let month = 0; month < 12; month++) {
      value = (value + contribution) * monthlyGrowth;
      principal += contribution;
    }
    points.push({ year, principal, value, realValue: value / (1 + input.inflation) ** year });
  }
  return points;
}
