export interface FanPoint {
  year: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

export const CONFIDENCE = 0.9; // 「九成把握」的門檻

// 就地部分排序，回傳第 k 小的值（Hoare quickselect）；只要幾個分位數時比整批排序快數倍
function selectNth(values: Float32Array, k: number, from = 0): number {
  let left = from, right = values.length - 1;
  while (left < right) {
    const pivot = values[(left + right) >>> 1];
    let i = left, j = right;
    while (i <= j) {
      while (values[i] < pivot) i++;
      while (values[j] > pivot) j--;
      if (i <= j) {
        const held = values[i];
        values[i++] = values[j];
        values[j--] = held;
      }
    }
    if (k <= j) right = j;
    else if (k >= i) left = i;
    else break;
  }
  return values[k];
}

// levels 需由小到大：每次只需在前一個分位數右側繼續找
export function quantiles(values: Float32Array, levels: readonly number[]): number[] {
  let from = 0;
  return levels.map((level) => {
    const k = Math.min(values.length - 1, Math.floor(values.length * level));
    const found = selectNth(values, k, from);
    from = k;
    return found;
  });
}

const LEVELS = [0.1, 0.25, 0.5, 0.75, 0.9] as const;

// 會打亂 values 的順序
export function toFanPoint(year: number, values: Float32Array): FanPoint {
  const [p10, p25, p50, p75, p90] = quantiles(values, LEVELS);
  return { year, p10, p25, p50, p75, p90 };
}

// 從第幾年開始，領得到錢的機會低於九成；null = 期間內沒發生
export function findUnluckyYear(survival: readonly number[]): number | null {
  const year = survival.findIndex((share) => share < CONFIDENCE);
  return year === -1 ? null : year;
}
