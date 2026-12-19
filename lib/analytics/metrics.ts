import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase';
import { getVisiblePortfolioIdsForRole, scopeQuery, type Session } from '@/lib/auth';
import { buildEquityCurve, type EquityLot } from '@/lib/equity-curve';
import { buildDenseRateMap } from '@/lib/portfolio-history';
import { fetchHistory, fetchDividends } from '@/lib/stocks';
import { taipeiDate } from '@/lib/chart-period';
import {
  benchmarkExcessReturn,
  drawdownStats,
  drawdownSeries,
  annualizedVolatility,
  sharpeRatio,
  sortinoRatio,
  xirr,
  winRate,
  periodReturns,
  linkTwrIndex,
  addDayFlow,
  sharesAcquired,
  indexAfterLastGap,
  type CashFlow,
  type DayFlow,
} from '@/lib/metrics';

// 無風險利率（年化）：台美折衷，用於 Sharpe；可日後移入設定
export const RISK_FREE = 0.015;
// 美股配息對台灣居民預扣 30%，績效只算實際入帳的部分
export const US_DIVIDEND_WITHHOLDING = 0.3;

interface SellTxRow {
  holding_id: string;
  symbol: string;
  shares: number;
  price: number;
  transaction_date: string;
  market: 'US' | 'TW';
  realized_pnl_twd: number | null;
}

interface PricePoint {
  date: string;
  close: number;
}

function buildBenchmarkValues(
  history: PricePoint[],
  dates: string[],
  rates: Map<string, number>
): number[] {
  if (history.length === 0) return [];
  const sparsePrices = new Map(history.map((point) => [point.date, point.close]));
  const densePrices = buildDenseRateMap(sparsePrices, dates);
  return dates.map((date) => (densePrices.get(date) ?? 0) * (rates.get(date) ?? 32));
}

// GET: 計算進階績效指標（TWR / XIRR / 波動率 / Sharpe / 勝率）+ underwater 序列
export async function getMetrics(request: Request, session: Session) {
  try {

    const { searchParams } = new URL(request.url);
    const portfolioId = searchParams.get('portfolio_id');

    const visibleIds = await getVisiblePortfolioIdsForRole(session);
    if (visibleIds !== null && portfolioId && !visibleIds.includes(portfolioId)) {
      return NextResponse.json({ error: '無權限檢視此投資組合' }, { status: 403 });
    }

    const supabase = createServerClient();

    // 含軟刪除 lot（shares=0），用於重建歷史與還原原始投入
    let holdingsQuery = scopeQuery(
      supabase.from('holdings').select('id, symbol, shares, cost_price, purchase_date, market'),
      session
    ).order('purchase_date', { ascending: true });

    if (portfolioId) {
      holdingsQuery = holdingsQuery.eq('portfolio_id', portfolioId);
    } else if (visibleIds !== null) {
      if (visibleIds.length === 0) return NextResponse.json({ data: null });
      holdingsQuery = holdingsQuery.in('portfolio_id', visibleIds);
    }

    const { data: holdings, error } = await holdingsQuery;
    if (error) {
      console.error('取得持股失敗:', error);
      return NextResponse.json({ error: '取得持股失敗' }, { status: 500 });
    }
    if (!holdings || holdings.length === 0) return NextResponse.json({ data: null });

    const holdingIds = holdings.map((h) => h.id);

    // 兩種範圍的賣出：
    // - matchedSells：對應「現存 lot」，供權益曲線還原 + XIRR 賣出流入（與買入流出相配對）
    // - realizedSells：整個投組的已實現賣出（用 portfolio_id），供勝率——
    //   因為被硬刪除的 lot 其賣出仍是真實平倉紀錄，用 holding_id 篩會漏掉
    let realizedQuery = scopeQuery(
      supabase
        .from('transactions')
        .select('symbol, market, price, transaction_date, created_at, realized_pnl_twd')
        .eq('type', 'sell'),
      session
    );
    if (portfolioId) {
      realizedQuery = realizedQuery.eq('portfolio_id', portfolioId);
    } else if (visibleIds !== null) {
      realizedQuery = realizedQuery.in('portfolio_id', visibleIds);
    }

    const [{ data: matched }, { data: realized }] = await Promise.all([
      scopeQuery(
        supabase
          .from('transactions')
          .select('holding_id, symbol, shares, price, transaction_date, market, realized_pnl_twd')
          .in('holding_id', holdingIds)
          .eq('type', 'sell'),
        session
      ),
      realizedQuery,
    ]);

    const sellRows = (matched ?? []) as SellTxRow[];
    const realizedSells = (realized ?? []) as {
      symbol: string;
      market: string;
      price: number;
      transaction_date: string;
      created_at: string;
      realized_pnl_twd: number | null;
    }[];

    const earliestDate = holdings[0].purchase_date;
    const symbols = [...new Set((holdings as EquityLot[]).map((h) => h.symbol))];
    const [curve, benchmarkHistory, dividendEvents] = await Promise.all([
      buildEquityCurve(
        holdings as EquityLot[],
        sellRows.map((s) => ({
          holding_id: s.holding_id,
          shares: s.shares,
          transaction_date: s.transaction_date,
        }))
      ),
      // 績效含配息，對照組也用含息的 S&P 500 總報酬指數才公平
      fetchHistory('^SP500TR', { startDate: earliestDate }),
      Promise.all(symbols.map(async (symbol) => ({ symbol, events: await fetchDividends(symbol, earliestDate) }))),
    ]);

    if (curve.values.length < 2) return NextResponse.json({ data: null });

    const windowStart = indexAfterLastGap(curve.dates);
    const dates = curve.dates.slice(windowStart);
    const values = curve.values.slice(windowStart);
    const startDate = dates[0];
    if (dates.length < 2) return NextResponse.json({ data: null });

    // 現金流：買入為流出、賣出為流入、期末市值為流入
    // 同時建立每日買進／賣出 TWD 映射，供 TWR 指數剝離買賣干擾
    const flows: CashFlow[] = [];
    const dayFlows = new Map<string, DayFlow>();

    for (const lot of holdings as EquityLot[]) {
      const isUS = lot.market === 'US';
      if (lot.purchase_date < startDate) {
        const held = curve.getSharesAtDate(lot, startDate);
        if (held <= 0) continue;
        const fx = isUS ? curve.denseRateMap.get(startDate) ?? 32 : 1;
        const cost = held * Number(lot.cost_price) * fx;
        flows.push({ date: startDate, amount: -cost });
        addDayFlow(dayFlows, startDate, cost, 0);
        continue;
      }
      const soldSameDay = sellRows
        .filter((s) => s.holding_id === lot.id && s.transaction_date === lot.purchase_date)
        .reduce((sum, s) => sum + Number(s.shares), 0);
      const originalShares = sharesAcquired(
        curve.getSharesAtDate(lot, lot.purchase_date),
        soldSameDay
      );
      if (originalShares <= 0) continue;
      const fx = isUS ? curve.denseRateMap.get(lot.purchase_date) ?? 32 : 1;
      const cost = originalShares * Number(lot.cost_price) * fx;
      flows.push({ date: lot.purchase_date, amount: -cost });
      addDayFlow(dayFlows, lot.purchase_date, cost, 0);
    }
    for (const s of sellRows) {
      if (s.transaction_date < startDate) continue;
      const isUS = s.market === 'US';
      const fx = isUS ? curve.denseRateMap.get(s.transaction_date) ?? 32 : 1;
      const proceeds = Number(s.shares) * Number(s.price) * fx;
      flows.push({ date: s.transaction_date, amount: proceeds });
      addDayFlow(dayFlows, s.transaction_date, 0, proceeds);
    }
    const currentValue = values[values.length - 1];
    flows.push({ date: taipeiDate(new Date()), amount: currentValue });

    // 配息視為當天取回的現金：TWR 才是含息總報酬。看除息前一天收盤持股，與配息面板一致
    const dividendFlows: { date: string; amount: number }[] = [];
    for (const { symbol, events } of dividendEvents) {
      const lots = (holdings as EquityLot[]).filter((h) => h.symbol === symbol);
      for (const ev of events) {
        const dayBefore = new Date(Date.parse(ev.date) - 86_400_000).toISOString().slice(0, 10);
        const shares = lots.reduce((sum, lot) => sum + curve.getSharesAtDate(lot, dayBefore), 0);
        if (shares <= 0) continue;
        const isUS = lots[0].market === 'US';
        const fx = isUS ? curve.denseRateMap.get(ev.date) ?? 32 : 1;
        const net = isUS ? 1 - US_DIVIDEND_WITHHOLDING : 1;
        dividendFlows.push({ date: ev.date, amount: ev.amount * shares * fx * net });
      }
    }
    for (const d of dividendFlows) {
      if (d.date < startDate) continue;
      flows.push(d);
      addDayFlow(dayFlows, d.date, 0, d.amount);
    }

    const twrIndex = linkTwrIndex(dates, values, dayFlows);

    // 勝率：一次賣出動作為一筆決策。鍵與交易頁 groupSales 一致
    // （pro-rata 多 lot 同一 batch insert → created_at 相同 → 併為一筆；不同次賣出 created_at 不同 → 分開）
    const pnlByDecision = new Map<string, number>();
    for (const s of realizedSells) {
      if (s.transaction_date < startDate) continue;
      const key = `${s.transaction_date}|${s.symbol}|${s.market}|${s.price}|${s.created_at}`;
      pnlByDecision.set(key, (pnlByDecision.get(key) ?? 0) + Number(s.realized_pnl_twd ?? 0));
    }

    const vol = annualizedVolatility(twrIndex);
    // 前置基準 1：買進當日成交價→收盤的漲跌也算進報酬（只買不賣時累積 = 市值 ÷ 成本 − 1）
    const returns = periodReturns([dates[0], ...dates], [1, ...twrIndex]);
    // XIRR 本質是年化；與 TWR 同一口徑，未滿一年不外推
    const annualReturn = returns.annualized === null ? null : xirr(flows);
    const ddSeries = drawdownSeries(twrIndex);
    const benchmarkValues = buildBenchmarkValues(
      benchmarkHistory,
      dates,
      curve.denseRateMap
    );
    const benchmarkReturn = periodReturns(dates, benchmarkValues).total;
    const benchmarkDd = benchmarkValues.length ? drawdownSeries(benchmarkValues) : null;

    const summarizePrior = () => {
      const priorDates = curve.dates.slice(0, windowStart);
      const priorValues = curve.values.slice(0, windowStart);
      if (priorDates.length < 2) return null;
      const priorFlows = new Map<string, DayFlow>();
      for (const lot of holdings as EquityLot[]) {
        if (lot.purchase_date >= startDate) continue;
        const soldSameDay = sellRows
          .filter((s) => s.holding_id === lot.id && s.transaction_date === lot.purchase_date)
          .reduce((sum, s) => sum + Number(s.shares), 0);
        const originalShares = sharesAcquired(
          curve.getSharesAtDate(lot, lot.purchase_date),
          soldSameDay
        );
        if (originalShares <= 0) continue;
        const fx = lot.market === 'US' ? curve.denseRateMap.get(lot.purchase_date) ?? 32 : 1;
        addDayFlow(priorFlows, lot.purchase_date, originalShares * Number(lot.cost_price) * fx, 0);
      }
      for (const s of sellRows) {
        if (s.transaction_date >= startDate) continue;
        const fx = s.market === 'US' ? curve.denseRateMap.get(s.transaction_date) ?? 32 : 1;
        addDayFlow(priorFlows, s.transaction_date, 0, Number(s.shares) * Number(s.price) * fx);
      }
      for (const d of dividendFlows) {
        if (d.date < startDate) addDayFlow(priorFlows, d.date, 0, d.amount);
      }
      const priorIndex = linkTwrIndex(priorDates, priorValues, priorFlows);
      const priorReturns = periodReturns([priorDates[0], ...priorDates], [1, ...priorIndex]);
      const priorDrawdown = drawdownStats(priorDates, drawdownSeries(priorIndex));
      const realizedPnlTwd = realizedSells
        .filter((s) => s.transaction_date < startDate)
        .reduce((sum, s) => sum + Number(s.realized_pnl_twd ?? 0), 0);
      return {
        start: priorDates[0],
        end: priorDates[priorDates.length - 1],
        total: priorReturns.total,
        drawdown: priorDrawdown.trough,
        realizedPnlTwd: Math.round(realizedPnlTwd),
      };
    };

    const data = {
      xirr: annualReturn,
      volatility: vol,
      sharpe: sharpeRatio(twrIndex, RISK_FREE),
      sortino: sortinoRatio(twrIndex, RISK_FREE),
      winRate: winRate([...pnlByDecision.values()]),
      returns,
      benchmark: {
        name: 'S&P 500（含息）',
        total: benchmarkReturn,
        excess: benchmarkExcessReturn(returns.total, benchmarkReturn),
      },
      drawdown: drawdownStats(dates, ddSeries),
      windowStart: startDate,
      historyStart: curve.dates[0] ?? startDate,
      prior: windowStart >= 2 ? summarizePrior() : null,
      underwater: dates.map((date, i) => ({
        date,
        drawdown: ddSeries[i],
        benchmark: benchmarkDd ? benchmarkDd[i] : null,
        growth: twrIndex[i], // 供組合回測疊圖比較
      })),
    };

    return NextResponse.json({ data });
  } catch (err) {
    console.error('計算績效指標失敗:', err);
    return NextResponse.json({ error: '伺服器錯誤' }, { status: 500 });
  }
}
