import crypto from 'node:crypto';
import { resolveInstrumentSpec, TIMEFRAME_MAP } from '../shared/instruments.ts';
import { ENGINE_STRATEGY_PROFILES, STRATEGY_CURRICULA } from '../shared/strategyKnowledge.ts';
import type {
  ChartViewModuleItem,
  ConsensusAnalysis,
  ConsensusVerdict,
  Direction,
  EngineId,
  MarketDataMeta,
  QuantSnapshot,
  SignalLifecycleState,
  SignalType,
  StructuredSignal,
  Timeframe,
  TradeDecision,
  TwelveFactorItem,
} from '../shared/types.ts';

export const ENGINE_CATALOG: Array<{
  id: EngineId;
  name: string;
  shortName: string;
  methodology: string;
  specialty: string;
  baseWeight: number;
}> = [
  {
    id: 'minute_fx',
    name: 'Minute FX Engine',
    shortName: 'Minute FX',
    methodology: 'Multi-timeframe trend, early-entry momentum & breakout/reversal execution',
    specialty: 'Fast intraday structure, volatility-adjusted entry zones, and invalidation rules',
    baseWeight: 1.0,
  },
  {
    id: 'signals_trading',
    name: 'SignalsTrading 12-Factor Engine',
    shortName: 'SignalsTrading',
    methodology: '12-factor quantitative scorecard with weighted measurable calculations',
    specialty: 'Transparent per-factor voting across trend, EMA, RSI, MACD, S/R, liquidity, HTF & R:R',
    baseWeight: 1.15,
  },
  {
    id: 'gold_hunterz',
    name: 'GoldHunterZ Engine',
    shortName: 'GoldHunterZ',
    methodology: 'Precious-metals Smart Money Concepts, session liquidity & macro risk',
    specialty: 'Prioritizes XAUUSD with sweeps, OB, FVG, BOS/CHoCH, London/NY overlap & session filters',
    baseWeight: 1.1,
  },
  {
    id: 'chart_views',
    name: 'ChartViews 8-Module Engine',
    shortName: 'ChartViews',
    methodology: '8-module technical & macro synthesis (price action, Fib, BB, liquidity)',
    specialty: 'Screenshot-ready visual framework also computable on live OHLC feeds',
    baseWeight: 0.95,
  },
  {
    id: 'trenaly',
    name: 'Trenaly Pattern & Regime Engine',
    shortName: 'Trenaly',
    methodology: 'Directional regime classification & chart/candlestick pattern recognition',
    specialty: 'Out-of-sample calibrated probabilities (never invented when n < 15)',
    baseWeight: 1.05,
  },
  {
    id: 'trade_eyes',
    name: 'Trade Eyes CV & SMC Engine',
    shortName: 'Trade Eyes',
    methodology: 'Computer-vision chart extraction & institutional SMC zone mapping',
    specialty: 'Order blocks, unmitigated FVGs, liquidity pools, sweeps & MSS displacement',
    baseWeight: 1.0,
  },
];

// Pairwise methodology correlation matrix reflecting shared signal inputs.
// Ensures correlated engines (e.g. GoldHunterZ + Trade Eyes both using SMC) do NOT double-count as independent proofs.
export const ENGINE_IDS: EngineId[] = [
  'minute_fx',
  'signals_trading',
  'gold_hunterz',
  'chart_views',
  'trenaly',
  'trade_eyes',
];

export const STRATEGY_CORRELATION_MATRIX: number[][] = [
  // mfx   sig   gold  cv    tren  teyes
  [1.0, 0.64, 0.34, 0.48, 0.46, 0.31], // minute_fx
  [0.64, 1.0, 0.42, 0.56, 0.52, 0.38], // signals_trading
  [0.34, 0.42, 1.0, 0.39, 0.33, 0.74], // gold_hunterz (high correlation w/ trade_eyes SMC)
  [0.48, 0.56, 0.39, 1.0, 0.44, 0.41], // chart_views
  [0.46, 0.52, 0.33, 0.44, 1.0, 0.3], // trenaly
  [0.31, 0.38, 0.74, 0.41, 0.3, 1.0], // trade_eyes
];

export interface CalibrationLookup {
  sampleSize: number;
  winRate: number; // 0..1
  brierScore: number | null;
  profitFactor: number;
  sourceLabel: string;
}

export interface EngineContext {
  symbol: string;
  timeframe: Timeframe;
  meta: MarketDataMeta;
  snap: QuantSnapshot;
  htfTimeframe: Timeframe | null;
  htfSnap: QuantSnapshot | null;
  calibrationByEngine?: Partial<Record<EngineId, CalibrationLookup>>;
  now?: Date;
}

function roundPx(val: number, symbol: string): number {
  const dec = resolveInstrumentSpec(symbol)?.decimals ?? 2;
  const f = 10 ** dec;
  return Math.round(val * f) / f;
}

function expirationText(timeframe: Timeframe, now: Date): string {
  const tfMin = TIMEFRAME_MAP[timeframe]?.minutes ?? 15;
  const expiryBars = timeframe === '1m' ? 12 : timeframe === '5m' ? 10 : timeframe === '15m' ? 8 : timeframe === '1h' ? 6 : 4;
  const expiryDate = new Date(now.getTime() + tfMin * expiryBars * 60_000);
  return `${expiryBars} bars (${expiryDate.toISOString().replace('T', ' ').slice(0, 16)} UTC) or upon stop-loss invalidation`;
}

function getSessionInfo(now: Date, symbol: string) {
  const utcHour = now.getUTCHours();
  const dow = now.getUTCDay();
  const isCrypto = resolveInstrumentSpec(symbol)?.assetClass === 'crypto';
  let activeSession = 'Off-Hours / Rollover';
  let liquidityExpectation: 'LOW' | 'MODERATE' | 'HIGH' = 'LOW';

  if (isCrypto) {
    activeSession =
      utcHour >= 13 && utcHour < 21
        ? 'US Cash-Hour Crypto Overlap (24/7)'
        : utcHour >= 7 && utcHour < 13
        ? 'European Crypto Session (24/7)'
        : 'Asia-Pacific Crypto Session (24/7)';
    liquidityExpectation = utcHour >= 13 && utcHour < 21 ? 'HIGH' : 'MODERATE';
  } else if (dow === 6 || (dow === 0 && utcHour < 22) || (dow === 5 && utcHour >= 22)) {
    activeSession = 'Weekend Market Closed (Last Verified Session Close)';
    liquidityExpectation = 'LOW';
  } else if (utcHour >= 12 && utcHour < 16) {
    activeSession = 'London / New York Overlap (Peak XAUUSD Volume)';
    liquidityExpectation = 'HIGH';
  } else if (utcHour >= 7 && utcHour < 12) {
    activeSession = 'London Session';
    liquidityExpectation = 'HIGH';
  } else if (utcHour >= 16 && utcHour < 21) {
    activeSession = 'New York Afternoon Session';
    liquidityExpectation = 'MODERATE';
  } else if (utcHour >= 0 && utcHour < 7) {
    activeSession = 'Tokyo / Asian Session';
    liquidityExpectation = 'MODERATE';
  }

  const isUsMacroWindow = !isCrypto && dow >= 1 && dow <= 5 && ((utcHour === 12 && now.getUTCMinutes() >= 15) || utcHour === 13 || utcHour === 14 || utcHour === 18 || utcHour === 19);
  const newsRiskNote = isUsMacroWindow
    ? 'Elevated scheduled macro window (12:30–14:30 UTC US CPI/NFP/PCE or 18:00–19:30 UTC FOMC hours). Verify live economic calendar before entering.'
    : 'Standard session window. Live economic-wire feed requires external calendar integration; verify unscheduled central-bank remarks manually.';

  return { activeSession, utcHour, liquidityExpectation, newsRiskNote };
}

function buildDataSource(meta: MarketDataMeta) {
  return {
    provider: meta.provider,
    mappedSymbol: meta.mappedSymbol,
    timestamp: meta.lastCandleTime,
    timezone: meta.timezone,
    delaySeconds: meta.dataDelaySeconds,
    isProxy: meta.isProxy,
    disclaimer: meta.pricingDisclaimer,
  };
}

function buildProbability(cal: CalibrationLookup | undefined) {
  if (cal && cal.sampleSize >= 15) {
    const pct = Math.round(cal.winRate * 1000) / 10;
    return {
      value: pct,
      info: {
        calibrated: true,
        sampleSize: cal.sampleSize,
        brierScore: cal.brierScore,
        method: cal.sourceLabel,
        note: `Empirically calibrated from ${cal.sampleSize} out-of-sample trades (PF ${cal.profitFactor.toFixed(2)}). Past OOS rates do not guarantee future outcomes.`,
      },
    };
  }
  const n = cal?.sampleSize ?? 0;
  return {
    value: null,
    info: {
      calibrated: false,
      sampleSize: n,
      brierScore: null,
      method: 'Requires ≥ 15 out-of-sample trades',
      note:
        n > 0
          ? `Uncalibrated: only ${n} out-of-sample trades recorded (minimum 15 required to report calibrated probability).`
          : 'Uncalibrated: run a Walk-Forward Backtest on this instrument and timeframe to compute an empirical probability.',
    },
  };
}

function computeTradeLevels(
  symbol: string,
  direction: Direction,
  price: number,
  atr: number,
  snap: QuantSnapshot,
  style: 'market' | 'retest' | 'smc'
): {
  signalType: SignalType;
  entryPrice: number | null;
  entryZone: { low: number; high: number } | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rr: number | null;
} {
  if (direction === 'WAIT') {
    return {
      signalType: 'NONE',
      entryPrice: null,
      entryZone: null,
      stopLoss: null,
      tp1: null,
      tp2: null,
      tp3: null,
      rr: null,
    };
  }

  const safeAtr = Math.max(atr, price * 0.0005);
  const supports = snap.supportResistance.filter((z) => z.level < price).sort((a, b) => b.level - a.level);
  const resistances = snap.supportResistance.filter((z) => z.level > price).sort((a, b) => a.level - b.level);

  let entry = price;
  let zoneLow = price - safeAtr * 0.18;
  let zoneHigh = price + safeAtr * 0.18;
  let signalType: SignalType = 'MARKET ENTRY';
  let sl = direction === 'BUY' ? price - safeAtr * 1.5 : price + safeAtr * 1.5;

  if (direction === 'BUY') {
    if (style === 'smc') {
      const bullOb = snap.smc.orderBlocks.filter((o) => o.type === 'BULLISH' && o.zoneHigh <= price + safeAtr * 0.3).slice(-1)[0];
      const bullFvg = snap.smc.fairValueGaps.filter((f) => f.type === 'BULLISH' && f.gapHigh <= price + safeAtr * 0.25).slice(-1)[0];
      if (bullOb && price - bullOb.zoneHigh <= safeAtr * 1.8) {
        entry = (bullOb.zoneLow + bullOb.zoneHigh) / 2;
        zoneLow = bullOb.zoneLow;
        zoneHigh = bullOb.zoneHigh;
        sl = bullOb.zoneLow - safeAtr * 0.55;
        signalType = price > bullOb.zoneHigh + safeAtr * 0.2 ? 'BUY ON RETEST' : 'LIMIT ENTRY';
      } else if (bullFvg && price - bullFvg.midpoint <= safeAtr * 1.5) {
        entry = bullFvg.midpoint;
        zoneLow = bullFvg.gapLow;
        zoneHigh = bullFvg.gapHigh;
        sl = bullFvg.gapLow - safeAtr * 0.8;
        signalType = 'BUY ON RETEST';
      } else if (supports[0] && price - supports[0].level <= safeAtr * 2.2) {
        sl = supports[0].zoneLow - safeAtr * 0.45;
      }
    } else if (style === 'retest') {
      const pullbackAnchor = snap.ema['20'] && snap.ema['20'] < price && price - snap.ema['20'] <= safeAtr * 1.1 ? snap.ema['20'] : price - safeAtr * 0.3;
      entry = pullbackAnchor;
      zoneLow = entry - safeAtr * 0.2;
      zoneHigh = entry + safeAtr * 0.15;
      signalType = 'BUY ON RETEST';
      sl = supports[0] && entry - supports[0].zoneLow >= safeAtr * 0.8 && entry - supports[0].zoneLow <= safeAtr * 2.4
        ? supports[0].zoneLow - safeAtr * 0.35
        : entry - safeAtr * 1.45;
    } else {
      if (supports[0] && price - supports[0].zoneLow >= safeAtr * 0.85 && price - supports[0].zoneLow <= safeAtr * 2.4) {
        sl = supports[0].zoneLow - safeAtr * 0.35;
      }
    }
    const risk = Math.max(entry - sl, safeAtr * 0.75);
    sl = entry - risk;
    const tp1 = entry + risk * 1.5;
    const tp2 = entry + risk * 2.5;
    const tp3 = entry + risk * 3.5;
    return {
      signalType,
      entryPrice: roundPx(entry, symbol),
      entryZone: { low: roundPx(zoneLow, symbol), high: roundPx(zoneHigh, symbol) },
      stopLoss: roundPx(sl, symbol),
      tp1: roundPx(tp1, symbol),
      tp2: roundPx(tp2, symbol),
      tp3: roundPx(tp3, symbol),
      rr: Number(((tp2 - entry) / risk).toFixed(2)),
    };
  } else {
    if (style === 'smc') {
      const bearOb = snap.smc.orderBlocks.filter((o) => o.type === 'BEARISH' && o.zoneLow >= price - safeAtr * 0.3).slice(-1)[0];
      const bearFvg = snap.smc.fairValueGaps.filter((f) => f.type === 'BEARISH' && f.gapLow >= price - safeAtr * 0.25).slice(-1)[0];
      if (bearOb && bearOb.zoneLow - price <= safeAtr * 1.8) {
        entry = (bearOb.zoneLow + bearOb.zoneHigh) / 2;
        zoneLow = bearOb.zoneLow;
        zoneHigh = bearOb.zoneHigh;
        sl = bearOb.zoneHigh + safeAtr * 0.55;
        signalType = price < bearOb.zoneLow - safeAtr * 0.2 ? 'SELL ON RETEST' : 'LIMIT ENTRY';
      } else if (bearFvg && bearFvg.midpoint - price <= safeAtr * 1.5) {
        entry = bearFvg.midpoint;
        zoneLow = bearFvg.gapLow;
        zoneHigh = bearFvg.gapHigh;
        sl = bearFvg.gapHigh + safeAtr * 0.8;
        signalType = 'SELL ON RETEST';
      } else if (resistances[0] && resistances[0].level - price <= safeAtr * 2.2) {
        sl = resistances[0].zoneHigh + safeAtr * 0.45;
      }
    } else if (style === 'retest') {
      const pullbackAnchor = snap.ema['20'] && snap.ema['20'] > price && snap.ema['20'] - price <= safeAtr * 1.1 ? snap.ema['20'] : price + safeAtr * 0.3;
      entry = pullbackAnchor;
      zoneLow = entry - safeAtr * 0.15;
      zoneHigh = entry + safeAtr * 0.2;
      signalType = 'SELL ON RETEST';
      sl = resistances[0] && resistances[0].zoneHigh - entry >= safeAtr * 0.8 && resistances[0].zoneHigh - entry <= safeAtr * 2.4
        ? resistances[0].zoneHigh + safeAtr * 0.35
        : entry + safeAtr * 1.45;
    } else {
      if (resistances[0] && resistances[0].zoneHigh - price >= safeAtr * 0.85 && resistances[0].zoneHigh - price <= safeAtr * 2.4) {
        sl = resistances[0].zoneHigh + safeAtr * 0.35;
      }
    }
    const risk = Math.max(sl - entry, safeAtr * 0.75);
    sl = entry + risk;
    const tp1 = entry - risk * 1.5;
    const tp2 = entry - risk * 2.5;
    const tp3 = entry - risk * 3.5;
    return {
      signalType,
      entryPrice: roundPx(entry, symbol),
      entryZone: { low: roundPx(zoneLow, symbol), high: roundPx(zoneHigh, symbol) },
      stopLoss: roundPx(sl, symbol),
      tp1: roundPx(tp1, symbol),
      tp2: roundPx(tp2, symbol),
      tp3: roundPx(tp3, symbol),
      rr: Number(((entry - tp2) / risk).toFixed(2)),
    };
  }
}

function buildMtfInfo(direction: Direction, ctx: EngineContext) {
  if (!ctx.htfTimeframe || !ctx.htfSnap) {
    return {
      higherTimeframe: ctx.htfTimeframe,
      htfTrend: 'UNAVAILABLE' as const,
      aligned: direction === 'WAIT',
      summary: ctx.htfTimeframe
        ? `Higher timeframe (${ctx.htfTimeframe}) feed unavailable for confirmation.`
        : 'Weekly is the top timeframe; no higher timeframe applies.',
    };
  }
  const ht = ctx.htfSnap.trend.direction;
  const aligned =
    (direction === 'BUY' && ht === 'BULLISH') ||
    (direction === 'SELL' && ht === 'BEARISH') ||
    direction === 'WAIT';
  return {
    higherTimeframe: ctx.htfTimeframe,
    htfTrend: ht,
    aligned,
    summary: `${ctx.htfTimeframe.toUpperCase()} trend is ${ht} (structure ${ctx.htfSnap.trend.structureSequence}, ADX ${ctx.htfSnap.adx14.adx ?? 'N/A'}, RSI ${ctx.htfSnap.rsi14 ?? 'N/A'}).`,
  };
}

// ENGINE 1: MINUTE FX-STYLE ENGINE
export function runMinuteFxEngine(ctx: EngineContext): StructuredSignal {
  const { symbol, timeframe, snap, htfSnap, meta } = ctx;
  const now = ctx.now ?? new Date();
  const price = snap.lastClose;
  const atr = snap.atr14 ?? price * 0.002;
  const adx = snap.adx14.adx ?? 0;
  const rsi = snap.rsi14 ?? 50;
  const macdH = snap.macd.histogram ?? 0;
  const macdPrev = snap.macd.prevHistogram ?? 0;
  const stochK = snap.stochastic.k ?? 50;
  const stochD = snap.stochastic.d ?? 50;

  let score = 0;
  const reasons: string[] = [];

  // Trend & early entry EMA9/EMA20 reclaim
  if (snap.trend.direction === 'BULLISH') {
    score += 22;
    reasons.push(`Trend bullish (${snap.trend.structureSequence}, slope ${snap.trend.linRegSlopePctPerBar}%/bar)`);
  } else if (snap.trend.direction === 'BEARISH') {
    score -= 22;
    reasons.push(`Trend bearish (${snap.trend.structureSequence}, slope ${snap.trend.linRegSlopePctPerBar}%/bar)`);
  }

  if (snap.ema['9'] && snap.ema['20']) {
    const bullCross = snap.emaPrev['9'] && snap.emaPrev['20'] && snap.emaPrev['9'] <= snap.emaPrev['20'] && snap.ema['9'] > snap.ema['20'];
    const bearCross = snap.emaPrev['9'] && snap.emaPrev['20'] && snap.emaPrev['9'] >= snap.emaPrev['20'] && snap.ema['9'] < snap.ema['20'];
    if (bullCross) {
      score += 18;
      reasons.push('Early-entry EMA 9 crossed above EMA 20');
    } else if (bearCross) {
      score -= 18;
      reasons.push('Early-entry EMA 9 crossed below EMA 20');
    } else if (snap.ema['9'] > snap.ema['20'] && price > snap.ema['20']) {
      score += 10;
    } else if (snap.ema['9'] < snap.ema['20'] && price < snap.ema['20']) {
      score -= 10;
    }
  }

  // Breakout, Failed Breakout penalty, or Reversal
  let earlyTrigger = 'None';
  if (snap.breakout.status === 'BULLISH_BREAKOUT' || snap.breakout.status === 'BULLISH_RETEST') {
    score += 20;
    earlyTrigger = snap.breakout.status;
    reasons.push(`${snap.breakout.status.replace(/_/g, ' ')} at ${roundPx(snap.breakout.level ?? price, symbol)}`);
  } else if (snap.breakout.status === 'BEARISH_BREAKOUT' || snap.breakout.status === 'BEARISH_RETEST') {
    score -= 20;
    earlyTrigger = snap.breakout.status;
    reasons.push(`${snap.breakout.status.replace(/_/g, ' ')} at ${roundPx(snap.breakout.level ?? price, symbol)}`);
  } else if (snap.breakout.status === 'FAILED_BULL_BREAKOUT') {
    score -= 16;
    earlyTrigger = 'FAILED_BULL_BREAKOUT';
    reasons.push(`Wick-only failed bull breakout at ${roundPx(snap.breakout.level ?? price, symbol)} — bull trap penalty applied`);
  } else if (snap.breakout.status === 'FAILED_BEAR_BREAKOUT') {
    score += 16;
    earlyTrigger = 'FAILED_BEAR_BREAKOUT';
    reasons.push(`Wick-only failed bear breakout at ${roundPx(snap.breakout.level ?? price, symbol)} — bear trap penalty applied`);
  } else if (snap.rsiDivergence === 'BULLISH' && stochK > stochD && stochK < 45) {
    score += 16;
    earlyTrigger = 'BULLISH_REVERSAL_DIV';
    reasons.push('Early bullish RSI divergence confirmed by rising Stochastic');
  } else if (snap.rsiDivergence === 'BEARISH' && stochK < stochD && stochK > 55) {
    score -= 16;
    earlyTrigger = 'BEARISH_REVERSAL_DIV';
    reasons.push('Early bearish RSI divergence confirmed by falling Stochastic');
  }

  // Momentum confirmation
  if (macdH > 0 && macdH > macdPrev && rsi > 50 && rsi < 72) {
    score += 16;
    reasons.push(`Momentum expanding bullish (RSI ${rsi}, MACD hist rising)`);
  } else if (macdH < 0 && macdH < macdPrev && rsi < 50 && rsi > 28) {
    score -= 16;
    reasons.push(`Momentum expanding bearish (RSI ${rsi}, MACD hist falling)`);
  } else if (rsi >= 75) {
    score -= 8;
    reasons.push(`Overextended RSI (${rsi}) — avoid chasing longs`);
  } else if (rsi <= 25) {
    score += 8;
    reasons.push(`Oversold RSI (${rsi}) — avoid chasing shorts`);
  }

  // Higher timeframe filter
  if (htfSnap) {
    if (htfSnap.trend.direction === 'BULLISH') score += 16;
    else if (htfSnap.trend.direction === 'BEARISH') score -= 16;
  }

  // Volatility filter
  const chopBlocked = adx < 17 && snap.breakout.status === 'NONE';
  if (snap.volatility.state === 'EXTREME') {
    score = Math.round(score * 0.7);
    reasons.push(`Extreme ATR percentile (${snap.atrPercentile}%) dampens signal conviction`);
  }

  score = Math.max(-100, Math.min(100, Math.round(score)));
  let direction: Direction = 'WAIT';
  if (!chopBlocked && score >= 38 && (!htfSnap || htfSnap.trend.direction !== 'BEARISH')) {
    direction = 'BUY';
  } else if (!chopBlocked && score <= -38 && (!htfSnap || htfSnap.trend.direction !== 'BULLISH')) {
    direction = 'SELL';
  }

  const isExtended = snap.ema['20'] ? Math.abs(price - snap.ema['20']) > atr * 1.15 : false;
  const levels = computeTradeLevels(symbol, direction, price, atr, snap, isExtended ? 'retest' : 'market');
  const prob = buildProbability(ctx.calibrationByEngine?.minute_fx);
  const mtf = buildMtfInfo(direction, ctx);

  return {
    engineId: 'minute_fx',
    engineName: 'Minute FX Engine',
    methodology: 'Early-entry momentum, EMA reclaim, breakout/reversal & MTF confirmation',
    asset: symbol,
    direction,
    signalType: levels.signalType,
    timeframe,
    timeframeLabel: TIMEFRAME_MAP[timeframe].label,
    currentMarketPrice: roundPx(price, symbol),
    entryPrice: levels.entryPrice,
    entryZone: levels.entryZone,
    stopLoss: levels.stopLoss,
    takeProfit1: levels.tp1,
    takeProfit2: levels.tp2,
    takeProfit3: levels.tp3,
    riskToReward: levels.rr,
    directionalProbability: prob.value,
    probabilityCalibration: prob.info,
    signalStrengthScore: score,
    marketStructure: `${snap.trend.direction} (${snap.trend.structureSequence}), EMA stack: ${snap.trend.emaAlignment.replace('_', ' ')}. Trigger: ${earlyTrigger}.`,
    liquidityAnalysis: `Recent sweep: ${snap.smc.recentSweep.type}. Nearest S/R zones: ${snap.supportResistance.length} clustered pivots within lookback.`,
    momentum: `RSI(14) ${rsi}, MACD hist ${macdH.toFixed(5)} (${snap.macd.crossover}), Stoch %K/%D ${stochK}/${stochD}, ADX ${adx}.`,
    multiTimeframeConfirmation: mtf,
    signalInvalidation:
      direction === 'BUY'
        ? `Candle close below ${levels.stopLoss} or EMA 9 crossing back below EMA 20 with bearish MACD shift.`
        : direction === 'SELL'
        ? `Candle close above ${levels.stopLoss} or EMA 9 crossing back above EMA 20 with bullish MACD shift.`
        : 'No active trade. Re-evaluate once ADX ≥ 17 or a confirmed 20-bar Donchian breakout closes.',
    dataSource: buildDataSource(meta),
    signalExpiration: expirationText(timeframe, now),
    reasonForSignal:
      direction === 'WAIT'
        ? `WAIT: ${chopBlocked ? `Low directional strength (ADX ${adx} < 17) with no breakout.` : `Net model score (${score}/100) below ±38 threshold or conflicted with higher timeframe.`} ${reasons.slice(0, 3).join('. ')}.`
        : `${direction} (${levels.signalType}): Model score ${score}/100. ${reasons.join('. ')}.`,
    marketRegime: snap.regime,
    keyChecklist: [
      { label: 'Early-Entry Trigger', value: earlyTrigger.replace(/_/g, ' '), status: earlyTrigger.includes('BULL') ? 'bullish' : earlyTrigger.includes('BEAR') ? 'bearish' : 'neutral' },
      { label: 'Trend Slope (30b)', value: `${snap.trend.linRegSlopePctPerBar > 0 ? '+' : ''}${snap.trend.linRegSlopePctPerBar}% / bar`, status: snap.trend.linRegSlopePctPerBar > 0.005 ? 'bullish' : snap.trend.linRegSlopePctPerBar < -0.005 ? 'bearish' : 'neutral' },
      { label: 'ADX(14) Strength', value: `${adx.toFixed(1)} (${chopBlocked ? 'Chop' : adx >= 25 ? 'Strong' : 'Developing'})`, status: chopBlocked ? 'warning' : 'neutral' },
      { label: 'ATR Volatility Rank', value: `${snap.atrPercentile ?? 50}% (${snap.volatility.state})`, status: snap.volatility.state === 'EXTREME' ? 'warning' : 'neutral' },
      { label: 'HTF Alignment', value: mtf.htfTrend, status: mtf.aligned ? (direction === 'BUY' ? 'bullish' : direction === 'SELL' ? 'bearish' : 'neutral') : 'warning' },
    ],
  };
}

// ENGINE 2: SIGNALSTRADING-STYLE 12-FACTOR ENGINE
export function runSignalsTradingEngine(ctx: EngineContext): StructuredSignal {
  const { symbol, timeframe, snap, htfSnap, meta } = ctx;
  const now = ctx.now ?? new Date();
  const price = snap.lastClose;
  const atr = snap.atr14 ?? price * 0.002;
  const rsi = snap.rsi14 ?? 50;
  const macdH = snap.macd.histogram ?? 0;
  const macdL = snap.macd.line ?? 0;
  const macdS = snap.macd.signal ?? 0;
  const adx = snap.adx14.adx ?? 0;

  const mkFactor = (
    index: number,
    name: string,
    rawValue: string,
    thresholdRule: string,
    score: number,
    weight: number,
    evidence: string
  ): TwelveFactorItem => ({
    index,
    name,
    rawValue,
    thresholdRule,
    vote: score > 0.15 ? 'BULLISH' : score < -0.15 ? 'BEARISH' : 'NEUTRAL',
    score: Number(score.toFixed(2)),
    weight,
    weightedContribution: Number((score * weight).toFixed(3)),
    evidence,
  });

  // 1. Trend direction
  const f1Score = snap.trend.direction === 'BULLISH' ? 1 : snap.trend.direction === 'BEARISH' ? -1 : 0;
  // 2. EMA alignment
  const f2Score =
    snap.trend.emaAlignment === 'BULLISH_STACK'
      ? 1
      : snap.trend.emaAlignment === 'BEARISH_STACK'
      ? -1
      : snap.ema['20'] && snap.ema['50']
      ? snap.ema['20'] > snap.ema['50']
        ? 0.4
        : -0.4
      : 0;
  // 3. RSI momentum
  const f3Score =
    rsi >= 55 && rsi <= 70 ? 0.9 : rsi > 70 ? -0.35 : rsi <= 45 && rsi >= 30 ? -0.9 : rsi < 30 ? 0.35 : (rsi - 50) / 15;
  // 4. MACD confirmation
  const f4Score =
    snap.macd.crossover === 'BULLISH_CROSS'
      ? 1
      : snap.macd.crossover === 'BEARISH_CROSS'
      ? -1
      : macdL > macdS && macdH > 0
      ? 0.75
      : macdL < macdS && macdH < 0
      ? -0.75
      : 0;
  // 5. Support and resistance proximity
  const nearestSup = snap.supportResistance.filter((z) => z.level <= price).sort((a, b) => b.level - a.level)[0];
  const nearestRes = snap.supportResistance.filter((z) => z.level >= price).sort((a, b) => a.level - b.level)[0];
  const dSup = nearestSup ? (price - nearestSup.level) / atr : 99;
  const dRes = nearestRes ? (nearestRes.level - price) / atr : 99;
  const f5Score = dSup <= 1.0 && dRes > 1.8 ? 0.85 : dRes <= 1.0 && dSup > 1.8 ? -0.85 : dSup < dRes * 0.6 ? 0.35 : dRes < dSup * 0.6 ? -0.35 : 0;
  // 6. Candlestick patterns
  const cBull = snap.candlesticks.detected.filter((c) => c.bias === 'BULLISH').reduce((a, b) => a + b.strength, 0);
  const cBear = snap.candlesticks.detected.filter((c) => c.bias === 'BEARISH').reduce((a, b) => a + b.strength, 0);
  const f6Score = Math.max(-1, Math.min(1, cBull - cBear));
  // 7. Volatility health (directional sign follows trend when volatility is healthy)
  const volBias = f1Score !== 0 ? f1Score : 0;
  const f7Score = snap.volatility.state === 'NORMAL' ? volBias * 0.6 : snap.volatility.state === 'HIGH' ? volBias * 0.3 : 0;
  // 8. Market structure
  const f8Score =
    snap.smc.lastEvent === 'BULLISH_BOS' || snap.smc.lastEvent === 'BULLISH_CHOCH'
      ? 0.9
      : snap.smc.lastEvent === 'BEARISH_BOS' || snap.smc.lastEvent === 'BEARISH_CHOCH'
      ? -0.9
      : snap.trend.structureSequence === 'HH/HL'
      ? 0.7
      : snap.trend.structureSequence === 'LH/LL'
      ? -0.7
      : 0;
  // 9. Breakout confirmation
  const f9Score =
    snap.breakout.status === 'BULLISH_BREAKOUT'
      ? 1
      : snap.breakout.status === 'BULLISH_RETEST'
      ? 0.85
      : snap.breakout.status === 'BEARISH_BREAKOUT'
      ? -1
      : snap.breakout.status === 'BEARISH_RETEST'
      ? -0.85
      : 0;
  // 10. Liquidity analysis
  const f10Score =
    snap.smc.recentSweep.type === 'SSL_SWEEP_BULLISH'
      ? 0.95
      : snap.smc.recentSweep.type === 'BSL_SWEEP_BEARISH'
      ? -0.95
      : snap.smc.premiumDiscount?.zone === 'DISCOUNT'
      ? 0.4
      : snap.smc.premiumDiscount?.zone === 'PREMIUM'
      ? -0.4
      : 0;
  // 11. Higher-timeframe confirmation
  const f11Score = !htfSnap ? 0 : htfSnap.trend.direction === 'BULLISH' ? 1 : htfSnap.trend.direction === 'BEARISH' ? -1 : 0;

  // Provisional direction to evaluate factor 12 (R:R clearance to opposing S/R)
  const prelimSum = f1Score + f2Score + f3Score + f4Score + f5Score + f6Score + f8Score + f9Score + f10Score + f11Score;
  const provDir: Direction = prelimSum > 0.5 ? 'BUY' : prelimSum < -0.5 ? 'SELL' : 'WAIT';
  const estSlDist = atr * 1.45;
  const clearanceToOpp =
    provDir === 'BUY'
      ? nearestRes
        ? nearestRes.level - price
        : estSlDist * 2.5
      : provDir === 'SELL'
      ? nearestSup
        ? price - nearestSup.level
        : estSlDist * 2.5
      : 0;
  const estClearanceRr = estSlDist > 0 ? clearanceToOpp / estSlDist : 0;
  const f12Score =
    provDir === 'WAIT'
      ? 0
      : estClearanceRr >= 1.8
      ? provDir === 'BUY'
        ? 0.9
        : -0.9
      : estClearanceRr >= 1.2
      ? provDir === 'BUY'
        ? 0.35
        : -0.35
      : provDir === 'BUY'
      ? -0.4
      : 0.4;

  const factors: TwelveFactorItem[] = [
    mkFactor(1, 'Trend Direction', `${snap.trend.direction} (slope ${snap.trend.linRegSlopePctPerBar}%)`, 'Slope > ±0.005%/bar + swing alignment', f1Score, 1.2, `30-bar regression R²=${snap.trend.linRegR2}`),
    mkFactor(2, 'EMA Alignment', snap.trend.emaAlignment.replace('_', ' '), 'Price vs EMA 20 / 50 / 200 stack', f2Score, 1.1, `EMA20 ${snap.ema['20'] ? roundPx(snap.ema['20'], symbol) : 'N/A'} · EMA50 ${snap.ema['50'] ? roundPx(snap.ema['50'], symbol) : 'N/A'}`),
    mkFactor(3, 'RSI Momentum', `RSI(14) = ${rsi.toFixed(1)}`, '55–70 Bull · 30–45 Bear · >70/<30 Stretched', f3Score, 0.9, `Prev RSI ${snap.rsiPrev ?? 'N/A'} · Div: ${snap.rsiDivergence}`),
    mkFactor(4, 'MACD Confirmation', `Hist ${macdH.toFixed(5)}`, 'Line vs Signal & Histogram sign/cross', f4Score, 0.9, `Cross state: ${snap.macd.crossover.replace('_', ' ')}`),
    mkFactor(5, 'Support & Resistance', `Sup ${dSup < 50 ? dSup.toFixed(1) + ' ATR' : 'Far'} / Res ${dRes < 50 ? dRes.toFixed(1) + ' ATR' : 'Far'}`, 'Proximity ≤ 1.0 ATR with opposing room', f5Score, 0.9, `${snap.supportResistance.length} clustered swing zones`),
    mkFactor(6, 'Candlestick Patterns', snap.candlesticks.detected.map((c) => c.name).join(', ') || 'None', 'Engulfing, Pin, Star, Marubozu net strength', f6Score, 0.7, `Body ${(snap.candlesticks.bodyRatio * 100).toFixed(0)}% · Wicks U${(snap.candlesticks.upperWickRatio * 100).toFixed(0)}%/L${(snap.candlesticks.lowerWickRatio * 100).toFixed(0)}%`),
    mkFactor(7, 'Volatility', `${snap.volatility.state} (P${snap.atrPercentile ?? 50})`, 'ATR(14) rank 25–72% optimal', f7Score, 0.7, `ATR ${roundPx(atr, symbol)} (${snap.atrPct}%) · BB Squeeze: ${snap.bollinger.squeeze ? 'Yes' : 'No'}`),
    mkFactor(8, 'Market Structure', `${snap.smc.lastEvent} / ${snap.trend.structureSequence}`, 'Confirmed BOS/CHoCH & HH/HL vs LH/LL', f8Score, 1.1, snap.smc.lastEventLevel ? `Structural level ${roundPx(snap.smc.lastEventLevel, symbol)}` : 'Awaiting clean swing break'),
    mkFactor(9, 'Breakout Confirmation', snap.breakout.status.replace(/_/g, ' '), 'Close beyond 20-bar Donchian channel', f9Score, 0.8, `Range/ATR expansion ${snap.breakout.expansionRatio}x`),
    mkFactor(10, 'Liquidity Analysis', snap.smc.recentSweep.type.replace(/_/g, ' '), 'Recent BSL/SSL sweep or Premium/Discount', f10Score, 0.8, snap.smc.premiumDiscount ? `${snap.smc.premiumDiscount.zone} (${snap.smc.premiumDiscount.pctInRange}% of 50b range)` : 'Range unavailable'),
    mkFactor(11, 'Higher-Timeframe Confirmation', htfSnap ? `${ctx.htfTimeframe?.toUpperCase()} ${htfSnap.trend.direction}` : 'N/A', 'HTF trend direction alignment', f11Score, 1.1, htfSnap ? `HTF ADX ${htfSnap.adx14.adx ?? 'N/A'}, RSI ${htfSnap.rsi14 ?? 'N/A'}` : 'Top timeframe or feed unavailable'),
    mkFactor(12, 'Risk-to-Reward Evaluation', provDir === 'WAIT' ? 'N/A' : `${estClearanceRr.toFixed(2)}R to opp. zone`, 'Clearance ≥ 1.8R favorable, < 1.2R penalized', f12Score, 0.8, `Estimated stop buffer ${roundPx(estSlDist, symbol)} (1.45 ATR)`),
  ];

  const totalWeight = factors.reduce((a, f) => a + f.weight, 0);
  const weightedSum = factors.reduce((a, f) => a + f.weightedContribution, 0);
  const normalizedScore = Math.max(-100, Math.min(100, Math.round((weightedSum / totalWeight) * 100)));

  const bullCount = factors.filter((f) => f.vote === 'BULLISH').length;
  const bearCount = factors.filter((f) => f.vote === 'BEARISH').length;

  let direction: Direction = 'WAIT';
  if (normalizedScore >= 32 && bullCount >= 6 && adx >= 16) direction = 'BUY';
  else if (normalizedScore <= -32 && bearCount >= 6 && adx >= 16) direction = 'SELL';

  const levels = computeTradeLevels(symbol, direction, price, atr, snap, 'market');
  const prob = buildProbability(ctx.calibrationByEngine?.signals_trading);
  const mtf = buildMtfInfo(direction, ctx);

  return {
    engineId: 'signals_trading',
    engineName: 'SignalsTrading 12-Factor Engine',
    methodology: 'Weighted 12-factor quantitative scorecard with strict consensus gating',
    asset: symbol,
    direction,
    signalType: levels.signalType,
    timeframe,
    timeframeLabel: TIMEFRAME_MAP[timeframe].label,
    currentMarketPrice: roundPx(price, symbol),
    entryPrice: levels.entryPrice,
    entryZone: levels.entryZone,
    stopLoss: levels.stopLoss,
    takeProfit1: levels.tp1,
    takeProfit2: levels.tp2,
    takeProfit3: levels.tp3,
    riskToReward: levels.rr,
    directionalProbability: prob.value,
    probabilityCalibration: prob.info,
    signalStrengthScore: normalizedScore,
    marketStructure: `${bullCount} Bullish / ${bearCount} Bearish / ${12 - bullCount - bearCount} Neutral factors. Structure: ${snap.trend.structureSequence} (${snap.smc.lastEvent}).`,
    liquidityAnalysis: `Sweep: ${snap.smc.recentSweep.type}. Zone: ${snap.smc.premiumDiscount?.zone ?? 'N/A'}.`,
    momentum: `RSI ${rsi.toFixed(1)}, MACD hist ${macdH.toFixed(5)}, ADX ${adx.toFixed(1)}.`,
    multiTimeframeConfirmation: mtf,
    signalInvalidation:
      direction === 'BUY'
        ? `Invalidated below ${levels.stopLoss} or if bullish factor count drops below 5/12.`
        : direction === 'SELL'
        ? `Invalidated above ${levels.stopLoss} or if bearish factor count drops below 5/12.`
        : 'Requires ≥ 6 aligned factors, weighted score ≥ ±32, and ADX ≥ 16.',
    dataSource: buildDataSource(meta),
    signalExpiration: expirationText(timeframe, now),
    reasonForSignal:
      direction === 'WAIT'
        ? `WAIT: Weighted 12-factor score is ${normalizedScore}/100 (${bullCount}B / ${bearCount}S / ${12 - bullCount - bearCount}N). Threshold is ±32 with ≥ 6 aligned factors and ADX ≥ 16.`
        : `${direction}: Weighted 12-factor score ${normalizedScore}/100 with ${direction === 'BUY' ? bullCount : bearCount}/12 factors aligned and estimated ${estClearanceRr.toFixed(2)}R clearance to opposing S/R.`,
    marketRegime: snap.regime,
    twelveFactors: factors,
  };
}

// ENGINE 3: GOLDHUNTERZ-STYLE SPECIALIZED GOLD & METALS SMC ENGINE
export function runGoldHunterZEngine(ctx: EngineContext): StructuredSignal {
  const { symbol, timeframe, snap, htfSnap, meta } = ctx;
  const now = ctx.now ?? new Date();
  const price = snap.lastClose;
  const atr = snap.atr14 ?? price * 0.0025;
  const isMetal = symbol === 'XAUUSD' || symbol === 'XAGUSD';
  const session = getSessionInfo(now, symbol);

  let score = 0;
  const notes: string[] = [];

  // Liquidity sweeps carry highest institutional gold weight
  if (snap.smc.recentSweep.type === 'SSL_SWEEP_BULLISH') {
    score += 28;
    notes.push(`Sell-side liquidity sweep at ${roundPx(snap.smc.recentSweep.level ?? price, symbol)} (${snap.smc.recentSweep.barsAgo}b ago)`);
  } else if (snap.smc.recentSweep.type === 'BSL_SWEEP_BEARISH') {
    score -= 28;
    notes.push(`Buy-side liquidity sweep at ${roundPx(snap.smc.recentSweep.level ?? price, symbol)} (${snap.smc.recentSweep.barsAgo}b ago)`);
  }

  // BOS / CHoCH
  if (snap.smc.lastEvent === 'BULLISH_CHOCH') {
    score += 24;
    notes.push(`Bullish CHoCH confirmed above ${roundPx(snap.smc.lastEventLevel ?? price, symbol)}`);
  } else if (snap.smc.lastEvent === 'BULLISH_BOS') {
    score += 20;
    notes.push(`Bullish BOS confirmed above ${roundPx(snap.smc.lastEventLevel ?? price, symbol)}`);
  } else if (snap.smc.lastEvent === 'BEARISH_CHOCH') {
    score -= 24;
    notes.push(`Bearish CHoCH confirmed below ${roundPx(snap.smc.lastEventLevel ?? price, symbol)}`);
  } else if (snap.smc.lastEvent === 'BEARISH_BOS') {
    score -= 20;
    notes.push(`Bearish BOS confirmed below ${roundPx(snap.smc.lastEventLevel ?? price, symbol)}`);
  }

  // Unmitigated Order Blocks & FVGs nearby
  const nearBullOb = snap.smc.orderBlocks.filter((o) => o.type === 'BULLISH' && price >= o.zoneLow && price - o.zoneHigh <= atr * 1.8);
  const nearBearOb = snap.smc.orderBlocks.filter((o) => o.type === 'BEARISH' && price <= o.zoneHigh && o.zoneLow - price <= atr * 1.8);
  const nearBullFvg = snap.smc.fairValueGaps.filter((f) => f.type === 'BULLISH' && price >= f.gapLow && price - f.gapHigh <= atr * 1.6);
  const nearBearFvg = snap.smc.fairValueGaps.filter((f) => f.type === 'BEARISH' && price <= f.gapHigh && f.gapLow - price <= atr * 1.6);

  if (nearBullOb.length) {
    score += 14;
    notes.push(`${nearBullOb.length} unmitigated bullish demand/OB zone below price`);
  }
  if (nearBearOb.length) {
    score -= 14;
    notes.push(`${nearBearOb.length} unmitigated bearish supply/OB zone above price`);
  }
  if (nearBullFvg.length) {
    score += 10;
    notes.push(`${nearBullFvg.length} bullish FVG magnet/retest zone nearby`);
  }
  if (nearBearFvg.length) {
    score -= 10;
    notes.push(`${nearBearFvg.length} bearish FVG supply imbalance nearby`);
  }

  // Inverse FVGs, Breaker/Mitigation Blocks, Displacement & Inducement (23-SMC expansion)
  const bullIfvg = (snap.smc.inverseFairValueGaps ?? []).filter((f) => f.type === 'BULLISH').length;
  const bearIfvg = (snap.smc.inverseFairValueGaps ?? []).filter((f) => f.type === 'BEARISH').length;
  const bullBreaker = (snap.smc.breakerBlocks ?? []).filter((b) => b.type === 'BULLISH').length;
  const bearBreaker = (snap.smc.breakerBlocks ?? []).filter((b) => b.type === 'BEARISH').length;
  if (bullIfvg > bearIfvg) {
    score += 6;
    notes.push(`${bullIfvg} bullish Inverse FVG support flip(s)`);
  } else if (bearIfvg > bullIfvg) {
    score -= 6;
    notes.push(`${bearIfvg} bearish Inverse FVG resistance flip(s)`);
  }
  if (bullBreaker > bearBreaker) score += 5;
  else if (bearBreaker > bullBreaker) score -= 5;
  if (snap.smc.displacement?.detected) {
    if (snap.smc.displacement.direction === 'BULLISH') {
      score += 7;
      notes.push(`Bullish displacement impulse (${snap.smc.displacement.bodyAtr}× ATR)`);
    } else if (snap.smc.displacement.direction === 'BEARISH') {
      score -= 7;
      notes.push(`Bearish displacement impulse (${snap.smc.displacement.bodyAtr}× ATR)`);
    }
  }
  if (snap.smc.inducement?.swept) {
    if (snap.smc.inducement.type === 'BULLISH_IDM') score += 5;
    else if (snap.smc.inducement.type === 'BEARISH_IDM') score -= 5;
  }

  // Rejection candle confirmation
  if (snap.candlesticks.lowerWickRatio >= 0.45 && snap.candlesticks.upperWickRatio <= 0.25) {
    score += 12;
    notes.push(`Lower rejection wick (${Math.round(snap.candlesticks.lowerWickRatio * 100)}% of bar range)`);
  } else if (snap.candlesticks.upperWickRatio >= 0.45 && snap.candlesticks.lowerWickRatio <= 0.25) {
    score -= 12;
    notes.push(`Upper rejection wick (${Math.round(snap.candlesticks.upperWickRatio * 100)}% of bar range)`);
  }

  // Premium / discount discipline
  if (snap.smc.premiumDiscount?.zone === 'DISCOUNT') score += 9;
  else if (snap.smc.premiumDiscount?.zone === 'PREMIUM') score -= 9;

  // HTF confluence
  if (htfSnap) {
    if (htfSnap.trend.direction === 'BULLISH') score += 14;
    else if (htfSnap.trend.direction === 'BEARISH') score -= 14;
  }

  // Gold session liquidity throttle (avoid chasing low-liquidity off-hours stop runs)
  if (isMetal && session.liquidityExpectation === 'LOW') {
    score = Math.round(score * 0.72);
    notes.push(`Low-liquidity metals window (${session.activeSession})`);
  }

  score = Math.max(-100, Math.min(100, Math.round(score)));
  let direction: Direction = 'WAIT';
  if (score >= 34) direction = 'BUY';
  else if (score <= -34) direction = 'SELL';

  const levels = computeTradeLevels(symbol, direction, price, atr, snap, 'smc');
  const prob = buildProbability(ctx.calibrationByEngine?.gold_hunterz);
  const mtf = buildMtfInfo(direction, ctx);

  const bslPools = snap.smc.liquidityPools.filter((p) => p.type === 'BSL' && !p.swept);
  const sslPools = snap.smc.liquidityPools.filter((p) => p.type === 'SSL' && !p.swept);

  return {
    engineId: 'gold_hunterz',
    engineName: 'GoldHunterZ Engine',
    methodology: isMetal
      ? 'Specialized Precious-Metals SMC (liquidity sweeps, OB, FVG, London/NY sessions)'
      : 'Multi-asset SMC adaptation (calibrated primarily for XAUUSD liquidity dynamics)',
    asset: symbol,
    direction,
    signalType: levels.signalType,
    timeframe,
    timeframeLabel: TIMEFRAME_MAP[timeframe].label,
    currentMarketPrice: roundPx(price, symbol),
    entryPrice: levels.entryPrice,
    entryZone: levels.entryZone,
    stopLoss: levels.stopLoss,
    takeProfit1: levels.tp1,
    takeProfit2: levels.tp2,
    takeProfit3: levels.tp3,
    riskToReward: levels.rr,
    directionalProbability: prob.value,
    probabilityCalibration: prob.info,
    signalStrengthScore: score,
    marketStructure: `Event: ${snap.smc.lastEvent.replace(/_/g, ' ')}${snap.smc.lastEventLevel ? ` @ ${roundPx(snap.smc.lastEventLevel, symbol)}` : ''}. Sequence: ${snap.trend.structureSequence}.`,
    liquidityAnalysis: `Resting pools: ${bslPools.length} BSL above / ${sslPools.length} SSL below. Sweep: ${snap.smc.recentSweep.type.replace(/_/g, ' ')}. Range zone: ${snap.smc.premiumDiscount ? `${snap.smc.premiumDiscount.zone} (${snap.smc.premiumDiscount.pctInRange}%)` : 'N/A'}.`,
    momentum: `Gold ATR(14): ${roundPx(atr, symbol)} (${snap.atrPct}% · P${snap.atrPercentile ?? 50}). Lower/Upper wick rejection: ${Math.round(snap.candlesticks.lowerWickRatio * 100)}% / ${Math.round(snap.candlesticks.upperWickRatio * 100)}%.`,
    multiTimeframeConfirmation: mtf,
    signalInvalidation:
      direction === 'BUY'
        ? `Full candle close below demand/OB stop at ${levels.stopLoss} or bearish CHoCH.`
        : direction === 'SELL'
        ? `Full candle close above supply/OB stop at ${levels.stopLoss} or bullish CHoCH.`
        : 'Wait for clean liquidity sweep + displacement BOS/CHoCH into an unmitigated OB/FVG.',
    dataSource: buildDataSource(meta),
    signalExpiration: expirationText(timeframe, now),
    reasonForSignal:
      direction === 'WAIT'
        ? `WAIT: Institutional SMC score (${score}/100) lacks sufficient sweep + structure confluence (threshold ±34). ${notes.slice(0, 3).join('. ')}.`
        : `${direction} (${levels.signalType}): SMC score ${score}/100. ${notes.join('. ')}.`,
    marketRegime: snap.regime,
    sessionContext: session,
    smcDetails: {
      lastEvent: snap.smc.lastEvent,
      lastEventLevel: snap.smc.lastEventLevel ? roundPx(snap.smc.lastEventLevel, symbol) : null,
      activeOrderBlocks: snap.smc.orderBlocks.length,
      unmitigatedFvgs: snap.smc.fairValueGaps.length,
      inverseFvgs: snap.smc.inverseFairValueGaps?.length ?? 0,
      breakerBlocks: snap.smc.breakerBlocks?.length ?? 0,
      mitigationBlocks: snap.smc.mitigationBlocks?.length ?? 0,
      recentSweep: snap.smc.recentSweep.type,
      premiumDiscount: snap.smc.premiumDiscount
        ? `${snap.smc.premiumDiscount.zone} (${snap.smc.premiumDiscount.pctInRange}%)`
        : 'N/A',
      inducement: snap.smc.inducement ? `${snap.smc.inducement.type}${snap.smc.inducement.swept ? ' (swept)' : ''}` : 'NONE',
      displacement: snap.smc.displacement?.detected
        ? `${snap.smc.displacement.direction} (${snap.smc.displacement.bodyAtr}× ATR)`
        : 'NONE',
    },
  };
}

// ENGINE 4: CHARTVIEWS-STYLE 8-MODULE ENGINE (Live OHLC mode; screenshot mode adds Gemini Vision)
export function runChartViewsEngine(ctx: EngineContext): StructuredSignal {
  const { symbol, timeframe, snap, htfSnap, meta } = ctx;
  const now = ctx.now ?? new Date();
  const price = snap.lastClose;
  const atr = snap.atr14 ?? price * 0.002;
  const pctB = snap.bollinger.percentB ?? 0.5;

  // Module 1: Price action
  const paBias =
    snap.candlesticks.detected.some((c) => c.bias === 'BULLISH')
      ? 'BULLISH'
      : snap.candlesticks.detected.some((c) => c.bias === 'BEARISH')
      ? 'BEARISH'
      : snap.trend.linRegSlopePctPerBar > 0.01
      ? 'BULLISH'
      : snap.trend.linRegSlopePctPerBar < -0.01
      ? 'BEARISH'
      : 'NEUTRAL';

  // Module 2: Market structure
  const msBias =
    snap.trend.direction === 'BULLISH' || snap.smc.lastEvent.startsWith('BULLISH')
      ? 'BULLISH'
      : snap.trend.direction === 'BEARISH' || snap.smc.lastEvent.startsWith('BEARISH')
      ? 'BEARISH'
      : 'NEUTRAL';

  // Module 3: Fibonacci retracement & extension
  let fibBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let fibMetrics = 'Swing range unavailable';
  if (snap.fibonacci) {
    const f = snap.fibonacci;
    const r382 = f.retracements['0.382'];
    const r618 = f.retracements['0.618'];
    const inGolden = price >= Math.min(r382, r618) && price <= Math.max(r382, r618);
    if (f.direction === 'UPSWING' && inGolden) fibBias = 'BULLISH';
    else if (f.direction === 'DOWNSWING' && inGolden) fibBias = 'BEARISH';
    else if (f.direction === 'UPSWING' && price > f.retracements['0.236']) fibBias = 'BULLISH';
    else if (f.direction === 'DOWNSWING' && price < f.retracements['0.236']) fibBias = 'BEARISH';
    fibMetrics = `${f.direction} · 0.382=${roundPx(r382, symbol)} · 0.5=${roundPx(f.retracements['0.5'], symbol)} · 0.618=${roundPx(r618, symbol)} · Ext 1.618=${roundPx(f.extensions['1.618'], symbol)}`;
  }

  // Module 4: Bollinger Bands
  const bbBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    pctB >= 0.62 && pctB <= 0.96 ? 'BULLISH' : pctB <= 0.38 && pctB >= 0.04 ? 'BEARISH' : 'NEUTRAL';

  // Module 5: Liquidity zones
  const liqBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    snap.smc.recentSweep.type === 'SSL_SWEEP_BULLISH'
      ? 'BULLISH'
      : snap.smc.recentSweep.type === 'BSL_SWEEP_BEARISH'
      ? 'BEARISH'
      : snap.smc.premiumDiscount?.zone === 'DISCOUNT'
      ? 'BULLISH'
      : snap.smc.premiumDiscount?.zone === 'PREMIUM'
      ? 'BEARISH'
      : 'NEUTRAL';

  // Module 6: Fundamental & macro context (honest disclosure — no live news wire fabricated!)
  const spec = resolveInstrumentSpec(symbol);
  const macroContext =
    spec?.assetClass === 'metals'
      ? 'Metals sensitive to US real yields (TIPS), DXY, central-bank reserves & CPI/FOMC releases. External macro wire not attached — verify calendar manually.'
      : spec?.assetClass === 'forex'
      ? 'Driven by rate-differential expectations, central-bank guidance & inflation surprises. Verify scheduled releases manually.'
      : spec?.assetClass === 'crypto'
      ? '24/7 liquidity driven by ETF flows, USD liquidity, funding rates & macro risk appetite.'
      : 'Driven by earnings expectations, Treasury yields, and macro growth/inflation releases.';

  const votes = [paBias, msBias, fibBias, bbBias, liqBias];
  const bullVotes = votes.filter((v) => v === 'BULLISH').length;
  const bearVotes = votes.filter((v) => v === 'BEARISH').length;
  const htfBoost = htfSnap?.trend.direction === 'BULLISH' ? 1 : htfSnap?.trend.direction === 'BEARISH' ? -1 : 0;
  const score = Math.max(-100, Math.min(100, Math.round(((bullVotes - bearVotes) * 18) + htfBoost * 15)));

  let direction: Direction = 'WAIT';
  if (score >= 35 && bullVotes >= 3) direction = 'BUY';
  else if (score <= -35 && bearVotes >= 3) direction = 'SELL';

  const levels = computeTradeLevels(symbol, direction, price, atr, snap, snap.bollinger.squeeze ? 'retest' : 'market');
  const prob = buildProbability(ctx.calibrationByEngine?.chart_views);
  const mtf = buildMtfInfo(direction, ctx);

  const modules: ChartViewModuleItem[] = [
    {
      index: 1,
      name: 'Price Action',
      bias: paBias,
      summary: snap.candlesticks.detected.length
        ? `Detected: ${snap.candlesticks.detected.map((d) => d.name).join(', ')}.`
        : 'No extreme reversal candle pattern on latest bar; evaluating directional slope.',
      metrics: `Body ${(snap.candlesticks.bodyRatio * 100).toFixed(0)}% · Upper wick ${(snap.candlesticks.upperWickRatio * 100).toFixed(0)}% · Lower wick ${(snap.candlesticks.lowerWickRatio * 100).toFixed(0)}%`,
    },
    {
      index: 2,
      name: 'Market Structure',
      bias: msBias,
      summary: `Swing sequence is ${snap.trend.structureSequence} with latest SMC event ${snap.smc.lastEvent.replace(/_/g, ' ')}.`,
      metrics: `Trend: ${snap.trend.direction} · ADX(14): ${snap.adx14.adx ?? 'N/A'}`,
    },
    {
      index: 3,
      name: 'Fibonacci Retracement & Extension',
      bias: fibBias,
      summary: snap.fibonacci
        ? `Anchored to 60-bar ${snap.fibonacci.direction.toLowerCase()} (${roundPx(snap.fibonacci.swingLow, symbol)} – ${roundPx(snap.fibonacci.swingHigh, symbol)}).`
        : 'Insufficient range for Fibonacci projection.',
      metrics: fibMetrics,
    },
    {
      index: 4,
      name: 'Bollinger Bands (20, 2σ)',
      bias: bbBias,
      summary: snap.bollinger.squeeze
        ? 'Volatility squeeze active (bandwidth in bottom 20% of 60 bars) — prepare for expansion.'
        : `Price positioned at %B = ${(pctB * 100).toFixed(1)}% within the envelope.`,
      metrics: `Upper ${snap.bollinger.upper ? roundPx(snap.bollinger.upper, symbol) : 'N/A'} · Mid ${snap.bollinger.middle ? roundPx(snap.bollinger.middle, symbol) : 'N/A'} · Lower ${snap.bollinger.lower ? roundPx(snap.bollinger.lower, symbol) : 'N/A'} · BW ${snap.bollinger.bandwidthPct ?? 'N/A'}%`,
    },
    {
      index: 5,
      name: 'Liquidity Zones',
      bias: liqBias,
      summary: `${snap.smc.liquidityPools.length} resting BSL/SSL pools and ${snap.supportResistance.length} clustered S/R levels identified.`,
      metrics: `Sweep: ${snap.smc.recentSweep.type.replace(/_/g, ' ')} · ${snap.smc.premiumDiscount ? `${snap.smc.premiumDiscount.zone} (${snap.smc.premiumDiscount.pctInRange}%)` : 'N/A'}`,
    },
    {
      index: 6,
      name: 'Fundamental & Macro Context',
      bias: 'NEUTRAL',
      summary: macroContext,
      metrics: `Asset class: ${spec?.assetClass.toUpperCase() ?? 'UNKNOWN'} · Neutral weight (no fabricated news sentiment)`,
    },
    {
      index: 7,
      name: 'Directional Bias',
      bias: direction === 'BUY' ? 'BULLISH' : direction === 'SELL' ? 'BEARISH' : 'NEUTRAL',
      summary: `${bullVotes} bullish vs ${bearVotes} bearish technical modules (${htfSnap ? `HTF ${htfSnap.trend.direction}` : 'no HTF'}).`,
      metrics: `Composite score: ${score}/100 · Bias: ${direction}`,
    },
    {
      index: 8,
      name: 'Trading Plan & Invalidation',
      bias: direction === 'BUY' ? 'BULLISH' : direction === 'SELL' ? 'BEARISH' : 'NEUTRAL',
      summary:
        direction === 'WAIT'
          ? 'No actionable edge across the 8 modules. Stand aside until ≥ 3 modules align with HTF.'
          : `${levels.signalType} near ${levels.entryPrice}, SL ${levels.stopLoss}, targets ${levels.tp1} / ${levels.tp2} / ${levels.tp3}.`,
      metrics: direction === 'WAIT' ? 'Status: WAIT' : `R:R to TP2: ${levels.rr}:1`,
    },
  ];

  return {
    engineId: 'chart_views',
    engineName: 'ChartViews 8-Module Engine',
    methodology: '8-module technical & macro synthesis (Price Action, Fib, BB, Liquidity)',
    asset: symbol,
    direction,
    signalType: levels.signalType,
    timeframe,
    timeframeLabel: TIMEFRAME_MAP[timeframe].label,
    currentMarketPrice: roundPx(price, symbol),
    entryPrice: levels.entryPrice,
    entryZone: levels.entryZone,
    stopLoss: levels.stopLoss,
    takeProfit1: levels.tp1,
    takeProfit2: levels.tp2,
    takeProfit3: levels.tp3,
    riskToReward: levels.rr,
    directionalProbability: prob.value,
    probabilityCalibration: prob.info,
    signalStrengthScore: score,
    marketStructure: `${snap.trend.direction} (${snap.trend.structureSequence}), Fib ${snap.fibonacci?.direction ?? 'N/A'}.`,
    liquidityAnalysis: `${snap.smc.liquidityPools.length} BSL/SSL pools mapped; sweep ${snap.smc.recentSweep.type.replace(/_/g, ' ')}.`,
    momentum: `Bollinger %B ${(pctB * 100).toFixed(1)}% (BW ${snap.bollinger.bandwidthPct ?? 'N/A'}%), Squeeze: ${snap.bollinger.squeeze ? 'Active' : 'Off'}.`,
    multiTimeframeConfirmation: mtf,
    signalInvalidation:
      direction === 'WAIT'
        ? 'No active trade. Upload a chart screenshot in Chart Vision for multimodal verification or await module alignment.'
        : `Invalidated on close beyond ${levels.stopLoss} or reversal through Bollinger middle band (${snap.bollinger.middle ? roundPx(snap.bollinger.middle, symbol) : 'N/A'}).`,
    dataSource: buildDataSource(meta),
    signalExpiration: expirationText(timeframe, now),
    reasonForSignal:
      direction === 'WAIT'
        ? `WAIT: Only ${bullVotes} bullish vs ${bearVotes} bearish visual/structural modules aligned (score ${score}/100, need ±35).`
        : `${direction}: ${direction === 'BUY' ? bullVotes : bearVotes}/5 directional modules aligned (score ${score}/100) with Fibonacci and Bollinger confluence.`,
    marketRegime: snap.regime,
    chartViewModules: modules,
  };
}

// ENGINE 5: TRENALY-STYLE PATTERN RECOGNITION & REGIME ENGINE
export function runTrenalyEngine(ctx: EngineContext): StructuredSignal {
  const { symbol, timeframe, snap, htfSnap, meta } = ctx;
  const now = ctx.now ?? new Date();
  const price = snap.lastClose;
  const atr = snap.atr14 ?? price * 0.002;
  const rsi = snap.rsi14 ?? 50;
  const adx = snap.adx14.adx ?? 0;

  let score = 0;
  // Market regime core weight
  if (snap.regime === 'TRENDING_BULL') score += 32;
  else if (snap.regime === 'TRENDING_BEAR') score -= 32;

  // Chart pattern recognition
  for (const pat of snap.chartPatterns) {
    if (pat.bias === 'BULLISH') score += 14;
    else if (pat.bias === 'BEARISH') score -= 14;
  }

  // Candlestick patterns
  for (const cp of snap.candlesticks.detected) {
    if (cp.bias === 'BULLISH') score += Math.round(cp.strength * 14);
    else if (cp.bias === 'BEARISH') score -= Math.round(cp.strength * 14);
  }

  // Linear regression R^2 trend persistence
  if (snap.trend.linRegR2 >= 0.45) {
    score += snap.trend.linRegSlopePctPerBar > 0 ? 15 : -15;
  }

  // Momentum & divergence
  if (snap.rsiDivergence === 'BULLISH') score += 12;
  else if (snap.rsiDivergence === 'BEARISH') score -= 12;
  if (rsi > 54 && (snap.macd.histogram ?? 0) > 0) score += 10;
  else if (rsi < 46 && (snap.macd.histogram ?? 0) < 0) score -= 10;

  if (htfSnap?.trend.direction === 'BULLISH') score += 10;
  else if (htfSnap?.trend.direction === 'BEARISH') score -= 10;

  score = Math.max(-100, Math.min(100, Math.round(score)));

  const marketClass: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' =
    score >= 25 && adx >= 18 ? 'BULLISH' : score <= -25 && adx >= 18 ? 'BEARISH' : 'SIDEWAYS';

  let direction: Direction = 'WAIT';
  if (marketClass === 'BULLISH' && score >= 36) direction = 'BUY';
  else if (marketClass === 'BEARISH' && score <= -36) direction = 'SELL';

  const levels = computeTradeLevels(symbol, direction, price, atr, snap, 'retest');
  const prob = buildProbability(ctx.calibrationByEngine?.trenaly);
  const mtf = buildMtfInfo(direction, ctx);

  return {
    engineId: 'trenaly',
    engineName: 'Trenaly Pattern & Regime Engine',
    methodology: 'Chart/candlestick pattern recognition, regime classifier & OOS probability calibration',
    asset: symbol,
    direction,
    signalType: levels.signalType,
    timeframe,
    timeframeLabel: TIMEFRAME_MAP[timeframe].label,
    currentMarketPrice: roundPx(price, symbol),
    entryPrice: levels.entryPrice,
    entryZone: levels.entryZone,
    stopLoss: levels.stopLoss,
    takeProfit1: levels.tp1,
    takeProfit2: levels.tp2,
    takeProfit3: levels.tp3,
    riskToReward: levels.rr,
    directionalProbability: prob.value,
    probabilityCalibration: prob.info,
    signalStrengthScore: score,
    marketStructure: `Classification: ${marketClass} · Regime: ${snap.regime.replace(/_/g, ' ')} · Regression R²=${snap.trend.linRegR2}.`,
    liquidityAnalysis: `Detected ${snap.chartPatterns.length} geometric pattern(s) around verified swing vertices.`,
    momentum: `RSI(14) ${rsi.toFixed(1)} (div: ${snap.rsiDivergence}), ADX ${adx.toFixed(1)}.`,
    multiTimeframeConfirmation: mtf,
    signalInvalidation:
      direction === 'WAIT'
        ? 'Market classified as SIDEWAYS or pattern conviction below threshold (±36).'
        : `Regime flip or close beyond ${levels.stopLoss}.`,
    dataSource: buildDataSource(meta),
    signalExpiration: expirationText(timeframe, now),
    reasonForSignal:
      direction === 'WAIT'
        ? `WAIT (${marketClass}): Score ${score}/100 in ${snap.regime.replace(/_/g, ' ')} regime. ${prob.info.note}`
        : `${direction} (${marketClass} regime): Score ${score}/100 with ${snap.chartPatterns.length} chart pattern(s) and ${snap.candlesticks.detected.length} candle signal(s). ${prob.info.calibrated ? `Calibrated OOS rate: ${prob.value}% (n=${prob.info.sampleSize}).` : 'Probability withheld pending OOS validation.'}`,
    marketRegime: snap.regime,
    trenalyClassification: {
      marketClass,
      patterns: snap.chartPatterns,
      oosValidationSummary: prob.info.note,
    },
  };
}

// ENGINE 6: TRADE EYES-STYLE CV & SMART MONEY CONCEPTS ENGINE
export function runTradeEyesEngine(ctx: EngineContext): StructuredSignal {
  const { symbol, timeframe, snap, htfSnap, meta } = ctx;
  const now = ctx.now ?? new Date();
  const price = snap.lastClose;
  const atr = snap.atr14 ?? price * 0.002;

  let score = 0;
  const bullets: string[] = [];

  // Structural Shift (MSS / CHoCH / BOS)
  if (snap.smc.lastEvent === 'BULLISH_CHOCH') {
    score += 28;
    bullets.push('Bullish Market Structure Shift (CHoCH)');
  } else if (snap.smc.lastEvent === 'BULLISH_BOS') {
    score += 22;
    bullets.push('Bullish Break of Structure (BOS)');
  } else if (snap.smc.lastEvent === 'BEARISH_CHOCH') {
    score -= 28;
    bullets.push('Bearish Market Structure Shift (CHoCH)');
  } else if (snap.smc.lastEvent === 'BEARISH_BOS') {
    score -= 22;
    bullets.push('Bearish Break of Structure (BOS)');
  }

  // Fresh unmitigated Order Block displacement score
  const bullObs = snap.smc.orderBlocks.filter((o) => o.type === 'BULLISH');
  const bearObs = snap.smc.orderBlocks.filter((o) => o.type === 'BEARISH');
  const bullFvgs = snap.smc.fairValueGaps.filter((f) => f.type === 'BULLISH');
  const bearFvgs = snap.smc.fairValueGaps.filter((f) => f.type === 'BEARISH');

  if (bullObs.length > bearObs.length) {
    score += 14;
    bullets.push(`${bullObs.length} unmitigated bullish OB vs ${bearObs.length} bearish`);
  } else if (bearObs.length > bullObs.length) {
    score -= 14;
    bullets.push(`${bearObs.length} unmitigated bearish OB vs ${bullObs.length} bullish`);
  }

  if (bullFvgs.length > bearFvgs.length) {
    score += 12;
    bullets.push(`${bullFvgs.length} open bullish FVG imbalances`);
  } else if (bearFvgs.length > bullFvgs.length) {
    score -= 12;
    bullets.push(`${bearFvgs.length} open bearish FVG imbalances`);
  }

  // Inverse FVGs, Breakers & Mitigation blocks
  const teBullIfvg = (snap.smc.inverseFairValueGaps ?? []).filter((f) => f.type === 'BULLISH').length;
  const teBearIfvg = (snap.smc.inverseFairValueGaps ?? []).filter((f) => f.type === 'BEARISH').length;
  const teBullBrk = (snap.smc.breakerBlocks ?? []).filter((b) => b.type === 'BULLISH').length;
  const teBearBrk = (snap.smc.breakerBlocks ?? []).filter((b) => b.type === 'BEARISH').length;
  if (teBullIfvg > teBearIfvg) {
    score += 6;
    bullets.push(`${teBullIfvg} bullish Inverse FVG(s)`);
  } else if (teBearIfvg > teBullIfvg) {
    score -= 6;
    bullets.push(`${teBearIfvg} bearish Inverse FVG(s)`);
  }
  if (teBullBrk > teBearBrk) {
    score += 6;
    bullets.push(`${teBullBrk} bullish Breaker Block(s)`);
  } else if (teBearBrk > teBullBrk) {
    score -= 6;
    bullets.push(`${teBearBrk} bearish Breaker Block(s)`);
  }
  if (snap.smc.displacement?.detected) {
    score += snap.smc.displacement.direction === 'BULLISH' ? 6 : snap.smc.displacement.direction === 'BEARISH' ? -6 : 0;
  }

  // Sweep detection
  if (snap.smc.recentSweep.type === 'SSL_SWEEP_BULLISH') {
    score += 22;
    bullets.push(`Sell-side sweep ${snap.smc.recentSweep.barsAgo} bar(s) ago`);
  } else if (snap.smc.recentSweep.type === 'BSL_SWEEP_BEARISH') {
    score -= 22;
    bullets.push(`Buy-side sweep ${snap.smc.recentSweep.barsAgo} bar(s) ago`);
  }

  // Discount/Premium institutional pricing
  if (snap.smc.premiumDiscount) {
    if (snap.smc.premiumDiscount.zone === 'DISCOUNT') {
      score += 12;
      bullets.push(`Trading in DISCOUNT (${snap.smc.premiumDiscount.pctInRange}%)`);
    } else if (snap.smc.premiumDiscount.zone === 'PREMIUM') {
      score -= 12;
      bullets.push(`Trading in PREMIUM (${snap.smc.premiumDiscount.pctInRange}%)`);
    }
  }

  if (htfSnap?.trend.direction === 'BULLISH') score += 10;
  else if (htfSnap?.trend.direction === 'BEARISH') score -= 10;

  score = Math.max(-100, Math.min(100, Math.round(score)));
  let direction: Direction = 'WAIT';
  if (score >= 36) direction = 'BUY';
  else if (score <= -36) direction = 'SELL';

  const levels = computeTradeLevels(symbol, direction, price, atr, snap, 'smc');
  const prob = buildProbability(ctx.calibrationByEngine?.trade_eyes);
  const mtf = buildMtfInfo(direction, ctx);

  return {
    engineId: 'trade_eyes',
    engineName: 'Trade Eyes CV & SMC Engine',
    methodology: 'Institutional SMC zone extraction & computer-vision chart preprocessing',
    asset: symbol,
    direction,
    signalType: levels.signalType,
    timeframe,
    timeframeLabel: TIMEFRAME_MAP[timeframe].label,
    currentMarketPrice: roundPx(price, symbol),
    entryPrice: levels.entryPrice,
    entryZone: levels.entryZone,
    stopLoss: levels.stopLoss,
    takeProfit1: levels.tp1,
    takeProfit2: levels.tp2,
    takeProfit3: levels.tp3,
    riskToReward: levels.rr,
    directionalProbability: prob.value,
    probabilityCalibration: prob.info,
    signalStrengthScore: score,
    marketStructure: `MSS/BOS: ${snap.smc.lastEvent.replace(/_/g, ' ')}. Swings tracked: ${snap.swings.length}.`,
    liquidityAnalysis: `${snap.smc.liquidityPools.length} liquidity pools mapped (${snap.smc.liquidityPools.filter((p) => p.swept).length} swept). Open OBs: ${snap.smc.orderBlocks.length}, FVGs: ${snap.smc.fairValueGaps.length}.`,
    momentum: `Displacement check via ATR(14) = ${roundPx(atr, symbol)} (min OB impulse 1.35× ATR).`,
    multiTimeframeConfirmation: mtf,
    signalInvalidation:
      direction === 'WAIT'
        ? 'No clean institutional OB/FVG + MSS setup. Upload a chart image in Chart Vision for computer-vision overlay extraction.'
        : `Mitigation close past ${levels.stopLoss} invalidates structural zone.`,
    dataSource: buildDataSource(meta),
    signalExpiration: expirationText(timeframe, now),
    reasonForSignal:
      direction === 'WAIT'
        ? `WAIT: SMC structural score (${score}/100) below ±36 threshold. ${bullets.slice(0, 3).join('. ')}.`
        : `${direction} (${levels.signalType}): SMC score ${score}/100. ${bullets.join('. ')}.`,
    marketRegime: snap.regime,
    smcDetails: {
      lastEvent: snap.smc.lastEvent,
      lastEventLevel: snap.smc.lastEventLevel ? roundPx(snap.smc.lastEventLevel, symbol) : null,
      activeOrderBlocks: snap.smc.orderBlocks.length,
      unmitigatedFvgs: snap.smc.fairValueGaps.length,
      inverseFvgs: snap.smc.inverseFairValueGaps?.length ?? 0,
      breakerBlocks: snap.smc.breakerBlocks?.length ?? 0,
      mitigationBlocks: snap.smc.mitigationBlocks?.length ?? 0,
      recentSweep: snap.smc.recentSweep.type,
      premiumDiscount: snap.smc.premiumDiscount
        ? `${snap.smc.premiumDiscount.zone} (${snap.smc.premiumDiscount.pctInRange}%)`
        : 'N/A',
      inducement: snap.smc.inducement ? `${snap.smc.inducement.type}${snap.smc.inducement.swept ? ' (swept)' : ''}` : 'NONE',
      displacement: snap.smc.displacement?.detected
        ? `${snap.smc.displacement.direction} (${snap.smc.displacement.bodyAtr}× ATR)`
        : 'NONE',
    },
  };
}

function qualityBandLabel(score: number): string {
  if (score >= 75) return 'HIGH';
  if (score >= 52) return 'MODERATE';
  if (score >= 30) return 'LIMITED';
  return 'LOW';
}

function enrichSignalDecisionAndQuality(
  sig: StructuredSignal,
  ctx: EngineContext,
  consensusMeta?: {
    buyCount: number;
    sellCount: number;
    total: number;
    effN: number;
    verdict: ConsensusVerdict;
    fresh: boolean;
  }
): StructuredSignal {
  const { snap, htfSnap, symbol, meta } = ctx;
  const spec = resolveInstrumentSpec(symbol);
  const absScore = Math.abs(sig.signalStrengthScore);
  const adx = snap.adx14.adx ?? 0;
  const isExtremeVol = snap.volatility.state === 'EXTREME';
  const isHighVol = snap.volatility.state === 'HIGH';
  const failedBo =
    snap.breakout.status === 'FAILED_BULL_BREAKOUT' || snap.breakout.status === 'FAILED_BEAR_BREAKOUT';

  // 1. Exact 6-state TradeDecision
  let tradeDecision: TradeDecision = 'NO TRADE';
  if (sig.direction === 'BUY') {
    tradeDecision =
      sig.signalType === 'BUY ON RETEST' || sig.signalType === 'LIMIT ENTRY' ? 'BUY ON RETEST' : 'BUY NOW';
  } else if (sig.direction === 'SELL') {
    tradeDecision =
      sig.signalType === 'SELL ON RETEST' || sig.signalType === 'LIMIT ENTRY' ? 'SELL ON RETEST' : 'SELL NOW';
  } else if (consensusMeta) {
    if (
      consensusMeta.verdict === 'WAIT FOR BUY CONFIRMATION' ||
      consensusMeta.verdict === 'WAIT FOR SELL CONFIRMATION'
    ) {
      tradeDecision = 'WAIT FOR CONFIRMATION';
    } else {
      tradeDecision = 'NO TRADE';
    }
  } else {
    const hardChop = adx < 15 && snap.breakout.status === 'NONE' && absScore < 24;
    if (!hardChop && !(isExtremeVol && absScore < 28) && absScore >= 18) {
      tradeDecision = 'WAIT FOR CONFIRMATION';
    } else {
      tradeDecision = 'NO TRADE';
    }
  }

  // 2. Explicit decision rationale
  const zoneText = sig.entryZone
    ? `${sig.entryZone.low} – ${sig.entryZone.high}`
    : sig.entryPrice !== null
    ? `${sig.entryPrice}`
    : null;
  let whySelected = '';
  let retestZoneNote: string | null = null;
  let requiredConfirmation: string | null = null;
  let noTradeReason: string | null = null;

  if (tradeDecision === 'BUY NOW' || tradeDecision === 'SELL NOW') {
    whySelected = `Actionable ${sig.direction} alignment (score ${sig.signalStrengthScore}/100) with immediate price inside executable threshold.`;
  } else if (tradeDecision === 'BUY ON RETEST' || tradeDecision === 'SELL ON RETEST') {
    whySelected = `Directional bias is ${sig.direction} (score ${sig.signalStrengthScore}/100), but chasing current price degrades stop distance; wait for pullback retest.`;
    retestZoneNote = zoneText
      ? `Target retest zone: ${zoneText} (theoretical anchor ${sig.entryPrice}).`
      : 'Await pullback to nearest unmitigated OB/FVG or 20-EMA.';
    requiredConfirmation =
      sig.direction === 'BUY'
        ? 'Require bullish rejection wick, engulfing close, or lower-TF bullish CHoCH inside the retest zone without closing below stop.'
        : 'Require bearish rejection wick, engulfing close, or lower-TF bearish CHoCH inside the retest zone without closing above stop.';
  } else if (tradeDecision === 'WAIT FOR CONFIRMATION') {
    const lean = sig.signalStrengthScore >= 0 ? 'bullish' : 'bearish';
    whySelected = `Emerging ${lean} tilt (score ${sig.signalStrengthScore}/100), but full activation threshold or multi-timeframe agreement is not yet satisfied.`;
    requiredConfirmation =
      failedBo
        ? `Previous breakout failed (${snap.breakout.status.replace(/_/g, ' ')}). Wait for a full candle body close beyond the range boundary plus retest hold.`
        : `Wait for score >= ±36 with confirmed BOS/CHoCH, ADX >= 17 (current ${adx.toFixed(1)}), and ${ctx.htfTimeframe ? ctx.htfTimeframe.toUpperCase() : 'higher-TF'} trend alignment.`;
  } else {
    const blockers: string[] = [];
    if (adx < 17) blockers.push(`low ADX trend strength (${adx.toFixed(1)} < 17)`);
    if (absScore < 18) blockers.push(`balanced/weak model score (${sig.signalStrengthScore}/100)`);
    if (isExtremeVol) blockers.push(`extreme volatility percentile (P${snap.atrPercentile ?? 95})`);
    if (failedBo) blockers.push(`failed breakout wick trap (${snap.breakout.status.replace(/_/g, ' ')})`);
    if (consensusMeta && consensusMeta.buyCount > 0 && consensusMeta.sellCount > 0) {
      blockers.push(`conflicting engines (${consensusMeta.buyCount} BUY vs ${consensusMeta.sellCount} SELL)`);
    }
    noTradeReason = blockers.length
      ? `Blocked: ${blockers.join('; ')}. Capital preservation takes precedence.`
      : `No statistical edge in current ${snap.regime.replace(/_/g, ' ')} conditions.`;
    whySelected = noTradeReason;
  }

  // 3. Strategy metadata & public methodology disclosure
  const isConsensus = sig.engineId === 'consensus';
  const profile = sig.engineId !== 'consensus' ? ENGINE_STRATEGY_PROFILES[sig.engineId] : null;
  const curr = profile ? STRATEGY_CURRICULA.find((c) => c.id === profile.primaryStrategyId) : null;
  const strategyId = profile?.primaryStrategyId ?? 'meta_consensus_neff';
  const strategyName = curr?.name ?? (isConsensus ? 'Correlation-Adjusted 6-Engine Consensus' : sig.engineName);
  const publicMethodologyDisclosure =
    profile?.publicMethodologyDisclosure ??
    'Meta-consensus built with public Kish effective sample size (N_eff) weighting across six independent open-methodology engines. Does not claim access to proprietary external algorithms.';

  // 4. Executable Trade Plan (Theoretical chart price vs estimated broker price after spread & slippage)
  const baseSpreadPips = spec?.typicalSpreadPips ?? 1.5;
  const pipSize = spec?.pipSize ?? Math.max(snap.lastClose * 0.0001, 1e-6);
  const volMult = isExtremeVol ? 1.85 : isHighVol ? 1.3 : 1.0;
  const estSpreadPips = Number((baseSpreadPips * volMult).toFixed(2));
  const estSlippagePips = Number((baseSpreadPips * (isExtremeVol ? 0.85 : isHighVol ? 0.45 : 0.22)).toFixed(2));
  const estSpreadPrice = Number((estSpreadPips * pipSize).toPrecision(5));
  const estSlippagePrice = Number((estSlippagePips * pipSize).toPrecision(5));

  let executableBrokerEntry: number | null = null;
  let effectiveRiskAfterCosts: number | null = null;
  let netRiskToRewardTp1: number | null = null;
  let netRiskToRewardTp2: number | null = null;
  let costDragPctOfRisk = 0;

  if (sig.entryPrice !== null && sig.stopLoss !== null && sig.direction !== 'WAIT') {
    const entryAdverse = estSpreadPrice * 0.5 + estSlippagePrice;
    const rawExec = sig.direction === 'BUY' ? sig.entryPrice + entryAdverse : sig.entryPrice - entryAdverse;
    executableBrokerEntry = roundPx(rawExec, symbol);
    const totalRoundTripCost = estSpreadPrice + estSlippagePrice * 1.5;
    const effRisk = Math.abs(rawExec - sig.stopLoss) + estSlippagePrice * 0.5;
    effectiveRiskAfterCosts = Number(effRisk.toPrecision(5));
    costDragPctOfRisk = effRisk > 0 ? (totalRoundTripCost / effRisk) * 100 : 100;
    if (sig.takeProfit1 !== null && effRisk > 0) {
      const reward1 =
        sig.direction === 'BUY' ? sig.takeProfit1 - rawExec - estSpreadPrice * 0.5 : rawExec - sig.takeProfit1 - estSpreadPrice * 0.5;
      netRiskToRewardTp1 = Number(Math.max(0, reward1 / effRisk).toFixed(2));
    }
    if (sig.takeProfit2 !== null && effRisk > 0) {
      const reward2 =
        sig.direction === 'BUY' ? sig.takeProfit2 - rawExec - estSpreadPrice * 0.5 : rawExec - sig.takeProfit2 - estSpreadPrice * 0.5;
      netRiskToRewardTp2 = Number(Math.max(0, reward2 / effRisk).toFixed(2));
    }
  }

  const quoteCurrency = spec?.quoteCurrency ?? meta.currency ?? 'USD';
  const executionConditionsNote =
    `Estimated half-spread + volatility-scaled slippage (${volMult.toFixed(2)}× regime factor). Quote: ${quoteCurrency}${
      quoteCurrency === 'USDT' ? ' (distinct from USD spot)' : ''
    }${meta.isProxy ? ' · Reference proxy feed — check live broker quote before placing orders.' : '.'}`;

  // 5. Five Separate Signal Quality Measurements (NEVER merged into a fake win probability!)
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  let dirAgreeScore = 0;
  let dirAgreeDetail = '';
  if (consensusMeta) {
    const maxSide = Math.max(consensusMeta.buyCount, consensusMeta.sellCount);
    const oppSide = Math.min(consensusMeta.buyCount, consensusMeta.sellCount);
    dirAgreeScore = clamp((maxSide / Math.max(1, consensusMeta.total)) * 85 + (consensusMeta.effN / 3) * 15 - oppSide * 22);
    dirAgreeDetail = `${maxSide}/${consensusMeta.total} raw votes · ${consensusMeta.effN.toFixed(2)} Kish N_eff · ${oppSide} opposing.`;
  } else if (sig.twelveFactors?.length) {
    const b = sig.twelveFactors.filter((f) => f.vote === 'BULLISH').length;
    const s = sig.twelveFactors.filter((f) => f.vote === 'BEARISH').length;
    const dom = Math.max(b, s);
    dirAgreeScore = clamp(((dom - Math.min(b, s)) / 12) * 100 + (dom >= 6 ? 15 : 0));
    dirAgreeDetail = `${b} bullish / ${s} bearish / ${12 - b - s} neutral across 12 measurable factors.`;
  } else if (sig.chartViewModules?.length) {
    const dirMods = sig.chartViewModules.slice(0, 5);
    const b = dirMods.filter((m) => m.bias === 'BULLISH').length;
    const s = dirMods.filter((m) => m.bias === 'BEARISH').length;
    dirAgreeScore = clamp((Math.abs(b - s) / 5) * 90 + (htfSnap ? 10 : 0));
    dirAgreeDetail = `${b} bullish / ${s} bearish across 5 directional ChartViews modules.`;
  } else {
    const trendPts = snap.trend.direction !== 'SIDEWAYS' ? 35 : 10;
    const emaPts = snap.trend.emaAlignment !== 'MIXED' ? 30 : 12;
    const htfPts = sig.multiTimeframeConfirmation.aligned && sig.multiTimeframeConfirmation.htfTrend !== 'UNAVAILABLE' ? 35 : 10;
    dirAgreeScore = clamp(trendPts + emaPts + htfPts - (sig.direction === 'WAIT' ? 20 : 0));
    dirAgreeDetail = `Trend ${snap.trend.direction}, EMA ${snap.trend.emaAlignment.replace('_', ' ')}, HTF ${sig.multiTimeframeConfirmation.htfTrend}.`;
  }

  const r2Boost = Math.round((snap.trend.linRegR2 ?? 0) * 18);
  const smcConfluence =
    (snap.smc.orderBlocks.length > 0 ? 8 : 0) +
    (snap.smc.fairValueGaps.length > 0 ? 6 : 0) +
    ((snap.smc.inverseFairValueGaps?.length ?? 0) > 0 ? 5 : 0) +
    (snap.smc.lastEvent !== 'NONE' ? 10 : 0);
  const setupScore = clamp(absScore * 0.65 + r2Boost + smcConfluence - (failedBo ? 18 : 0));
  const setupDetail = `Model strength ${absScore}/100 · OLS R² ${snap.trend.linRegR2} · ${snap.smc.orderBlocks.length} OB / ${snap.smc.fairValueGaps.length} FVG.`;

  const hasCandleConf = snap.candlesticks.detected.some(
    (c) => (sig.direction === 'BUY' && c.bias === 'BULLISH') || (sig.direction === 'SELL' && c.bias === 'BEARISH')
  );
  const hasSweepConf =
    (sig.direction === 'BUY' && snap.smc.recentSweep.type === 'SSL_SWEEP_BULLISH') ||
    (sig.direction === 'SELL' && snap.smc.recentSweep.type === 'BSL_SWEEP_BEARISH');
  const hasDispConf =
    Boolean(snap.smc.displacement?.detected) &&
    ((sig.direction === 'BUY' && snap.smc.displacement?.direction === 'BULLISH') ||
      (sig.direction === 'SELL' && snap.smc.displacement?.direction === 'BEARISH'));
  const confScore = clamp(
    (sig.multiTimeframeConfirmation.aligned && sig.multiTimeframeConfirmation.htfTrend !== 'UNAVAILABLE' ? 32 : 12) +
      (adx >= 22 ? 22 : adx >= 17 ? 14 : 4) +
      (hasCandleConf ? 18 : 0) +
      (hasSweepConf ? 18 : 0) +
      (hasDispConf ? 15 : 0) +
      (snap.breakout.candleClosedBeyond ? 12 : 0) -
      (failedBo ? 20 : 0)
  );
  const confDetail = `HTF ${sig.multiTimeframeConfirmation.aligned ? 'aligned' : 'divergent'} · ADX ${adx.toFixed(1)}${hasSweepConf ? ' · Sweep confirmed' : ''}${hasDispConf ? ' · Displacement' : ''}${hasCandleConf ? ' · Candle trigger' : ''}.`;

  const freshPenalty = consensusMeta && !consensusMeta.fresh ? 22 : meta.dataDelaySeconds > 600 ? 12 : 0;
  const volPenalty = isExtremeVol ? 28 : isHighVol ? 10 : 0;
  const costPenalty = sig.direction === 'WAIT' ? 0 : Math.min(35, Math.round(costDragPctOfRisk * 1.4));
  const proxyPenalty = meta.isProxy ? 8 : 0;
  const execScore = clamp(96 - freshPenalty - volPenalty - costPenalty - proxyPenalty);
  const execDetail =
    sig.direction === 'WAIT'
      ? `Spread ~${estSpreadPips} pips · Delay ${meta.dataDelaySeconds}s · Volatility ${snap.volatility.state}.`
      : `Est. cost drag ${costDragPctOfRisk.toFixed(1)}% of stop · Net TP1 R:R ${netRiskToRewardTp1 ?? 'N/A'}:1 · Vol ${snap.volatility.state}.`;

  // 6. Lifecycle State & Live-Market Revalidation (7 explicit states; stale/invalidated/chased setups blocked)
  const priceNow = snap.lastClose;
  let finalSig: StructuredSignal = { ...sig };
  let signalState: SignalLifecycleState = 'WAITING FOR CONFIRMATION';

  const isStaleFeed =
    meta.freshnessStatus === 'STALE' ||
    meta.freshnessStatus === 'UNAVAILABLE' ||
    (consensusMeta ? !consensusMeta.fresh : false);

  if (finalSig.executionStatus === 'ERROR' || meta.freshnessStatus === 'UNAVAILABLE' || meta.connectionStatus === 'DISCONNECTED') {
    signalState = 'DATA UNAVAILABLE';
    tradeDecision = 'NO TRADE';
    finalSig = {
      ...finalSig,
      direction: 'WAIT',
      signalType: 'NONE',
      entryPrice: null,
      entryZone: null,
      stopLoss: null,
      takeProfit1: null,
      takeProfit2: null,
      takeProfit3: null,
      riskToReward: null,
    };
    noTradeReason = 'Market data feed is unavailable or disconnected; signal withheld for safety.';
    whySelected = noTradeReason;
  } else if (finalSig.direction !== 'WAIT' && isStaleFeed) {
    signalState = 'SIGNAL EXPIRED';
    tradeDecision = 'NO TRADE';
    const ageMin = Math.round((meta.dataAgeSeconds ?? 0) / 60);
    noTradeReason = `Revalidation blocked actionable ${finalSig.direction} signal: market data is stale/closed (${ageMin}m old, ${meta.freshnessStatus}). Wait for fresh live candles.`;
    whySelected = noTradeReason;
    finalSig = {
      ...finalSig,
      direction: 'WAIT',
      signalType: 'NONE',
      entryPrice: null,
      entryZone: null,
      stopLoss: null,
      takeProfit1: null,
      takeProfit2: null,
      takeProfit3: null,
      riskToReward: null,
      reasonForSignal: noTradeReason,
    };
  } else if (
    finalSig.direction !== 'WAIT' &&
    finalSig.stopLoss !== null &&
    ((finalSig.direction === 'BUY' && priceNow <= finalSig.stopLoss) ||
      (finalSig.direction === 'SELL' && priceNow >= finalSig.stopLoss) ||
      failedBo)
  ) {
    signalState = 'SIGNAL INVALIDATED';
    tradeDecision = 'NO TRADE';
    noTradeReason = `Setup invalidated by current market price (${roundPx(priceNow, symbol)}) breaching stop/breakout structure. Signal downgraded to NO TRADE.`;
    whySelected = noTradeReason;
    finalSig = {
      ...finalSig,
      direction: 'WAIT',
      signalType: 'NONE',
      entryPrice: null,
      entryZone: null,
      stopLoss: null,
      takeProfit1: null,
      takeProfit2: null,
      takeProfit3: null,
      riskToReward: null,
      reasonForSignal: noTradeReason,
    };
  } else if (
    finalSig.direction !== 'WAIT' &&
    finalSig.signalType === 'MARKET ENTRY' &&
    finalSig.entryPrice !== null &&
    finalSig.takeProfit1 !== null &&
    ((finalSig.direction === 'BUY' &&
      priceNow > finalSig.entryPrice + (finalSig.takeProfit1 - finalSig.entryPrice) * 0.65) ||
      (finalSig.direction === 'SELL' &&
        priceNow < finalSig.entryPrice - (finalSig.entryPrice - finalSig.takeProfit1) * 0.65))
  ) {
    signalState = 'ENTRY MISSED';
    tradeDecision = 'NO TRADE';
    noTradeReason = `Price (${roundPx(priceNow, symbol)}) has already expanded >65% toward TP1 (${finalSig.takeProfit1}); chasing ruins R:R. Wait for next retest.`;
    whySelected = noTradeReason;
    finalSig = {
      ...finalSig,
      direction: 'WAIT',
      signalType: 'NONE',
      entryPrice: null,
      entryZone: null,
      stopLoss: null,
      takeProfit1: null,
      takeProfit2: null,
      takeProfit3: null,
      riskToReward: null,
      reasonForSignal: noTradeReason,
    };
  } else if (tradeDecision === 'BUY NOW' || tradeDecision === 'SELL NOW') {
    signalState = 'ENTER NOW';
  } else if (tradeDecision === 'BUY ON RETEST' || tradeDecision === 'SELL ON RETEST') {
    signalState = 'ENTRY READY';
  } else if (isStaleFeed) {
    signalState = 'SIGNAL EXPIRED';
    tradeDecision = 'NO TRADE';
    const ageMin = Math.round((meta.dataAgeSeconds ?? 0) / 60);
    noTradeReason = `Market data is stale or closed (${ageMin}m old, ${meta.freshnessStatus}); signal expired until fresh live feed resumes.`;
    whySelected = noTradeReason;
    requiredConfirmation = null;
  } else {
    signalState = 'WAITING FOR CONFIRMATION';
  }

  return {
    ...finalSig,
    tradeDecision,
    signalState,
    decisionRationale: {
      whySelected,
      retestZoneNote,
      requiredConfirmation,
      noTradeReason,
    },
    strategyId,
    strategyName,
    publicMethodologyDisclosure,
    detailedRegime: snap.detailedRegime,
    executionPlan: {
      theoreticalChartEntry: finalSig.entryPrice,
      estimatedSpreadPrice: estSpreadPrice,
      estimatedSpreadPips: estSpreadPips,
      estimatedSlippagePrice: estSlippagePrice,
      estimatedSlippagePips: estSlippagePips,
      executableBrokerEntry: finalSig.direction === 'WAIT' ? null : executableBrokerEntry,
      effectiveRiskAfterCosts: finalSig.direction === 'WAIT' ? null : effectiveRiskAfterCosts,
      netRiskToRewardTp1: finalSig.direction === 'WAIT' ? null : netRiskToRewardTp1,
      netRiskToRewardTp2: finalSig.direction === 'WAIT' ? null : netRiskToRewardTp2,
      quoteCurrency,
      executionConditionsNote,
    },
    signalQuality: {
      directionalAgreement: {
        score: dirAgreeScore,
        label: qualityBandLabel(dirAgreeScore),
        detail: dirAgreeDetail,
      },
      setupQuality: {
        score: setupScore,
        label: qualityBandLabel(setupScore),
        detail: setupDetail,
      },
      confirmationQuality: {
        score: confScore,
        label: qualityBandLabel(confScore),
        detail: confDetail,
      },
      executionFeasibility: {
        score: execScore,
        label: qualityBandLabel(execScore),
        detail: execDetail,
      },
      historicalProbability: {
        value: finalSig.directionalProbability,
        calibrated: finalSig.probabilityCalibration.calibrated,
        sampleSize: finalSig.probabilityCalibration.sampleSize,
        detail: finalSig.probabilityCalibration.note,
      },
    },
  };
}

function assertValidEngineContext(ctx: EngineContext): void {
  if (!ctx?.snap || !ctx?.meta) {
    throw new Error('Missing quantitative snapshot or market metadata.');
  }
  if (!Number.isFinite(ctx.snap.lastClose) || ctx.snap.lastClose <= 0 || ctx.snap.candleCount < 30) {
    throw new Error(`Invalid or insufficient market snapshot (${ctx.snap.candleCount ?? 0} bars; min 30 required).`);
  }
}

export function runSingleEngine(engineId: EngineId, ctx: EngineContext): StructuredSignal {
  assertValidEngineContext(ctx);
  let raw: StructuredSignal;
  switch (engineId) {
    case 'minute_fx':
      raw = runMinuteFxEngine(ctx);
      break;
    case 'signals_trading':
      raw = runSignalsTradingEngine(ctx);
      break;
    case 'gold_hunterz':
      raw = runGoldHunterZEngine(ctx);
      break;
    case 'chart_views':
      raw = runChartViewsEngine(ctx);
      break;
    case 'trenaly':
      raw = runTrenalyEngine(ctx);
      break;
    case 'trade_eyes':
      raw = runTradeEyesEngine(ctx);
      break;
  }
  const enriched = enrichSignalDecisionAndQuality(raw, ctx);
  return { ...enriched, executionStatus: 'OK' };
}

function buildFailedEngineSignal(engineId: EngineId, ctx: EngineContext, reason: string): StructuredSignal {
  const cat = ENGINE_CATALOG.find((c) => c.id === engineId);
  const price = Number.isFinite(ctx.snap?.lastClose) ? ctx.snap.lastClose : 0;
  return {
    engineId,
    engineName: cat?.name ?? engineId,
    methodology: cat?.methodology ?? 'Independent analytical engine',
    asset: ctx.symbol,
    direction: 'WAIT',
    tradeDecision: 'NO TRADE',
    signalType: 'NONE',
    timeframe: ctx.timeframe,
    timeframeLabel: TIMEFRAME_MAP[ctx.timeframe]?.label ?? ctx.timeframe,
    currentMarketPrice: roundPx(price, ctx.symbol),
    entryPrice: null,
    entryZone: null,
    stopLoss: null,
    takeProfit1: null,
    takeProfit2: null,
    takeProfit3: null,
    riskToReward: null,
    directionalProbability: null,
    probabilityCalibration: {
      calibrated: false,
      sampleSize: 0,
      brierScore: null,
      method: 'Execution error',
      note: `Engine blocked due to execution error: ${reason}`,
    },
    signalStrengthScore: 0,
    marketStructure: 'UNAVAILABLE',
    liquidityAnalysis: 'UNAVAILABLE',
    momentum: 'UNAVAILABLE',
    multiTimeframeConfirmation: {
      higherTimeframe: ctx.htfTimeframe,
      htfTrend: 'UNAVAILABLE',
      aligned: false,
      summary: 'Engine did not complete evaluation.',
    },
    signalInvalidation: `Engine error: ${reason}`,
    dataSource: buildDataSource(ctx.meta),
    signalExpiration: expirationText(ctx.timeframe, ctx.now ?? new Date()),
    reasonForSignal: `Engine reported execution failure (${reason}); excluded from consensus.`,
    marketRegime: ctx.snap?.regime ?? 'TRANSITIONAL_CHOP',
    signalState: 'DATA UNAVAILABLE',
    executionStatus: 'ERROR',
    executionError: reason,
  };
}

// ENGINE 7: TRADEMASTER CONSENSUS ENGINE (Correlation-adjusted meta-intelligence)
export function runConsensusEngine(ctx: EngineContext, precomputedEngines?: StructuredSignal[]): ConsensusAnalysis {
  assertValidEngineContext(ctx);
  const now = ctx.now ?? new Date();
  const engines: StructuredSignal[] = precomputedEngines
    ? precomputedEngines.map((e) => ({ ...e, executionStatus: e.executionStatus ?? 'OK' }))
    : ENGINE_IDS.map((id) => {
        try {
          return runSingleEngine(id, ctx);
        } catch (err) {
          return buildFailedEngineSignal(id, ctx, (err as Error).message);
        }
      });
  const healthyEngines = engines.filter((e) => e.executionStatus !== 'ERROR');
  const { symbol, timeframe, snap, meta } = ctx;
  const price = snap.lastClose;
  const atr = snap.atr14 ?? price * 0.002;

  const buyEngines = healthyEngines.filter((e) => e.direction === 'BUY');
  const sellEngines = healthyEngines.filter((e) => e.direction === 'SELL');
  const waitEngines = healthyEngines.filter((e) => e.direction === 'WAIT');

  // Dynamic weights incorporating verified OOS performance when available (never fabricated!)
  const weights: number[] = ENGINE_CATALOG.map((cat) => {
    const cal = ctx.calibrationByEngine?.[cat.id];
    if (cal && cal.sampleSize >= 15) {
      // Scale weight mildly by profit factor clamped [0.6, 1.4]
      const pfAdj = Math.max(0.6, Math.min(1.4, cal.profitFactor / 1.25));
      return cat.baseWeight * pfAdj;
    }
    return cat.baseWeight;
  });

  // Compute correlation-adjusted effective independent engines N_eff for the majority directional group:
  // N_eff = (sum w_i)^2 / sum_{i,j} w_i w_j rho_{ij}
  const computeEffectiveN = (subsetIds: EngineId[]): number => {
    if (subsetIds.length === 0) return 0;
    const idxs = subsetIds.map((id) => ENGINE_IDS.indexOf(id)).filter((i) => i >= 0);
    let sumW = 0;
    let denom = 0;
    for (const i of idxs) {
      sumW += weights[i];
      for (const j of idxs) {
        denom += weights[i] * weights[j] * STRATEGY_CORRELATION_MATRIX[i][j];
      }
    }
    return denom > 0 ? Number(((sumW * sumW) / denom).toFixed(2)) : 0;
  };

  const buyEffN = computeEffectiveN(buyEngines.map((e) => e.engineId as EngineId));
  const sellEffN = computeEffectiveN(sellEngines.map((e) => e.engineId as EngineId));

  // Weighted continuous consensus score (-100 to +100) across healthy engines only
  let totalW = 0;
  let weightedScoreSum = 0;
  for (let i = 0; i < engines.length; i++) {
    if (engines[i].executionStatus === 'ERROR') continue;
    const w = weights[i] ?? 1;
    totalW += w;
    weightedScoreSum += engines[i].signalStrengthScore * w;
  }
  const netScore = Math.round(weightedScoreSum / Math.max(totalW, 1e-9));

  // Data freshness check
  const lastCandleMs = new Date(meta.lastCandleTime).getTime();
  const ageSeconds = Math.max(0, Math.round((now.getTime() - lastCandleMs) / 1000));
  const tfSec = (TIMEFRAME_MAP[timeframe]?.minutes ?? 15) * 60;
  const isCrypto = resolveInstrumentSpec(symbol)?.assetClass === 'crypto';
  const dow = now.getUTCDay();
  const isWeekendClosed = !isCrypto && (dow === 6 || (dow === 0 && now.getUTCHours() < 22));
  const freshThreshold = Math.max(tfSec * 3, meta.dataDelaySeconds + 900);
  const fresh = isWeekendClosed ? false : ageSeconds <= freshThreshold;
  const freshnessWarning = isWeekendClosed
    ? 'Traditional market weekend closure detected — candles reflect last verified Friday session close.'
    : !fresh
    ? `Latest candle is ${Math.round(ageSeconds / 60)} min old (provider delay ~${Math.round(meta.dataDelaySeconds / 60)} min). Confirm live broker quote before execution.`
    : null;

  // Decide consensus verdict strictly among the 10 specified outputs
  const dominantDir: Direction =
    buyEngines.length > sellEngines.length
      ? 'BUY'
      : sellEngines.length > buyEngines.length
      ? 'SELL'
      : 'WAIT';

  const domEngines = dominantDir === 'BUY' ? buyEngines : dominantDir === 'SELL' ? sellEngines : [];
  const oppCount = dominantDir === 'BUY' ? sellEngines.length : dominantDir === 'SELL' ? buyEngines.length : 0;
  const domEffN = dominantDir === 'BUY' ? buyEffN : dominantDir === 'SELL' ? sellEffN : 0;
  const wantsRetest = domEngines.filter((e) => e.signalType.includes('RETEST') || e.signalType === 'LIMIT ENTRY').length >= Math.ceil(domEngines.length / 2);

  let verdict: ConsensusVerdict = 'WAIT';
  let finalDir: Direction = 'WAIT';

  if (healthyEngines.length < 3) {
    verdict = 'WAIT';
    finalDir = 'WAIT';
  } else if (buyEngines.length > 0 && sellEngines.length > 0 && Math.abs(buyEngines.length - sellEngines.length) <= 1) {
    verdict = 'NEUTRAL';
    finalDir = 'WAIT';
  } else if (dominantDir === 'BUY') {
    if (buyEngines.length >= 5 && oppCount === 0 && domEffN >= 2.1 && netScore >= 46 && snap.volatility.state !== 'EXTREME') {
      verdict = 'STRONG BUY BIAS';
      finalDir = 'BUY';
    } else if (buyEngines.length >= 3 && oppCount === 0 && domEffN >= 1.55 && netScore >= 32) {
      verdict = wantsRetest ? 'BUY ON RETEST' : 'BUY';
      finalDir = 'BUY';
    } else if (buyEngines.length >= 2 && oppCount <= 1 && netScore >= 18) {
      verdict = 'WAIT FOR BUY CONFIRMATION';
      finalDir = 'WAIT';
    } else {
      verdict = 'WAIT';
      finalDir = 'WAIT';
    }
  } else if (dominantDir === 'SELL') {
    if (sellEngines.length >= 5 && oppCount === 0 && domEffN >= 2.1 && netScore <= -46 && snap.volatility.state !== 'EXTREME') {
      verdict = 'STRONG SELL BIAS';
      finalDir = 'SELL';
    } else if (sellEngines.length >= 3 && oppCount === 0 && domEffN >= 1.55 && netScore <= -32) {
      verdict = wantsRetest ? 'SELL ON RETEST' : 'SELL';
      finalDir = 'SELL';
    } else if (sellEngines.length >= 2 && oppCount <= 1 && netScore <= -18) {
      verdict = 'WAIT FOR SELL CONFIRMATION';
      finalDir = 'WAIT';
    } else {
      verdict = 'WAIT';
      finalDir = 'WAIT';
    }
  } else if (Math.abs(netScore) < 12) {
    verdict = 'NEUTRAL';
    finalDir = 'WAIT';
  } else if (netScore >= 20) {
    verdict = 'WAIT FOR BUY CONFIRMATION';
    finalDir = 'WAIT';
  } else if (netScore <= -20) {
    verdict = 'WAIT FOR SELL CONFIRMATION';
    finalDir = 'WAIT';
  }

  // Entry-price dispersion across agreeing engines
  const entries = domEngines.map((e) => e.entryPrice).filter((v): v is number => v !== null);
  const stops = domEngines.map((e) => e.stopLoss).filter((v): v is number => v !== null);
  let entrySpreadAbs: number | null = null;
  let entrySpreadAtr: number | null = null;
  if (entries.length >= 2) {
    entrySpreadAbs = roundPx(Math.max(...entries) - Math.min(...entries), symbol);
    entrySpreadAtr = Number(((Math.max(...entries) - Math.min(...entries)) / Math.max(atr, 1e-9)).toFixed(2));
  }

  // Blended consensus entry/SL/TP if actionable
  let entryPrice: number | null = null;
  let entryZone: { low: number; high: number } | null = null;
  let stopLoss: number | null = null;
  let tp1: number | null = null;
  let tp2: number | null = null;
  let tp3: number | null = null;
  let rr: number | null = null;
  let signalType: SignalType = 'NONE';
  let stopLossQuality: 'SOLID' | 'TIGHT' | 'WIDE' | 'NONE' = 'NONE';
  let tpFeasibilityNote = 'No active targets while verdict is non-actionable.';

  if (finalDir !== 'WAIT' && entries.length > 0 && stops.length > 0) {
    entryPrice = roundPx(entries.reduce((a, b) => a + b, 0) / entries.length, symbol);
    entryZone = {
      low: roundPx(Math.min(...entries) - atr * 0.12, symbol),
      high: roundPx(Math.max(...entries) + atr * 0.12, symbol),
    };
    // Conservative blended stop (median / protective tilt)
    const sortedStops = [...stops].sort((a, b) => a - b);
    stopLoss = roundPx(
      finalDir === 'BUY' ? sortedStops[0] : sortedStops[sortedStops.length - 1],
      symbol
    );
    const risk = Math.max(Math.abs(entryPrice - stopLoss), atr * 0.8);
    stopLoss = roundPx(finalDir === 'BUY' ? entryPrice - risk : entryPrice + risk, symbol);
    const slInAtr = risk / Math.max(atr, 1e-9);
    stopLossQuality = slInAtr < 0.9 ? 'TIGHT' : slInAtr > 2.6 ? 'WIDE' : 'SOLID';

    tp1 = roundPx(finalDir === 'BUY' ? entryPrice + risk * 1.5 : entryPrice - risk * 1.5, symbol);
    tp2 = roundPx(finalDir === 'BUY' ? entryPrice + risk * 2.5 : entryPrice - risk * 2.5, symbol);
    tp3 = roundPx(finalDir === 'BUY' ? entryPrice + risk * 3.5 : entryPrice - risk * 3.5, symbol);
    rr = 2.5;
    signalType =
      verdict === 'BUY ON RETEST'
        ? 'BUY ON RETEST'
        : verdict === 'SELL ON RETEST'
        ? 'SELL ON RETEST'
        : 'MARKET ENTRY';
    tpFeasibilityNote = `SL distance ${slInAtr.toFixed(2)}× ATR (${stopLossQuality}). TP1 requires ${(slInAtr * 1.5).toFixed(1)}× ATR move; TP2 requires ${(slInAtr * 2.5).toFixed(1)}× ATR move.`;
  }

  // Empirical probability only if multiple engines have >= 15 OOS trades!
  const calibratedList = engines.filter((e) => e.probabilityCalibration.calibrated && e.directionalProbability !== null);
  const hasCal = calibratedList.length >= 2;
  const avgCalProb = hasCal
    ? Number((calibratedList.reduce((a, e) => a + (e.directionalProbability ?? 0), 0) / calibratedList.length).toFixed(1))
    : null;
  const totalOosSamples = calibratedList.reduce((a, e) => a + e.probabilityCalibration.sampleSize, 0);

  const rawAgreeCount = Math.max(buyEngines.length, sellEngines.length);
  const correlationNote = `${rawAgreeCount}/6 raw directional votes map to ${domEffN.toFixed(2)} effective independent votes after adjusting for methodology correlation (e.g. GoldHunterZ & Trade Eyes share SMC ρ=0.74; Minute FX & SignalsTrading share EMA/momentum ρ=0.64). Agreement count is NOT a winning probability.`;

  const mtf = buildMtfInfo(finalDir, ctx);
  const batchId = crypto.randomUUID();

  const consensusSignal: StructuredSignal = {
    engineId: 'consensus',
    engineName: 'TradeMaster Consensus Engine',
    methodology: 'Correlation-adjusted 6-engine meta-consensus (Kish N_eff + regime/freshness filter)',
    asset: symbol,
    direction: finalDir,
    signalType,
    timeframe,
    timeframeLabel: TIMEFRAME_MAP[timeframe].label,
    currentMarketPrice: roundPx(price, symbol),
    entryPrice,
    entryZone,
    stopLoss,
    takeProfit1: tp1,
    takeProfit2: tp2,
    takeProfit3: tp3,
    riskToReward: rr,
    directionalProbability: avgCalProb,
    probabilityCalibration: {
      calibrated: hasCal,
      sampleSize: totalOosSamples,
      brierScore: null,
      method: hasCal ? 'Mean of OOS-calibrated engines' : 'Withheld (uncalibrated)',
      note: hasCal
        ? `Derived from ${calibratedList.length} OOS-calibrated engines (${totalOosSamples} combined OOS trades). Not derived from raw vote counts.`
        : 'Uncalibrated: 5/6 agreeing engines is NOT an 83% win probability. Run historical backtests across engines to populate OOS calibration.',
    },
    signalStrengthScore: netScore,
    marketStructure: `${snap.regime.replace(/_/g, ' ')} · Swing ${snap.trend.structureSequence} · SMC ${snap.smc.lastEvent.replace(/_/g, ' ')}.`,
    liquidityAnalysis: `Sweep: ${snap.smc.recentSweep.type.replace(/_/g, ' ')}. Resting pools: ${snap.smc.liquidityPools.length}. Range: ${snap.smc.premiumDiscount ? `${snap.smc.premiumDiscount.zone} (${snap.smc.premiumDiscount.pctInRange}%)` : 'N/A'}.`,
    momentum: `Composite weighted score ${netScore}/100 · RSI(14) ${snap.rsi14 ?? 'N/A'} · ADX(14) ${snap.adx14.adx ?? 'N/A'} · ATR rank P${snap.atrPercentile ?? 50}.`,
    multiTimeframeConfirmation: mtf,
    signalInvalidation:
      finalDir === 'BUY'
        ? `Close below blended protective stop ${stopLoss}, opposing engine flip, or HTF breakdown.`
        : finalDir === 'SELL'
        ? `Close above blended protective stop ${stopLoss}, opposing engine flip, or HTF breakout.`
        : `Verdict is ${verdict}. Do not force a trade until ≥ 3 engines align with zero opposing signals and N_eff ≥ 1.55.`,
    dataSource: buildDataSource(meta),
    signalExpiration: expirationText(timeframe, now),
    reasonForSignal: `${verdict}: ${buyEngines.length} BUY · ${sellEngines.length} SELL · ${waitEngines.length} WAIT (net score ${netScore}/100, N_eff = ${domEffN.toFixed(2)}). ${correlationNote}${freshnessWarning ? ` Caution: ${freshnessWarning}` : ''}`,
    marketRegime: snap.regime,
  };

  const enrichedConsensusSignal = enrichSignalDecisionAndQuality(consensusSignal, ctx, {
    buyCount: buyEngines.length,
    sellCount: sellEngines.length,
    total: healthyEngines.length,
    effN: domEffN,
    verdict,
    fresh,
  });
  enrichedConsensusSignal.executionStatus = healthyEngines.length >= 3 ? 'OK' : 'ERROR';
  if (healthyEngines.length < 3) {
    enrichedConsensusSignal.executionError = `Only ${healthyEngines.length}/6 engines completed cleanly; consensus blocked.`;
    enrichedConsensusSignal.signalState = 'DATA UNAVAILABLE';
  }
  const effectiveVerdict: ConsensusVerdict =
    enrichedConsensusSignal.direction === 'WAIT' && finalDir !== 'WAIT' ? 'WAIT' : verdict;

  return {
    batchId,
    verdict: effectiveVerdict,
    signal: enrichedConsensusSignal,
    engines,
    agreement: {
      buyCount: buyEngines.length,
      sellCount: sellEngines.length,
      waitCount: waitEngines.length,
      totalEngines: engines.length,
      rawAgreementRatio: Number((rawAgreeCount / 6).toFixed(3)),
      effectiveIndependentEngines: domEffN,
      effectiveAgreementDirection: dominantDir,
      correlationNote,
    },
    correlationMatrix: {
      engineIds: ENGINE_IDS,
      labels: ENGINE_CATALOG.map((c) => c.shortName),
      values: STRATEGY_CORRELATION_MATRIX,
    },
    dispersion: {
      entrySpreadAbs,
      entrySpreadAtr,
      stopLossQuality,
      tpFeasibilityNote,
    },
    dataFreshness: {
      fresh,
      ageSeconds,
      warning: freshnessWarning,
    },
    historicalWeightingNote: hasCal
      ? `Adjusted weights using verified PostgreSQL out-of-sample profit factors for ${calibratedList.length} engine(s).`
      : 'Using neutral baseline methodology weights (no verified OOS backtests stored yet for this instrument/timeframe).',
  };
}
