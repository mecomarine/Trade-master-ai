import { resolveInstrumentSpec } from '../shared/instruments.ts';
import type { Candle, EngineId, MarketDataMeta, MarketRegime, Timeframe } from '../shared/types.ts';
import { runSingleEngine } from './engines.ts';
import { computeBatchSnapshots } from './quantBridge.ts';

export interface BacktestParams {
  engineId: EngineId;
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  meta: MarketDataMeta;
  spreadPips: number;
  commissionPerLot: number;
  slippagePips: number;
  riskPerTradePct: number;
  inSampleRatio: number; // e.g. 0.65
  targetTp: 'tp1' | 'tp2';
}

export interface SimulatedTrade {
  id: number;
  split: 'IN_SAMPLE' | 'OUT_OF_SAMPLE';
  fold: number;
  direction: 'BUY' | 'SELL';
  signalTime: string;
  entryTime: string;
  exitTime: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  exitPrice: number;
  exitReason: 'TP_HIT' | 'SL_HIT' | 'TIMEOUT';
  grossR: number;
  costR: number;
  netR: number;
  pnlPct: number;
  equityAfter: number;
  regime: MarketRegime;
  barsHeld: number;
  mfeR: number;
  maeR: number;
}

export interface BacktestResult {
  engineId: EngineId;
  symbol: string;
  timeframe: Timeframe;
  dataProvider: string;
  mappedSymbol: string;
  candleCount: number;
  startTimestamp: string;
  endTimestamp: string;
  spreadPips: number;
  commissionPerLot: number;
  slippagePips: number;
  riskPerTradePct: number;
  inSampleRatio: number;
  lookAheadPreventionNote: string;
  survivorshipNote: string;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  avgRiskToReward: number;
  expectancyR: number;
  sharpeRatio: number | null;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  oosTotalTrades: number;
  oosWinRate: number;
  oosProfitFactor: number;
  oosExpectancyR: number;
  brierScore: number | null;
  productionReady: boolean;
  readinessReasons: string[];
  regimeBreakdown: Record<
    string,
    { trades: number; wins: number; winRate: number; expectancyR: number; netR: number }
  >;
  walkForwardFolds: Array<{
    fold: number;
    trainRange: string;
    testRange: string;
    trainTrades: number;
    testTrades: number;
    testWinRate: number;
    testProfitFactor: number;
    testExpectancyR: number;
  }>;
  equityCurve: Array<{
    tradeIndex: number;
    time: string;
    equity: number;
    drawdownPct: number;
    split: 'IN_SAMPLE' | 'OUT_OF_SAMPLE';
  }>;
  tradesSample: SimulatedTrade[];
}

function calcSubsetMetrics(trades: SimulatedTrade[]) {
  const n = trades.length;
  if (n === 0) {
    return {
      total: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      profitFactor: 0,
      expectancyR: 0,
      avgRR: 0,
      maxConsecW: 0,
      maxConsecL: 0,
    };
  }
  const wins = trades.filter((t) => t.netR > 0);
  const losses = trades.filter((t) => t.netR <= 0);
  const grossWin = wins.reduce((a, t) => a + t.netR, 0);
  const grossLoss = Math.abs(losses.reduce((a, t) => a + t.netR, 0));
  const pf = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;
  const avgWin = wins.length ? grossWin / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const avgRR = avgLoss > 0 ? avgWin / avgLoss : avgWin;
  const exp = trades.reduce((a, t) => a + t.netR, 0) / n;

  let cw = 0;
  let cl = 0;
  let maxW = 0;
  let maxL = 0;
  for (const t of trades) {
    if (t.netR > 0) {
      cw++;
      cl = 0;
      if (cw > maxW) maxW = cw;
    } else {
      cl++;
      cw = 0;
      if (cl > maxL) maxL = cl;
    }
  }
  return {
    total: n,
    wins: wins.length,
    losses: losses.length,
    winRate: Number((wins.length / n).toFixed(4)),
    profitFactor: Number(Math.min(pf, 99).toFixed(2)),
    expectancyR: Number(exp.toFixed(3)),
    avgRR: Number(avgRR.toFixed(2)),
    maxConsecW: maxW,
    maxConsecL: maxL,
  };
}

export async function runHistoricalBacktest(params: BacktestParams): Promise<BacktestResult> {
  const { candles, symbol, timeframe, engineId, meta } = params;
  const spec = resolveInstrumentSpec(symbol);
  if (!spec) throw new Error(`Unsupported symbol: ${symbol}`);
  if (candles.length < 90) {
    throw new Error(
      `At least 90 verified historical candles are required for walk-forward backtesting; received ${candles.length}.`
    );
  }

  const warmup = 55;
  const maxIdx = candles.length - 3;
  // Adaptive step so Python batch computation finishes fast (<3s) while remaining granular
  const span = maxIdx - warmup;
  const step = span > 260 ? 2 : 1;
  const evalIndices: number[] = [];
  for (let i = warmup; i <= maxIdx; i += step) {
    evalIndices.push(i);
  }

  // Strictly causal non-lookahead batch snapshot generation in Python 3.11
  // Each snapshot[idx] is computed ONLY from candles[0..idx].
  const snapshots = await computeBatchSnapshots(candles, evalIndices);

  const splitIndex = Math.floor(warmup + (candles.length - warmup) * params.inSampleRatio);
  const foldSpan = Math.floor((candles.length - warmup) / 3);

  const spreadPrice = params.spreadPips * spec.pipSize;
  const slippagePrice = params.slippagePips * spec.pipSize;
  const pipValuePerLot = spec.pipValuePerLotUsd;
  const riskPct = Math.max(0.1, Math.min(5, params.riskPerTradePct));

  let equity = 100.0; // Normalized 100 index
  let peakEquity = 100.0;
  let maxDd = 0;
  const trades: SimulatedTrade[] = [];
  const equityCurve: BacktestResult['equityCurve'] = [
    {
      tradeIndex: 0,
      time: new Date(candles[warmup].time * 1000).toISOString(),
      equity: 100,
      drawdownPct: 0,
      split: 'IN_SAMPLE',
    },
  ];

  let nextAllowedBar = warmup;
  const maxHoldBars = 36;

  for (const idx of evalIndices) {
    if (idx < nextAllowedBar) continue;
    const snap = snapshots[String(idx)];
    if (!snap) continue;

    const signal = runSingleEngine(engineId, {
      symbol,
      timeframe,
      meta,
      snap,
      htfTimeframe: null, // Strictly avoid lookahead leaking incomplete HTF bars!
      htfSnap: null,
      now: new Date(candles[idx].time * 1000),
    });

    if (signal.direction === 'WAIT' || signal.stopLoss === null) continue;
    const target = params.targetTp === 'tp1' ? signal.takeProfit1 : signal.takeProfit2;
    if (target === null) continue;

    // Execute on NEXT bar open (idx + 1) — zero look-ahead bias!
    const entryBarIdx = idx + 1;
    if (entryBarIdx >= candles.length - 1) break;
    const entryBar = candles[entryBarIdx];
    const dir = signal.direction;

    const rawEntry = entryBar.open;
    // Apply half-spread + slippage against trader on entry
    const entryFill =
      dir === 'BUY'
        ? rawEntry + spreadPrice * 0.5 + slippagePrice
        : rawEntry - spreadPrice * 0.5 - slippagePrice;

    const intendedRisk = Math.abs((signal.entryPrice ?? candles[idx].close) - signal.stopLoss);
    if (intendedRisk <= spec.pipSize * 1.5) continue;

    const sl = dir === 'BUY' ? entryFill - intendedRisk : entryFill + intendedRisk;
    const rewardMult = params.targetTp === 'tp1' ? 1.5 : 2.5;
    const tp = dir === 'BUY' ? entryFill + intendedRisk * rewardMult : entryFill - intendedRisk * rewardMult;

    // Walk forward bar by bar checking conservative intrabar fill (SL checked BEFORE TP!)
    let exitBarIdx = Math.min(candles.length - 1, entryBarIdx + maxHoldBars);
    let exitPrice = candles[exitBarIdx].close;
    let exitReason: SimulatedTrade['exitReason'] = 'TIMEOUT';
    let bestFav = 0;
    let worstAdv = 0;

    for (let k = entryBarIdx; k <= Math.min(candles.length - 1, entryBarIdx + maxHoldBars); k++) {
      const bar = candles[k];
      if (dir === 'BUY') {
        const fav = (bar.high - entryFill) / intendedRisk;
        const adv = (entryFill - bar.low) / intendedRisk;
        if (fav > bestFav) bestFav = fav;
        if (adv > worstAdv) worstAdv = adv;
        // Conservative: SL tested first if both hit in same candle
        if (bar.low <= sl) {
          exitBarIdx = k;
          exitPrice = sl - slippagePrice;
          exitReason = 'SL_HIT';
          break;
        }
        if (bar.high >= tp) {
          exitBarIdx = k;
          exitPrice = tp - spreadPrice * 0.5;
          exitReason = 'TP_HIT';
          break;
        }
      } else {
        const fav = (entryFill - bar.low) / intendedRisk;
        const adv = (bar.high - entryFill) / intendedRisk;
        if (fav > bestFav) bestFav = fav;
        if (adv > worstAdv) worstAdv = adv;
        if (bar.high >= sl) {
          exitBarIdx = k;
          exitPrice = sl + slippagePrice;
          exitReason = 'SL_HIT';
          break;
        }
        if (bar.low <= tp) {
          exitBarIdx = k;
          exitPrice = tp + spreadPrice * 0.5;
          exitReason = 'TP_HIT';
          break;
        }
      }
    }

    const grossMove = dir === 'BUY' ? exitPrice - entryFill : entryFill - exitPrice;
    const grossR = grossMove / intendedRisk;
    // Commission cost expressed in R-multiples
    const stopPips = intendedRisk / spec.pipSize;
    const commCostInR =
      stopPips > 0 && pipValuePerLot > 0
        ? params.commissionPerLot / (stopPips * pipValuePerLot)
        : 0;
    const netR = grossR - commCostInR;
    const pnlPct = netR * riskPct;

    equity = Math.max(1, equity * (1 + pnlPct / 100));
    if (equity > peakEquity) peakEquity = equity;
    const dd = ((peakEquity - equity) / peakEquity) * 100;
    if (dd > maxDd) maxDd = dd;

    const split: 'IN_SAMPLE' | 'OUT_OF_SAMPLE' = idx < splitIndex ? 'IN_SAMPLE' : 'OUT_OF_SAMPLE';
    const fold = Math.min(3, Math.floor((idx - warmup) / Math.max(1, foldSpan)) + 1);

    const t: SimulatedTrade = {
      id: trades.length + 1,
      split,
      fold,
      direction: dir,
      signalTime: new Date(candles[idx].time * 1000).toISOString(),
      entryTime: new Date(entryBar.time * 1000).toISOString(),
      exitTime: new Date(candles[exitBarIdx].time * 1000).toISOString(),
      entryPrice: Number(entryFill.toFixed(spec.decimals)),
      stopLoss: Number(sl.toFixed(spec.decimals)),
      takeProfit: Number(tp.toFixed(spec.decimals)),
      exitPrice: Number(exitPrice.toFixed(spec.decimals)),
      exitReason,
      grossR: Number(grossR.toFixed(3)),
      costR: Number(commCostInR.toFixed(3)),
      netR: Number(netR.toFixed(3)),
      pnlPct: Number(pnlPct.toFixed(3)),
      equityAfter: Number(equity.toFixed(3)),
      regime: snap.regime,
      barsHeld: Math.max(1, exitBarIdx - entryBarIdx),
      mfeR: Number(bestFav.toFixed(2)),
      maeR: Number(worstAdv.toFixed(2)),
    };
    trades.push(t);
    equityCurve.push({
      tradeIndex: t.id,
      time: t.exitTime,
      equity: t.equityAfter,
      drawdownPct: Number(dd.toFixed(2)),
      split,
    });

    // No overlapping simultaneous positions on same instrument
    nextAllowedBar = exitBarIdx + 1;
  }

  const allM = calcSubsetMetrics(trades);
  const oosTrades = trades.filter((t) => t.split === 'OUT_OF_SAMPLE');
  const oosM = calcSubsetMetrics(oosTrades);

  // Per-trade annualized Sharpe ratio approximation when >= 5 trades
  let sharpeRatio: number | null = null;
  if (trades.length >= 5) {
    const rets = trades.map((t) => t.pnlPct);
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
    const std = Math.sqrt(variance);
    if (std > 0) {
      sharpeRatio = Number(((mean / std) * Math.sqrt(Math.min(252, trades.length * 4))).toFixed(2));
    }
  }

  // Empirical Brier score on OOS trades using in-sample win rate as calibrated forecast
  const isTrades = trades.filter((t) => t.split === 'IN_SAMPLE');
  const isWinRate = isTrades.length > 0 ? isTrades.filter((t) => t.netR > 0).length / isTrades.length : null;
  const brierScore =
    isWinRate !== null && oosTrades.length >= 5
      ? Number(
          (
            oosTrades.reduce((a, t) => a + ((t.netR > 0 ? 1 : 0) - isWinRate) ** 2, 0) /
            oosTrades.length
          ).toFixed(4)
        )
      : null;

  // Performance by market regime
  const regimes: MarketRegime[] = [
    'TRENDING_BULL',
    'TRENDING_BEAR',
    'RANGING_LOW_VOL',
    'RANGING_HIGH_VOL',
    'TRANSITIONAL_CHOP',
  ];
  const regimeBreakdown: BacktestResult['regimeBreakdown'] = {};
  for (const r of regimes) {
    const sub = trades.filter((t) => t.regime === r);
    const wins = sub.filter((t) => t.netR > 0).length;
    const netR = sub.reduce((a, t) => a + t.netR, 0);
    regimeBreakdown[r] = {
      trades: sub.length,
      wins,
      winRate: sub.length ? Number((wins / sub.length).toFixed(4)) : 0,
      expectancyR: sub.length ? Number((netR / sub.length).toFixed(3)) : 0,
      netR: Number(netR.toFixed(2)),
    };
  }

  // 3-fold walk-forward validation summary
  const walkForwardFolds = [1, 2, 3].map((f) => {
    const fStart = warmup + (f - 1) * foldSpan;
    const fEnd = f === 3 ? candles.length - 1 : Math.min(candles.length - 1, warmup + f * foldSpan);
    const fTrainTrades = trades.filter((t) => t.fold < f);
    const fTestTrades = trades.filter((t) => t.fold === f);
    const fm = calcSubsetMetrics(fTestTrades);
    return {
      fold: f,
      trainRange:
        f === 1
          ? 'Warmup baseline'
          : `${new Date(candles[warmup].time * 1000).toISOString().slice(0, 10)} → ${new Date(candles[fStart].time * 1000).toISOString().slice(0, 10)}`,
      testRange: `${new Date(candles[fStart].time * 1000).toISOString().slice(0, 10)} → ${new Date(candles[fEnd].time * 1000).toISOString().slice(0, 10)}`,
      trainTrades: fTrainTrades.length,
      testTrades: fm.total,
      testWinRate: fm.winRate,
      testProfitFactor: fm.profitFactor,
      testExpectancyR: fm.expectancyR,
    };
  });

  // Strict institutional production-readiness gate
  const readinessReasons: string[] = [];
  if (oosM.total < 30) {
    readinessReasons.push(`Out-of-sample trade count too small (${oosM.total} < 30 minimum for statistical power).`);
  }
  if (oosM.profitFactor < 1.25) {
    readinessReasons.push(`Out-of-sample profit factor below gate (${oosM.profitFactor.toFixed(2)} < 1.25).`);
  }
  if (oosM.expectancyR <= 0) {
    readinessReasons.push(`Out-of-sample expectancy is non-positive (${oosM.expectancyR.toFixed(3)}R).`);
  }
  if (maxDd > 15) {
    readinessReasons.push(`Maximum drawdown exceeds 15% cap (${maxDd.toFixed(2)}%).`);
  }
  const productionReady = readinessReasons.length === 0;
  if (productionReady) {
    readinessReasons.push('Passed all OOS gates (≥30 OOS trades, OOS PF ≥1.25, positive expectancy, max DD ≤15%). Continue forward paper-trading verification.');
  }

  return {
    engineId,
    symbol,
    timeframe,
    dataProvider: meta.provider,
    mappedSymbol: meta.mappedSymbol,
    candleCount: candles.length,
    startTimestamp: new Date(candles[0].time * 1000).toISOString(),
    endTimestamp: new Date(candles[candles.length - 1].time * 1000).toISOString(),
    spreadPips: params.spreadPips,
    commissionPerLot: params.commissionPerLot,
    slippagePips: params.slippagePips,
    riskPerTradePct: riskPct,
    inSampleRatio: params.inSampleRatio,
    lookAheadPreventionNote:
      'Every bar snapshot sliced strictly to candles[0..i]. Signals execute at bar[i+1].open. Intrabar SL tested before TP. Higher-timeframe bar excluded during historical replay to eliminate unclosed-bar leakage.',
    survivorshipNote:
      'Evaluated on single active continuous/spot instrument history. Multi-asset portfolio tests should include delisted/illiquid instruments separately.',
    totalTrades: allM.total,
    winningTrades: allM.wins,
    losingTrades: allM.losses,
    winRate: allM.winRate,
    profitFactor: allM.profitFactor,
    netReturnPct: Number((equity - 100).toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    avgRiskToReward: allM.avgRR,
    expectancyR: allM.expectancyR,
    sharpeRatio,
    maxConsecutiveWins: allM.maxConsecW,
    maxConsecutiveLosses: allM.maxConsecL,
    oosTotalTrades: oosM.total,
    oosWinRate: oosM.winRate,
    oosProfitFactor: oosM.profitFactor,
    oosExpectancyR: oosM.expectancyR,
    brierScore,
    productionReady,
    readinessReasons,
    regimeBreakdown,
    walkForwardFolds,
    equityCurve,
    tradesSample: trades.slice(-80).reverse(),
  };
}
