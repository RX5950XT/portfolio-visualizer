import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getVisiblePortfolioIdsForRole, type Session } from '@/lib/auth';
import { buildPortfolioContext, type ContextHolding } from '@/lib/portfolio-context';
import { calendarDates } from '@/lib/portfolio-history';
import { fetchPriceSeries } from '@/lib/stocks';
import { taipeiDate } from '@/lib/chart-period';
import { RISK_FREE, US_DIVIDEND_WITHHOLDING } from '@/lib/analytics/metrics';
import {
  cleanTaiwanSeries,
  combineIndexes,
  dropFxOutliers,
  fillDaily,
  sampleIndexes,
  totalReturnIndex,
  worstYear,
  type PricePoint,
  type PriceSeries,
  type Rebalance,
} from '@/lib/backtest';
import {
  annualizedVolatility,
  benchmarkExcessReturn,
  drawdownSeries,
  drawdownStats,
  periodReturns,
  sharpeRatio,
  sortinoRatio,
} from '@/lib/metrics';

const EARLIEST = '2004-04-01'; // Yahoo 的 USDTWD 自此才有資料
const MAX_POINTS = 600;

const querySchema = z.object({
  portfolio_id: z.uuid().nullable(),
  start: z.iso.date().nullable(),
  rebalance: z.enum(['yearly', 'none']).nullable(),
  exclude: z.string().max(1000).nullable(),
});

interface Asset {
  holding: ContextHolding;
  series: PriceSeries;
  firstDate: string | null; // 可靠資料的第一天；抓不到價格為 null
  included: boolean;
}

async function loadAssets(holdings: ContextHolding[], excluded: Set<string>, today: string): Promise<Asset[]> {
  return Promise.all(holdings.map(async (holding) => {
    const raw = await fetchPriceSeries(holding.symbol, EARLIEST, today);
    const series = holding.market === 'TW' ? cleanTaiwanSeries(holding.symbol, raw) : raw;
    const firstDate = series.closes[0]?.date ?? null;
    const included = firstDate !== null && holding.valueTwd > 0 && !excluded.has(holding.symbol);
    return { holding, series, firstDate, included };
  }));
}

interface SimulationInput {
  assets: Asset[]; // 只含納入回測的標的
  weights: number[];
  fx: PricePoint[];
  benchmark: PricePoint[];
  start: string;
  today: string;
  rebalance: Rebalance;
}

function simulate({ assets, weights, fx, benchmark, start, today, rebalance }: SimulationInput) {
  const dates = calendarDates(start, today);
  if (dates.length < 2) return null;
  const rates = fillDaily(fx, dates).map((rate) => rate ?? fx[0].close);
  const ones = rates.map(() => 1);

  const indexes = assets.map(({ holding, series }) => holding.market === 'US'
    ? totalReturnIndex(series, dates, rates, US_DIVIDEND_WITHHOLDING)
    : totalReturnIndex(series, dates, ones, 0));
  const index = combineIndexes(indexes, weights, dates, rebalance);
  const benchmarkIndex = benchmark.length > 0 && benchmark[0].date <= start
    ? totalReturnIndex({ closes: benchmark, dividends: [] }, dates, rates, 0)
    : null;

  const returns = periodReturns(dates, index);
  const benchmarkReturns = benchmarkIndex ? periodReturns(dates, benchmarkIndex) : null;
  const drawdowns = drawdownSeries(index);
  const benchmarkDrawdowns = benchmarkIndex ? drawdownSeries(benchmarkIndex) : null;
  const lowest = (values: number[]): number => values.indexOf(Math.min(...values));
  const keep = [lowest(drawdowns), ...(benchmarkDrawdowns ? [lowest(benchmarkDrawdowns)] : [])];

  return {
    start,
    end: today,
    returns,
    assetReturns: indexes.map((values) => values[values.length - 1] - 1),
    volatility: annualizedVolatility(index),
    sharpe: sharpeRatio(index, RISK_FREE),
    sortino: sortinoRatio(index, RISK_FREE),
    worstYear: worstYear(index),
    drawdown: drawdownStats(dates, drawdowns),
    benchmark: {
      name: 'S&P 500（含息）',
      total: benchmarkReturns?.total ?? null,
      excess: benchmarkExcessReturn(returns.total, benchmarkReturns?.total ?? null),
    },
    points: sampleIndexes(dates.length, MAX_POINTS, keep).map((i) => ({
      date: dates[i],
      growth: index[i],
      benchmarkGrowth: benchmarkIndex ? benchmarkIndex[i] : null,
      drawdown: drawdowns[i],
      benchmark: benchmarkDrawdowns ? benchmarkDrawdowns[i] : null,
    })),
  };
}

// GET: 以目前持股比例回推過去表現；start 省略 = 資料允許的最長期間
export async function getBacktest(request: Request, session: Session): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);
    const parsed = querySchema.safeParse({
      portfolio_id: searchParams.get('portfolio_id'),
      start: searchParams.get('start'),
      rebalance: searchParams.get('rebalance'),
      exclude: searchParams.get('exclude'),
    });
    const today = taipeiDate(new Date());
    if (!parsed.success || (parsed.data.start && parsed.data.start >= today)) {
      return NextResponse.json({ error: '回測條件格式錯誤' }, { status: 400 });
    }
    const { portfolio_id: portfolioId, start: requested, rebalance, exclude } = parsed.data;

    const visibleIds = await getVisiblePortfolioIdsForRole(session);
    if (visibleIds !== null && portfolioId && !visibleIds.includes(portfolioId)) {
      return NextResponse.json({ error: '無權限檢視此投資組合' }, { status: 403 });
    }

    const { holdings } = await buildPortfolioContext(portfolioId, visibleIds, session);
    if (holdings.length === 0) return NextResponse.json({ data: null });

    const [assets, fxSeries, benchmarkSeries] = await Promise.all([
      loadAssets(holdings, new Set(exclude?.split(',') ?? []), today),
      fetchPriceSeries('USDTWD=X', EARLIEST, today),
      fetchPriceSeries('^SP500TR', EARLIEST, today),
    ]);
    const fx = dropFxOutliers(fxSeries.closes);
    if (fx.length === 0) {
      return NextResponse.json({ error: '暫時抓不到歷史匯率，請稍後再試' }, { status: 503 });
    }

    const used = assets.filter(({ included }) => included);
    const totalValue = used.reduce((sum, { holding }) => sum + holding.valueTwd, 0);
    const weights = used.map(({ holding }) => holding.valueTwd / totalValue);
    // 起日受最晚才有資料的那一檔限制
    const youngest = used.reduce<Asset | null>(
      (latest, asset) => (!latest || asset.firstDate! > latest.firstDate! ? asset : latest), null);
    const available = [youngest?.firstDate ?? EARLIEST, fx[0].date].sort()[1];
    const limited = !requested || requested < available;
    const result = used.length === 0 ? null : simulate({
      assets: used, weights, fx, benchmark: benchmarkSeries.closes, today,
      start: limited ? available : requested, rebalance: rebalance ?? 'yearly',
    });

    return NextResponse.json({
      data: {
        holdings: assets.map(({ holding, firstDate, included }) => {
          const position = used.findIndex((asset) => asset.holding.symbol === holding.symbol);
          return {
            symbol: holding.symbol,
            included,
            firstDate,
            weight: position < 0 ? 0 : weights[position],
            total: position < 0 ? null : result?.assetReturns[position] ?? null,
          };
        }),
        limitedBy: limited && youngest?.firstDate === available ? youngest.holding.symbol : null,
        result,
      },
    });
  } catch (err) {
    console.error('計算組合回測失敗:', err);
    return NextResponse.json({ error: '伺服器錯誤' }, { status: 500 });
  }
}
