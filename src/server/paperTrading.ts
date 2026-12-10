import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { paperEngineConfig, paperEngineLogs, paperTrades, signals } from '../db/schema.ts';
import { INSTRUMENTS, resolveInstrumentSpec, TIMEFRAME_MAP } from '../shared/instruments.ts';
import type {
  Candle,
  ConsensusAnalysis,
  PaperAccuracyAnalyticsDTO,
  PaperAccuracyBreakdownRow,
  PaperEngineConfigDTO,
  PaperEngineLogDTO,
  PaperPositionSizingMode,
  PaperStrategyComparison,
  PaperTradeDTO,
  PaperTradeOutcome,
  PaperTradeStatus,
  Timeframe,
} from '../shared/types.ts';
import { runConsensusEngine } from './engines.ts';
import { getMarketData, MarketDataUnavailableError, redactSecrets } from './marketData.ts';
import { computeQuantSnapshot } from './quantBridge.ts';
import { calculateRisk } from './risk.ts';
import { loadCalibrationForPair, saveImmutableSignalBatch, updateSignalPaperMeta } from './dbRepo.ts';

export const PAPER_EXECUTION_MODE = 'PAPER_SIMULATION_ONLY' as const;
export const MIN_STRATEGY_SAMPLE = 10;

// ── Pure Calculation & CSV Safety Helpers (Unit-Tested) ──

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let str = String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function paperTradesToCsv(trades: PaperTradeDTO[]): string {
  const headers = [
    'Trade ID',
    'Signal ID',
    'Execution Mode',
    'Symbol',
    'Timeframe',
    'Engine ID',
    'Strategy ID',
    'Strategy Name',
    'Direction',
    'Trade Decision',
    'Status',
    'Outcome',
    'Requested Entry',
    'Simulated Entry',
    'Stop Loss',
    'Take Profit',
    'Current Price',
    'Exit Price',
    'Lot Size',
    'Units',
    'Risk USD',
    'Spread (pips)',
    'Slippage (pips)',
    'Unrealized PnL (USD)',
    'Realized PnL (USD)',
    'Realized R',
    'Planned R:R',
    'Realized R:R',
    'MFE (USD)',
    'MAE (USD)',
    'Data Provider',
    'Mapped Symbol',
    'Signal Timestamp (UTC)',
    'Opened At (UTC)',
    'Closed At (UTC)',
    'Duration (sec)',
    'Ambiguous Reason',
    'Gap / Slippage Note',
  ];

  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const t of trades) {
    lines.push(
      [
        t.id,
        t.signalId ?? '',
        t.executionMode,
        t.symbol,
        t.timeframe,
        t.engineId,
        t.strategyId,
        t.strategyName,
        t.direction,
        t.tradeDecision,
        t.status,
        t.outcome,
        t.requestedEntryPrice,
        t.entryPrice,
        t.stopLoss,
        t.takeProfit,
        t.currentPrice,
        t.exitPrice ?? '',
        t.lotSize,
        t.units,
        t.riskAmountUsd,
        t.spreadPipsApplied,
        t.slippagePipsApplied,
        t.unrealizedPnlUsd,
        t.realizedPnlUsd ?? '',
        t.realizedR ?? '',
        t.plannedRiskToReward ?? '',
        t.realizedRiskToReward ?? '',
        t.mfeUsd,
        t.maeUsd,
        t.dataProvider,
        t.mappedSymbol,
        t.signalTimestamp,
        t.openedAt,
        t.closedAt ?? '',
        t.durationSeconds ?? '',
        t.ambiguousReason ?? '',
        t.gapOrSlippageNote ?? '',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function computeUsdPnl(params: {
  symbol: string;
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  markPrice: number;
  stopLoss: number;
  units: number;
  lotSize: number;
}): { pnlUsd: number; rMultiple: number } {
  const spec = resolveInstrumentSpec(params.symbol);
  const priceDelta =
    params.direction === 'BUY' ? params.markPrice - params.entryPrice : params.entryPrice - params.markPrice;
  const riskPrice = Math.abs(params.entryPrice - params.stopLoss);

  let pnlUsd = priceDelta * params.units;
  if (spec && spec.assetClass === 'forex' && spec.quoteCurrency !== 'USD' && params.markPrice > 0) {
    const pipDelta = priceDelta / spec.pipSize;
    const pipValuePerLot = (spec.pipSize / params.markPrice) * spec.contractSize;
    pnlUsd = pipDelta * pipValuePerLot * params.lotSize;
  }

  const rMultiple = riskPrice > 0 ? priceDelta / riskPrice : 0;
  return {
    pnlUsd: Number(pnlUsd.toFixed(2)),
    rMultiple: Number(rMultiple.toFixed(2)),
  };
}

export interface CandleProgressionEvaluation {
  closed: boolean;
  status: PaperTradeStatus;
  outcome: PaperTradeOutcome;
  exitPrice: number | null;
  lastPrice: number;
  lastPriceTimeUnix: number | null;
  highestPriceSeen: number;
  lowestPriceSeen: number;
  ambiguousReason: string | null;
  gapOrSlippageNote: string | null;
}

export function evaluatePaperTradeCandleProgression(params: {
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  candles: Candle[];
  highestPriceSeen: number;
  lowestPriceSeen: number;
  slippagePrice?: number;
  liveQuotePrice?: number | null;
}): CandleProgressionEvaluation {
  const { direction, entryPrice, stopLoss, takeProfit, candles } = params;
  const slip = Math.max(0, params.slippagePrice ?? 0);
  const isBuy = direction === 'BUY';

  let highSeen = params.highestPriceSeen;
  let lowSeen = params.lowestPriceSeen;
  let lastPrice = candles.length ? candles[candles.length - 1].close : params.liveQuotePrice ?? entryPrice;
  let lastPriceTimeUnix = candles.length ? candles[candles.length - 1].time : null;

  for (const bar of candles) {
    if (bar.high > highSeen) highSeen = bar.high;
    if (bar.low < lowSeen) lowSeen = bar.low;
    lastPrice = bar.close;
    lastPriceTimeUnix = bar.time;

    // 1. Gap through Stop-Loss or Take-Profit at bar open
    if (isBuy && bar.open <= stopLoss) {
      const gapExit = Number(Math.max(0.000001, bar.open - slip).toFixed(6));
      return {
        closed: true,
        status: 'CLOSED_LOSS',
        outcome: 'SL_HIT',
        exitPrice: gapExit,
        lastPrice: gapExit,
        lastPriceTimeUnix: bar.time,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: `Gap below Stop-Loss at bar open (${bar.open}); simulated fill with slippage at ${gapExit}.`,
      };
    }
    if (!isBuy && bar.open >= stopLoss) {
      const gapExit = Number((bar.open + slip).toFixed(6));
      return {
        closed: true,
        status: 'CLOSED_LOSS',
        outcome: 'SL_HIT',
        exitPrice: gapExit,
        lastPrice: gapExit,
        lastPriceTimeUnix: bar.time,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: `Gap above Stop-Loss at bar open (${bar.open}); simulated fill with slippage at ${gapExit}.`,
      };
    }
    if (isBuy && bar.open >= takeProfit) {
      const gapExit = Number(Math.max(0.000001, bar.open - slip * 0.5).toFixed(6));
      return {
        closed: true,
        status: 'CLOSED_WIN',
        outcome: 'TP_HIT',
        exitPrice: gapExit,
        lastPrice: gapExit,
        lastPriceTimeUnix: bar.time,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: `Gap above Take-Profit at bar open (${bar.open}); filled at ${gapExit}.`,
      };
    }
    if (!isBuy && bar.open <= takeProfit) {
      const gapExit = Number((bar.open + slip * 0.5).toFixed(6));
      return {
        closed: true,
        status: 'CLOSED_WIN',
        outcome: 'TP_HIT',
        exitPrice: gapExit,
        lastPrice: gapExit,
        lastPriceTimeUnix: bar.time,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: `Gap below Take-Profit at bar open (${bar.open}); filled at ${gapExit}.`,
      };
    }

    // 2. Intra-bar touches (strict ambiguity safety rule: NEVER classify ambiguous candle as a win)
    const hitSl = isBuy ? bar.low <= stopLoss : bar.high >= stopLoss;
    const hitTp = isBuy ? bar.high >= takeProfit : bar.low <= takeProfit;

    if (hitSl && hitTp) {
      return {
        closed: true,
        status: 'CLOSED_AMBIGUOUS',
        outcome: 'AMBIGUOUS',
        exitPrice: entryPrice,
        lastPrice: bar.close,
        lastPriceTimeUnix: bar.time,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: `Single candle [${new Date(bar.time * 1000).toISOString()}] touched both SL (${stopLoss}) and TP (${takeProfit}); intra-bar sequence cannot be determined, so trade is closed AMBIGUOUS (never counted as a win).`,
        gapOrSlippageNote: 'Intra-bar conflict — excluded from wins and settled flat at entry.',
      };
    }

    if (hitSl) {
      const slExit = isBuy ? Number(Math.max(0.000001, stopLoss - slip * 0.5).toFixed(6)) : Number((stopLoss + slip * 0.5).toFixed(6));
      return {
        closed: true,
        status: 'CLOSED_LOSS',
        outcome: 'SL_HIT',
        exitPrice: slExit,
        lastPrice: slExit,
        lastPriceTimeUnix: bar.time,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: slip > 0 ? `Stop-Loss filled with ${slip} simulated exit slippage.` : null,
      };
    }

    if (hitTp) {
      return {
        closed: true,
        status: 'CLOSED_WIN',
        outcome: 'TP_HIT',
        exitPrice: takeProfit,
        lastPrice: takeProfit,
        lastPriceTimeUnix: bar.time,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: null,
      };
    }
  }

  // 3. Real-time latest quote check (if live tick crosses SL or TP before candle closes)
  if (typeof params.liveQuotePrice === 'number' && Number.isFinite(params.liveQuotePrice) && params.liveQuotePrice > 0) {
    const px = params.liveQuotePrice;
    if (px > highSeen) highSeen = px;
    if (px < lowSeen) lowSeen = px;
    lastPrice = px;

    const liveHitSl = isBuy ? px <= stopLoss : px >= stopLoss;
    const liveHitTp = isBuy ? px >= takeProfit : px <= takeProfit;

    if (liveHitSl) {
      const slExit = isBuy ? Number(Math.max(0.000001, px - slip * 0.5).toFixed(6)) : Number((px + slip * 0.5).toFixed(6));
      return {
        closed: true,
        status: 'CLOSED_LOSS',
        outcome: 'SL_HIT',
        exitPrice: slExit,
        lastPrice: slExit,
        lastPriceTimeUnix,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: `Live quote triggered Stop-Loss at ${px}.`,
      };
    }
    if (liveHitTp) {
      return {
        closed: true,
        status: 'CLOSED_WIN',
        outcome: 'TP_HIT',
        exitPrice: takeProfit,
        lastPrice: px,
        lastPriceTimeUnix,
        highestPriceSeen: highSeen,
        lowestPriceSeen: lowSeen,
        ambiguousReason: null,
        gapOrSlippageNote: `Live quote reached Take-Profit at ${px}.`,
      };
    }
  }

  return {
    closed: false,
    status: 'OPEN',
    outcome: 'OPEN',
    exitPrice: null,
    lastPrice,
    lastPriceTimeUnix,
    highestPriceSeen: highSeen,
    lowestPriceSeen: lowSeen,
    ambiguousReason: null,
    gapOrSlippageNote: null,
  };
}

function buildBreakdownRow(key: string, label: string, rows: PaperTradeDTO[]): PaperAccuracyBreakdownRow {
  const winsList = rows.filter((r) => r.status === 'CLOSED_WIN');
  const lossList = rows.filter((r) => r.status === 'CLOSED_LOSS');
  const ambigList = rows.filter((r) => r.status === 'CLOSED_AMBIGUOUS');
  const openList = rows.filter((r) => r.status === 'OPEN');
  const rejectedList = rows.filter((r) => r.status === 'REJECTED');

  const wins = winsList.length;
  const losses = lossList.length;
  const ambiguous = ambigList.length;
  // Open / wait / rejected trades are strictly excluded from completedTrades
  const completedTrades = wins + losses + ambiguous;

  const winRate = completedTrades > 0 ? Number(((wins / completedTrades) * 100).toFixed(1)) : null;
  const lossRate = completedTrades > 0 ? Number(((losses / completedTrades) * 100).toFixed(1)) : null;

  const closedAll = [...winsList, ...lossList, ...ambigList, ...rows.filter((r) => r.status === 'CLOSED_MANUAL')];
  let grossProfitUsd = 0;
  let grossLossUsd = 0;
  let netPnlUsd = 0;
  for (const r of closedAll) {
    const p = r.realizedPnlUsd ?? 0;
    netPnlUsd += p;
    if (p > 0) grossProfitUsd += p;
    else if (p < 0) grossLossUsd += Math.abs(p);
  }

  const profitFactor = grossLossUsd > 0 ? Number((grossProfitUsd / grossLossUsd).toFixed(2)) : null;
  const avgWinUsd = wins > 0 ? Number((winsList.reduce((a, r) => a + (r.realizedPnlUsd ?? 0), 0) / wins).toFixed(2)) : null;
  const avgLossUsd =
    losses > 0 ? Number((lossList.reduce((a, r) => a + Math.abs(r.realizedPnlUsd ?? 0), 0) / losses).toFixed(2)) : null;

  const avgRewardToRisk =
    avgWinUsd !== null && avgLossUsd !== null && avgLossUsd > 0
      ? Number((avgWinUsd / avgLossUsd).toFixed(2))
      : (() => {
          const withPlanned = rows.filter((r) => r.plannedRiskToReward !== null);
          if (!withPlanned.length) return null;
          return Number(
            (withPlanned.reduce((a, r) => a + (r.plannedRiskToReward ?? 0), 0) / withPlanned.length).toFixed(2)
          );
        })();

  const completedWithR = [...winsList, ...lossList, ...ambigList].filter((r) => r.realizedR !== null);
  const expectancyR = completedWithR.length
    ? Number((completedWithR.reduce((a, r) => a + (r.realizedR ?? 0), 0) / completedWithR.length).toFixed(3))
    : null;

  return {
    key,
    label,
    completedTrades,
    wins,
    losses,
    ambiguous,
    openTrades: openList.length,
    rejected: rejectedList.length,
    winRate,
    lossRate,
    profitFactor,
    netPnlUsd: Number(netPnlUsd.toFixed(2)),
    grossProfitUsd: Number(grossProfitUsd.toFixed(2)),
    grossLossUsd: Number(grossLossUsd.toFixed(2)),
    avgWinUsd,
    avgLossUsd,
    avgRewardToRisk,
    expectancyR,
    sufficientSample: completedTrades >= MIN_STRATEGY_SAMPLE,
  };
}

export function computePaperAnalyticsFromRows(params: {
  trades: PaperTradeDTO[];
  startingCapitalUsd: number;
  expiredSignals?: number;
  noTradeSignals?: number;
}): PaperAccuracyAnalyticsDTO {
  const { trades, startingCapitalUsd, expiredSignals = 0, noTradeSignals = 0 } = params;
  const overall = buildBreakdownRow('all', 'All Trades', trades);

  const unrealizedPnlUsd = Number(
    trades
      .filter((t) => t.status === 'OPEN')
      .reduce((acc, t) => acc + (t.unrealizedPnlUsd ?? 0), 0)
      .toFixed(2)
  );

  const completedTrades = overall.completedTrades;
  const expectancyUsd =
    completedTrades > 0 ? Number((overall.netPnlUsd / completedTrades).toFixed(2)) : null;

  const groupBy = (getKey: (t: PaperTradeDTO) => { key: string; label: string }): PaperAccuracyBreakdownRow[] => {
    const map = new Map<string, { label: string; rows: PaperTradeDTO[] }>();
    for (const t of trades) {
      const { key, label } = getKey(t);
      const bucket = map.get(key) ?? { label, rows: [] };
      bucket.rows.push(t);
      map.set(key, bucket);
    }
    return Array.from(map.entries())
      .map(([key, b]) => buildBreakdownRow(key, b.label, b.rows))
      .sort((a, b) => b.completedTrades - a.completedTrades || b.netPnlUsd - a.netPnlUsd);
  };

  const byInstrument = groupBy((t) => ({ key: t.symbol, label: t.symbol }));
  const byTimeframe = groupBy((t) => ({ key: t.timeframe, label: t.timeframe.toUpperCase() }));
  const byStrategy = groupBy((t) => ({ key: t.strategyId, label: t.strategyName || t.strategyId }));
  const byEngine = groupBy((t) => ({ key: t.engineId, label: t.engineId.replace(/_/g, ' ') }));

  const sufficientStrategies = byStrategy.filter((s) => s.completedTrades >= MIN_STRATEGY_SAMPLE);
  const rankScore = (s: PaperAccuracyBreakdownRow) =>
    (s.expectancyR ?? 0) * 100 + (s.profitFactor ?? 1) * 10 + (s.winRate ?? 0) * 0.2;
  const ranked = [...sufficientStrategies].sort((a, b) => rankScore(b) - rankScore(a));

  const hasSufficientComparison = ranked.length >= 2;
  let strategyComparison: PaperStrategyComparison;
  if (hasSufficientComparison) {
    const top = ranked[0];
    const bottom = ranked[ranked.length - 1];
    strategyComparison = {
      minSampleRequired: MIN_STRATEGY_SAMPLE,
      sufficientStrategiesCount: ranked.length,
      hasSufficientComparison: true,
      strongestStrategy: {
        strategyId: top.key,
        strategyName: top.label,
        completedTrades: top.completedTrades,
        winRate: top.winRate,
        profitFactor: top.profitFactor,
        netPnlUsd: top.netPnlUsd,
        expectancyR: top.expectancyR,
      },
      weakestStrategy: {
        strategyId: bottom.key,
        strategyName: bottom.label,
        completedTrades: bottom.completedTrades,
        winRate: bottom.winRate,
        profitFactor: bottom.profitFactor,
        netPnlUsd: bottom.netPnlUsd,
        expectancyR: bottom.expectancyR,
      },
      insufficiencyNote: null,
      strategies: byStrategy,
    };
  } else {
    strategyComparison = {
      minSampleRequired: MIN_STRATEGY_SAMPLE,
      sufficientStrategiesCount: ranked.length,
      hasSufficientComparison: false,
      strongestStrategy: null,
      weakestStrategy: null,
      insufficiencyNote:
        ranked.length === 1
          ? `Only 1 strategy (${ranked[0].label}) has reached ${MIN_STRATEGY_SAMPLE}+ completed trades. At least 2 sufficiently sampled strategies are required before ranking strongest vs weakest.`
          : `Insufficient evidence for reliable strategy ranking: at least ${MIN_STRATEGY_SAMPLE} completed paper trades per strategy across 2+ strategies are required.`,
      strategies: byStrategy,
    };
  }

  return {
    executionMode: PAPER_EXECUTION_MODE,
    startingCapitalUsd,
    virtualEquityUsd: Number((startingCapitalUsd + overall.netPnlUsd + unrealizedPnlUsd).toFixed(2)),
    totalTradesRecorded: trades.length,
    completedTrades,
    wins: overall.wins,
    losses: overall.losses,
    ambiguousCount: overall.ambiguous,
    openTrades: overall.openTrades,
    rejectedTrades: overall.rejected,
    expiredSignals,
    noTradeSignals,
    winRate: overall.winRate,
    lossRate: overall.lossRate,
    profitFactor: overall.profitFactor,
    netSimulatedPnlUsd: overall.netPnlUsd,
    unrealizedPnlUsd,
    grossProfitUsd: overall.grossProfitUsd,
    grossLossUsd: overall.grossLossUsd,
    avgWinUsd: overall.avgWinUsd,
    avgLossUsd: overall.avgLossUsd,
    avgRewardToRisk: overall.avgRewardToRisk,
    expectancyUsd,
    expectancyR: overall.expectancyR,
    byInstrument,
    byTimeframe,
    byStrategy,
    byEngine,
    strategyComparison,
  };
}

// ── Row Mappers ──

function mapConfigRow(row: typeof paperEngineConfig.$inferSelect): PaperEngineConfigDTO {
  return {
    id: row.id,
    enabled: row.enabled,
    pausedByUser: row.pausedByUser,
    virtualStartingCapital: row.virtualStartingCapital,
    positionSizingMode: (row.positionSizingMode as PaperPositionSizingMode) ?? 'risk_percent',
    riskPerTradePct: row.riskPerTradePct,
    fixedLotSize: row.fixedLotSize,
    fixedUsdRisk: row.fixedUsdRisk,
    maxSimultaneousTrades: row.maxSimultaneousTrades,
    supportedInstruments: row.supportedInstruments ?? ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'NAS100', 'BTCUSD'],
    monitoredTimeframes: (row.monitoredTimeframes ?? ['15m', '1h']) as Timeframe[],
    lastTickAt: row.lastTickAt ? row.lastTickAt.toISOString() : null,
    lastFeedStatus: (row.lastFeedStatus as PaperEngineConfigDTO['lastFeedStatus']) ?? 'IDLE',
    lastFeedError: row.lastFeedError ?? null,
    updatedByEmail: row.updatedByEmail ?? null,
    updatedAt: row.updatedAt.toISOString(),
    executionMode: PAPER_EXECUTION_MODE,
  };
}

function mapTradeRow(row: typeof paperTrades.$inferSelect): PaperTradeDTO {
  return {
    id: row.id,
    signalId: row.signalId ?? null,
    batchId: row.batchId,
    dedupKey: row.dedupKey,
    symbol: row.symbol,
    timeframe: row.timeframe,
    engineId: row.engineId,
    strategyId: row.strategyId,
    strategyName: row.strategyName,
    direction: row.direction as 'BUY' | 'SELL',
    tradeDecision: row.tradeDecision,
    status: row.status as PaperTradeStatus,
    outcome: row.outcome as PaperTradeOutcome,
    requestedEntryPrice: row.requestedEntryPrice,
    entryPrice: row.entryPrice,
    stopLoss: row.stopLoss,
    takeProfit: row.takeProfit,
    takeProfit2: row.takeProfit2 ?? null,
    takeProfit3: row.takeProfit3 ?? null,
    currentPrice: row.currentPrice,
    exitPrice: row.exitPrice ?? null,
    lotSize: row.lotSize,
    units: row.units,
    riskAmountUsd: row.riskAmountUsd,
    spreadPipsApplied: row.spreadPipsApplied,
    slippagePipsApplied: row.slippagePipsApplied,
    unrealizedPnlUsd: row.unrealizedPnlUsd,
    realizedPnlUsd: row.realizedPnlUsd ?? null,
    realizedR: row.realizedR ?? null,
    plannedRiskToReward: row.plannedRiskToReward ?? null,
    realizedRiskToReward: row.realizedRiskToReward ?? null,
    highestPriceSeen: row.highestPriceSeen,
    lowestPriceSeen: row.lowestPriceSeen,
    mfeUsd: row.mfeUsd,
    maeUsd: row.maeUsd,
    ambiguousReason: row.ambiguousReason ?? null,
    gapOrSlippageNote: row.gapOrSlippageNote ?? null,
    marketConditions: row.marketConditions ?? {},
    dataProvider: row.dataProvider,
    mappedSymbol: row.mappedSymbol,
    signalTimestamp: row.signalTimestamp.toISOString(),
    openedAt: row.openedAt.toISOString(),
    lastPriceUpdatedAt: row.lastPriceUpdatedAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    durationSeconds: row.durationSeconds ?? null,
    executionMode: PAPER_EXECUTION_MODE,
  };
}

function mapLogRow(row: typeof paperEngineLogs.$inferSelect): PaperEngineLogDTO {
  return {
    id: row.id,
    level: (row.level as PaperEngineLogDTO['level']) ?? 'INFO',
    eventType: row.eventType,
    symbol: row.symbol ?? null,
    timeframe: row.timeframe ?? null,
    tradeId: row.tradeId ?? null,
    signalId: row.signalId ?? null,
    message: row.message,
    details: row.details ?? {},
    createdAt: row.createdAt.toISOString(),
  };
}

// ── Database Services ──

export async function logPaperEvent(entry: {
  level?: 'INFO' | 'WARN' | 'ERROR';
  eventType: string;
  symbol?: string | null;
  timeframe?: string | null;
  tradeId?: number | null;
  signalId?: number | null;
  message: string;
  details?: Record<string, unknown>;
}) {
  if (!isDatabaseConfigured()) return;
  try {
    await db.insert(paperEngineLogs).values({
      level: entry.level ?? 'INFO',
      eventType: entry.eventType,
      symbol: entry.symbol ?? null,
      timeframe: entry.timeframe ?? null,
      tradeId: entry.tradeId ?? null,
      signalId: entry.signalId ?? null,
      message: redactSecrets(entry.message).slice(0, 500),
      details: entry.details ?? {},
    });
  } catch (err) {
    console.error('logPaperEvent failed:', err);
  }
}

export async function getOrInitPaperConfig(): Promise<PaperEngineConfigDTO> {
  if (!isDatabaseConfigured()) {
    return {
      id: 1,
      enabled: false,
      pausedByUser: true,
      virtualStartingCapital: 10000,
      positionSizingMode: 'risk_percent',
      riskPerTradePct: 0.5,
      fixedLotSize: 0.1,
      fixedUsdRisk: 50,
      maxSimultaneousTrades: 5,
      supportedInstruments: ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'NAS100', 'BTCUSD'],
      monitoredTimeframes: ['15m', '1h'],
      lastTickAt: null,
      lastFeedStatus: 'IDLE',
      lastFeedError: 'Database is not configured.',
      updatedByEmail: null,
      updatedAt: new Date().toISOString(),
      executionMode: PAPER_EXECUTION_MODE,
    };
  }
  const rows = await db.select().from(paperEngineConfig).where(eq(paperEngineConfig.id, 1)).limit(1);
  if (rows[0]) return mapConfigRow(rows[0]);

  const inserted = await db
    .insert(paperEngineConfig)
    .values({ id: 1 })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return mapConfigRow(inserted[0]);

  const retry = await db.select().from(paperEngineConfig).where(eq(paperEngineConfig.id, 1)).limit(1);
  return mapConfigRow(retry[0]);
}

export async function updatePaperConfigAdmin(
  patch: Partial<{
    enabled: boolean;
    pausedByUser: boolean;
    virtualStartingCapital: number;
    positionSizingMode: PaperPositionSizingMode;
    riskPerTradePct: number;
    fixedLotSize: number;
    fixedUsdRisk: number;
    maxSimultaneousTrades: number;
    supportedInstruments: string[];
    monitoredTimeframes: Timeframe[];
  }>,
  adminEmail: string
): Promise<PaperEngineConfigDTO> {
  await getOrInitPaperConfig();
  const [updated] = await db
    .update(paperEngineConfig)
    .set({
      ...patch,
      updatedByEmail: adminEmail,
      updatedAt: new Date(),
    })
    .where(eq(paperEngineConfig.id, 1))
    .returning();

  await logPaperEvent({
    level: 'INFO',
    eventType: 'ADMIN_CONFIG_UPDATED',
    message: `Admin ${adminEmail} updated paper trading engine configuration.`,
    details: { patch },
  });

  return mapConfigRow(updated);
}

export async function setPaperTestControls(
  patch: Partial<{
    pausedByUser: boolean;
    supportedInstruments: string[];
    monitoredTimeframes: Timeframe[];
  }>,
  actorLabel: string
): Promise<PaperEngineConfigDTO> {
  await getOrInitPaperConfig();
  const [updated] = await db
    .update(paperEngineConfig)
    .set({
      ...patch,
      updatedAt: new Date(),
    })
    .where(eq(paperEngineConfig.id, 1))
    .returning();

  if (typeof patch.pausedByUser === 'boolean') {
    await logPaperEvent({
      level: 'INFO',
      eventType: patch.pausedByUser ? 'ENGINE_PAUSED' : 'ENGINE_RESUMED',
      message: patch.pausedByUser
        ? `Automated paper trading monitor paused (${actorLabel}).`
        : `Automated paper trading monitor started/resumed (${actorLabel}).`,
    });
  }
  return mapConfigRow(updated);
}

export async function listPaperTrades(filters: {
  symbol?: string;
  timeframe?: string;
  strategyId?: string;
  engineId?: string;
  status?: string;
  outcome?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
} = {}): Promise<PaperTradeDTO[]> {
  if (!isDatabaseConfigured()) return [];
  const conds = [];
  if (filters.symbol && filters.symbol !== 'ALL') conds.push(eq(paperTrades.symbol, filters.symbol.toUpperCase()));
  if (filters.timeframe && filters.timeframe !== 'ALL') conds.push(eq(paperTrades.timeframe, filters.timeframe.toLowerCase()));
  if (filters.strategyId && filters.strategyId !== 'ALL') conds.push(eq(paperTrades.strategyId, filters.strategyId));
  if (filters.engineId && filters.engineId !== 'ALL') conds.push(eq(paperTrades.engineId, filters.engineId));
  if (filters.status && filters.status !== 'ALL') conds.push(eq(paperTrades.status, filters.status.toUpperCase()));
  if (filters.outcome && filters.outcome !== 'ALL') conds.push(eq(paperTrades.outcome, filters.outcome.toUpperCase()));
  if (filters.dateFrom) {
    const df = new Date(filters.dateFrom);
    if (!Number.isNaN(df.getTime())) conds.push(gte(paperTrades.openedAt, df));
  }
  if (filters.dateTo) {
    const dt = new Date(filters.dateTo);
    if (!Number.isNaN(dt.getTime())) conds.push(lte(paperTrades.openedAt, dt));
  }

  const rows = await db
    .select()
    .from(paperTrades)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(paperTrades.openedAt))
    .limit(Math.min(500, Math.max(1, filters.limit ?? 200)));

  return rows.map(mapTradeRow);
}

export async function listPaperEngineLogs(limit = 80): Promise<PaperEngineLogDTO[]> {
  if (!isDatabaseConfigured()) return [];
  const rows = await db
    .select()
    .from(paperEngineLogs)
    .orderBy(desc(paperEngineLogs.createdAt))
    .limit(Math.min(250, Math.max(1, limit)));
  return rows.map(mapLogRow);
}

export async function getPaperAccuracyAnalytics(filters: {
  symbol?: string;
  timeframe?: string;
  strategyId?: string;
  dateFrom?: string;
  dateTo?: string;
} = {}): Promise<PaperAccuracyAnalyticsDTO> {
  const cfg = await getOrInitPaperConfig();
  if (!isDatabaseConfigured()) {
    return computePaperAnalyticsFromRows({
      trades: [],
      startingCapitalUsd: cfg.virtualStartingCapital,
    });
  }

  const [trades, recentSignals] = await Promise.all([
    listPaperTrades({ ...filters, limit: 500 }),
    db.select({ outcome: signals.outcome }).from(signals).orderBy(desc(signals.createdAt)).limit(1000),
  ]);

  const expiredSignals = recentSignals.filter((s) => s.outcome === 'EXPIRED' || s.outcome === 'INVALIDATED').length;
  const noTradeSignals = recentSignals.filter((s) => s.outcome === 'NO_TRADE').length;

  return computePaperAnalyticsFromRows({
    trades,
    startingCapitalUsd: cfg.virtualStartingCapital,
    expiredSignals,
    noTradeSignals,
  });
}

// ── Automated Paper Trade Execution from Generated Signals ──

export interface PaperExecutionAttemptResult {
  executed: boolean;
  reason: string;
  trade: PaperTradeDTO | null;
  duplicatePrevented: boolean;
}

export async function processConsensusSignalForPaperTrading(params: {
  consensus: ConsensusAnalysis;
  consensusSignalId: number | null;
  userUid: string | null;
  liveMarketPrice?: number;
}): Promise<PaperExecutionAttemptResult> {
  const { consensus, consensusSignalId, userUid } = params;
  const sig = consensus.signal;

  if (!isDatabaseConfigured()) {
    return { executed: false, reason: 'Database not configured.', trade: null, duplicatePrevented: false };
  }

  // Rule 1: Never open paper trades on WAIT / NO TRADE signals
  if (sig.direction === 'WAIT' || sig.tradeDecision === 'NO TRADE' || sig.tradeDecision === 'WAIT FOR CONFIRMATION') {
    if (consensusSignalId) {
      await updateSignalPaperMeta(consensusSignalId, {
        outcome: 'NO_TRADE',
        signalStatus: sig.signalState ?? 'WAITING FOR CONFIRMATION',
        rejectionReason: sig.decisionRationale?.noTradeReason ?? sig.reasonForSignal,
      });
    }
    return {
      executed: false,
      reason: 'Signal is non-actionable (WAIT / NO TRADE); no paper position opened.',
      trade: null,
      duplicatePrevented: false,
    };
  }

  const cfg = await getOrInitPaperConfig();
  if (!cfg.enabled) {
    if (consensusSignalId) {
      await updateSignalPaperMeta(consensusSignalId, {
        rejectionReason: 'Paper trading engine disabled by admin.',
      });
    }
    return {
      executed: false,
      reason: 'Paper trading engine is disabled by admin.',
      trade: null,
      duplicatePrevented: false,
    };
  }
  if (cfg.pausedByUser) {
    if (consensusSignalId) {
      await updateSignalPaperMeta(consensusSignalId, {
        rejectionReason: 'Automated paper trading is currently paused.',
      });
    }
    return {
      executed: false,
      reason: 'Automated paper trading monitor is paused.',
      trade: null,
      duplicatePrevented: false,
    };
  }

  if (consensus.riskGuardrailBlocked) {
    const reason = consensus.riskGuardrailReason ?? 'Risk guardrail active.';
    if (consensusSignalId) {
      await updateSignalPaperMeta(consensusSignalId, {
        outcome: 'REJECTED',
        signalStatus: 'SIGNAL INVALIDATED',
        rejectionReason: reason,
      });
    }
    await logPaperEvent({
      level: 'WARN',
      eventType: 'TRADE_REJECTED_GUARDRAIL',
      symbol: sig.asset,
      timeframe: sig.timeframe,
      signalId: consensusSignalId,
      message: reason,
    });
    return { executed: false, reason, trade: null, duplicatePrevented: false };
  }

  if (!consensus.dataFreshness.fresh || sig.signalState === 'SIGNAL EXPIRED' || sig.signalState === 'DATA UNAVAILABLE') {
    const reason = consensus.dataFreshness.warning ?? 'Market data feed is stale or unavailable.';
    if (consensusSignalId) {
      await updateSignalPaperMeta(consensusSignalId, {
        outcome: 'EXPIRED',
        signalStatus: 'SIGNAL EXPIRED',
        rejectionReason: reason,
      });
    }
    return { executed: false, reason, trade: null, duplicatePrevented: false };
  }

  if (sig.entryPrice === null || sig.stopLoss === null || sig.takeProfit1 === null) {
    return {
      executed: false,
      reason: 'Signal missing entry, stop-loss, or take-profit levels.',
      trade: null,
      duplicatePrevented: false,
    };
  }

  const symbol = sig.asset.toUpperCase();
  const timeframe = sig.timeframe;
  const strategyId = sig.strategyId ?? 'meta_consensus_neff';
  const strategyName = sig.strategyName ?? 'TradeMaster Consensus';
  const direction = sig.direction;
  const spec = resolveInstrumentSpec(symbol);
  if (!spec) {
    return { executed: false, reason: `Unsupported instrument ${symbol}.`, trade: null, duplicatePrevented: false };
  }

  const candleEpoch = Math.floor(new Date(sig.dataSource.timestamp).getTime() / 1000);
  const dedupKey = `${symbol}:${timeframe}:${strategyId}:${candleEpoch}:${direction}`;

  // Duplicate execution check 1: identical candle + strategy + direction
  const existingDedup = await db
    .select()
    .from(paperTrades)
    .where(eq(paperTrades.dedupKey, dedupKey))
    .limit(1);
  if (existingDedup[0]) {
    return {
      executed: false,
      reason: 'Duplicate signal for this candle bar; existing paper trade preserved.',
      trade: mapTradeRow(existingDedup[0]),
      duplicatePrevented: true,
    };
  }

  // Duplicate execution check 2: prevent stacking an already OPEN trade in same symbol + direction
  const existingOpenSameDir = await db
    .select()
    .from(paperTrades)
    .where(
      and(
        eq(paperTrades.symbol, symbol),
        eq(paperTrades.direction, direction),
        eq(paperTrades.status, 'OPEN')
      )
    )
    .limit(1);
  if (existingOpenSameDir[0]) {
    const reason = `Duplicate prevented: an OPEN ${direction} paper trade (#${existingOpenSameDir[0].id}) already exists on ${symbol}.`;
    await logPaperEvent({
      level: 'INFO',
      eventType: 'DUPLICATE_PREVENTED',
      symbol,
      timeframe,
      tradeId: existingOpenSameDir[0].id,
      signalId: consensusSignalId,
      message: reason,
    });
    return {
      executed: false,
      reason,
      trade: mapTradeRow(existingOpenSameDir[0]),
      duplicatePrevented: true,
    };
  }

  // Max simultaneous open trades check
  const openRows = await db.select({ id: paperTrades.id }).from(paperTrades).where(eq(paperTrades.status, 'OPEN'));
  if (openRows.length >= cfg.maxSimultaneousTrades) {
    const reason = `Max simultaneous open paper trades reached (${openRows.length}/${cfg.maxSimultaneousTrades}).`;
    if (consensusSignalId) {
      await updateSignalPaperMeta(consensusSignalId, {
        rejectionReason: reason,
      });
    }
    await logPaperEvent({
      level: 'WARN',
      eventType: 'MAX_OPEN_TRADES_REACHED',
      symbol,
      timeframe,
      signalId: consensusSignalId,
      message: reason,
    });
    return { executed: false, reason, trade: null, duplicatePrevented: false };
  }

  // Compute simulated execution price using actual live market price + half spread + slippage
  const baseMarketPrice = params.liveMarketPrice && params.liveMarketPrice > 0 ? params.liveMarketPrice : sig.currentMarketPrice;
  const spreadPips = sig.executionPlan?.estimatedSpreadPips ?? spec.typicalSpreadPips;
  const slippagePips = sig.executionPlan?.estimatedSlippagePips ?? Number((spec.typicalSpreadPips * 0.2).toFixed(2));
  const adversePrice = (spreadPips * 0.5 + slippagePips) * spec.pipSize;
  const simulatedEntry = Number(
    (direction === 'BUY' ? baseMarketPrice + adversePrice : baseMarketPrice - adversePrice).toFixed(spec.decimals)
  );

  // Verify executed price still makes geometric sense relative to SL and TP1
  const validGeometry =
    direction === 'BUY'
      ? simulatedEntry > sig.stopLoss && simulatedEntry < sig.takeProfit1
      : simulatedEntry < sig.stopLoss && simulatedEntry > sig.takeProfit1;

  if (!validGeometry) {
    const reason = `Execution price (${simulatedEntry}) invalidated relative to SL (${sig.stopLoss}) / TP1 (${sig.takeProfit1}).`;
    if (consensusSignalId) {
      await updateSignalPaperMeta(consensusSignalId, {
        outcome: 'INVALIDATED',
        signalStatus: 'SIGNAL INVALIDATED',
        rejectionReason: reason,
      });
    }
    await logPaperEvent({
      level: 'WARN',
      eventType: 'TRADE_REJECTED_GEOMETRY',
      symbol,
      timeframe,
      signalId: consensusSignalId,
      message: reason,
    });
    return { executed: false, reason, trade: null, duplicatePrevented: false };
  }

  // Compute virtual equity & position size
  const closedTrades = await db
    .select({ realizedPnlUsd: paperTrades.realizedPnlUsd })
    .from(paperTrades)
    .where(inArray(paperTrades.status, ['CLOSED_WIN', 'CLOSED_LOSS', 'CLOSED_AMBIGUOUS', 'CLOSED_MANUAL']));
  const realizedTotal = closedTrades.reduce((a, r) => a + (r.realizedPnlUsd ?? 0), 0);
  const currentEquity = Math.max(100, cfg.virtualStartingCapital + realizedTotal);

  let effectiveRiskPct = cfg.riskPerTradePct;
  if (cfg.positionSizingMode === 'fixed_usd') {
    effectiveRiskPct = Math.min(10, Math.max(0.05, (cfg.fixedUsdRisk / currentEquity) * 100));
  }

  const riskCalc = calculateRisk({
    symbol,
    direction,
    accountBalance: currentEquity,
    riskPerTradePct: effectiveRiskPct,
    entryPrice: simulatedEntry,
    stopLoss: sig.stopLoss,
    takeProfit1: sig.takeProfit1,
    leverage: 30,
    maxDailyLossPct: 25,
    dailyLossCurrentPct: 0,
    maxOpenRiskPct: 50,
    consecutiveLossesCurrent: 0,
    maxConsecutiveLosses: 20,
    openPositions: [],
  });

  let lotSize = Math.max(0.01, riskCalc.recommendedLots || 0.01);
  if (cfg.positionSizingMode === 'fixed_lot') {
    lotSize = Math.max(0.01, Number(cfg.fixedLotSize.toFixed(2)));
  }
  const units = Number((lotSize * spec.contractSize).toFixed(4));
  const actualRiskUsd = Number(
    Math.abs(
      computeUsdPnl({
        symbol,
        direction,
        entryPrice: simulatedEntry,
        markPrice: sig.stopLoss,
        stopLoss: sig.stopLoss,
        units,
        lotSize,
      }).pnlUsd
    ).toFixed(2)
  );

  const riskDist = Math.abs(simulatedEntry - sig.stopLoss);
  const rewardDist = Math.abs(sig.takeProfit1 - simulatedEntry);
  const plannedRr = riskDist > 0 ? Number((rewardDist / riskDist).toFixed(2)) : sig.riskToReward;

  const { pnlUsd: initialUnrealized } = computeUsdPnl({
    symbol,
    direction,
    entryPrice: simulatedEntry,
    markPrice: baseMarketPrice,
    stopLoss: sig.stopLoss,
    units,
    lotSize,
  });

  const [inserted] = await db
    .insert(paperTrades)
    .values({
      signalId: consensusSignalId,
      batchId: consensus.batchId,
      dedupKey,
      userUid,
      symbol,
      timeframe,
      engineId: sig.engineId,
      strategyId,
      strategyName,
      direction,
      tradeDecision: sig.tradeDecision ?? `${direction} NOW`,
      status: 'OPEN',
      outcome: 'OPEN',
      requestedEntryPrice: sig.entryPrice,
      entryPrice: simulatedEntry,
      stopLoss: sig.stopLoss,
      takeProfit: sig.takeProfit1,
      takeProfit2: sig.takeProfit2,
      takeProfit3: sig.takeProfit3,
      currentPrice: baseMarketPrice,
      exitPrice: null,
      lotSize,
      units,
      riskAmountUsd: actualRiskUsd,
      spreadPipsApplied: spreadPips,
      slippagePipsApplied: slippagePips,
      unrealizedPnlUsd: initialUnrealized,
      realizedPnlUsd: null,
      realizedR: null,
      plannedRiskToReward: plannedRr,
      realizedRiskToReward: null,
      highestPriceSeen: Math.max(simulatedEntry, baseMarketPrice),
      lowestPriceSeen: Math.min(simulatedEntry, baseMarketPrice),
      mfeUsd: Math.max(0, initialUnrealized),
      maeUsd: Math.max(0, -initialUnrealized),
      ambiguousReason: null,
      gapOrSlippageNote: `Simulated ${PAPER_EXECUTION_MODE} fill at live price ${baseMarketPrice} + ${spreadPips}p spread / ${slippagePips}p slip.`,
      marketConditions: {
        regime: sig.marketRegime,
        detailedRegime: sig.detailedRegime ?? null,
        session: sig.sessionContext?.activeSession ?? null,
        signalStrengthScore: sig.signalStrengthScore,
        effectiveIndependentEngines: consensus.agreement.effectiveIndependentEngines,
      },
      dataProvider: sig.dataSource.provider,
      mappedSymbol: sig.dataSource.mappedSymbol,
      signalTimestamp: new Date(sig.dataSource.timestamp),
      executionMode: PAPER_EXECUTION_MODE,
    })
    .returning();

  if (consensusSignalId) {
    await updateSignalPaperMeta(consensusSignalId, {
      executionPrice: simulatedEntry,
      signalStatus: 'PAPER_POSITION_OPEN',
    });
  }

  await logPaperEvent({
    level: 'INFO',
    eventType: 'TRADE_OPENED',
    symbol,
    timeframe,
    tradeId: inserted.id,
    signalId: consensusSignalId,
    message: `Opened ${PAPER_EXECUTION_MODE} ${direction} #${inserted.id} on ${symbol} (${timeframe}) @ ${simulatedEntry} | SL ${sig.stopLoss} | TP ${sig.takeProfit1} | ${lotSize} lot.`,
    details: { strategyId, spreadPips, slippagePips, riskAmountUsd: actualRiskUsd },
  });

  return {
    executed: true,
    reason: `Simulated ${direction} position #${inserted.id} opened at ${simulatedEntry}.`,
    trade: mapTradeRow(inserted),
    duplicatePrevented: false,
  };
}

// ── Live Feed Refresh & TP/SL/Ambiguity Detection for Open Trades ──

export async function refreshOpenPaperTrades(): Promise<{
  openChecked: number;
  updatedCount: number;
  closedCount: number;
  feedErrors: Array<{ symbol: string; timeframe: string; error: string }>;
  trades: PaperTradeDTO[];
}> {
  if (!isDatabaseConfigured()) {
    return { openChecked: 0, updatedCount: 0, closedCount: 0, feedErrors: [], trades: [] };
  }

  const cfg = await getOrInitPaperConfig();
  const openRows = await db.select().from(paperTrades).where(eq(paperTrades.status, 'OPEN'));

  if (openRows.length === 0) {
    await db
      .update(paperEngineConfig)
      .set({ lastTickAt: new Date(), lastFeedStatus: cfg.lastFeedStatus === 'DISCONNECTED' ? 'IDLE' : cfg.lastFeedStatus })
      .where(eq(paperEngineConfig.id, 1));
    return { openChecked: 0, updatedCount: 0, closedCount: 0, feedErrors: [], trades: [] };
  }

  // Group open trades by symbol+timeframe so each live feed is fetched once
  const pairGroups = new Map<string, Array<typeof paperTrades.$inferSelect>>();
  for (const r of openRows) {
    const key = `${r.symbol}::${r.timeframe}`;
    const list = pairGroups.get(key) ?? [];
    list.push(r);
    pairGroups.set(key, list);
  }

  let updatedCount = 0;
  let closedCount = 0;
  const feedErrors: Array<{ symbol: string; timeframe: string; error: string }> = [];
  const updatedTrades: PaperTradeDTO[] = [];

  for (const [pairKey, rows] of pairGroups.entries()) {
    const [symbol, timeframe] = pairKey.split('::');
    const tf = (TIMEFRAME_MAP[timeframe as Timeframe] ? timeframe : '15m') as Timeframe;
    const spec = resolveInstrumentSpec(symbol);

    try {
      const md = await getMarketData(symbol, tf, 'auto', { bypassCache: true });
      const livePx = md.currentPrice;

      for (const row of rows) {
        const sigEpoch = Math.floor(new Date(row.signalTimestamp).getTime() / 1000);
        const subsequentCandles = md.candles.filter((c) => c.time > sigEpoch);
        const slipPrice = (row.slippagePipsApplied ?? 0) * (spec?.pipSize ?? 0.0001);

        const evalRes = evaluatePaperTradeCandleProgression({
          direction: row.direction as 'BUY' | 'SELL',
          entryPrice: row.entryPrice,
          stopLoss: row.stopLoss,
          takeProfit: row.takeProfit,
          candles: subsequentCandles,
          highestPriceSeen: row.highestPriceSeen,
          lowestPriceSeen: row.lowestPriceSeen,
          slippagePrice: slipPrice,
          liveQuotePrice: livePx,
        });

        const now = new Date();
        const markPx = evalRes.closed && evalRes.exitPrice !== null ? evalRes.exitPrice : evalRes.lastPrice;
        const { pnlUsd, rMultiple } = computeUsdPnl({
          symbol: row.symbol,
          direction: row.direction as 'BUY' | 'SELL',
          entryPrice: row.entryPrice,
          markPrice: markPx,
          stopLoss: row.stopLoss,
          units: row.units,
          lotSize: row.lotSize,
        });

        const { pnlUsd: bestMfe } = computeUsdPnl({
          symbol: row.symbol,
          direction: row.direction as 'BUY' | 'SELL',
          entryPrice: row.entryPrice,
          markPrice: row.direction === 'BUY' ? evalRes.highestPriceSeen : evalRes.lowestPriceSeen,
          stopLoss: row.stopLoss,
          units: row.units,
          lotSize: row.lotSize,
        });
        const { pnlUsd: worstMae } = computeUsdPnl({
          symbol: row.symbol,
          direction: row.direction as 'BUY' | 'SELL',
          entryPrice: row.entryPrice,
          markPrice: row.direction === 'BUY' ? evalRes.lowestPriceSeen : evalRes.highestPriceSeen,
          stopLoss: row.stopLoss,
          units: row.units,
          lotSize: row.lotSize,
        });

        const nextMfeUsd = Number(Math.max(row.mfeUsd, bestMfe, 0).toFixed(2));
        const nextMaeUsd = Number(Math.max(row.maeUsd, -worstMae, 0).toFixed(2));

        if (evalRes.closed && evalRes.exitPrice !== null) {
          const finalPnl = evalRes.status === 'CLOSED_AMBIGUOUS' ? 0 : pnlUsd;
          const finalR = evalRes.status === 'CLOSED_AMBIGUOUS' ? 0 : rMultiple;
          const durationSeconds = Math.max(
            0,
            Math.round((now.getTime() - new Date(row.openedAt).getTime()) / 1000)
          );

          const [saved] = await db
            .update(paperTrades)
            .set({
              status: evalRes.status,
              outcome: evalRes.outcome,
              currentPrice: evalRes.lastPrice,
              exitPrice: evalRes.exitPrice,
              unrealizedPnlUsd: 0,
              realizedPnlUsd: finalPnl,
              realizedR: finalR,
              realizedRiskToReward: finalR > 0 ? finalR : 0,
              highestPriceSeen: evalRes.highestPriceSeen,
              lowestPriceSeen: evalRes.lowestPriceSeen,
              mfeUsd: nextMfeUsd,
              maeUsd: nextMaeUsd,
              ambiguousReason: evalRes.ambiguousReason,
              gapOrSlippageNote: evalRes.gapOrSlippageNote ?? row.gapOrSlippageNote,
              lastPriceUpdatedAt: now,
              closedAt: now,
              durationSeconds,
            })
            .where(eq(paperTrades.id, row.id))
            .returning();

          if (row.signalId) {
            await updateSignalPaperMeta(row.signalId, {
              outcome:
                evalRes.outcome === 'TP_HIT'
                  ? 'TP1_HIT'
                  : evalRes.outcome === 'SL_HIT'
                  ? 'SL_HIT'
                  : 'AMBIGUOUS',
              signalStatus: evalRes.status,
              closedAt: now,
              lastEvaluatedPrice: evalRes.exitPrice,
              lastEvaluatedAt: now,
            });
          }

          await logPaperEvent({
            level: evalRes.status === 'CLOSED_AMBIGUOUS' ? 'WARN' : 'INFO',
            eventType: evalRes.status === 'CLOSED_AMBIGUOUS' ? 'TRADE_CLOSED_AMBIGUOUS' : 'TRADE_CLOSED',
            symbol: row.symbol,
            timeframe: row.timeframe,
            tradeId: row.id,
            signalId: row.signalId,
            message: `Paper trade #${row.id} (${row.symbol} ${row.direction}) closed as ${evalRes.status} (${evalRes.outcome}) @ ${evalRes.exitPrice} | P&L $${finalPnl} (${finalR}R).`,
            details: { ambiguousReason: evalRes.ambiguousReason, gapOrSlippageNote: evalRes.gapOrSlippageNote },
          });

          closedCount++;
          updatedCount++;
          if (saved) updatedTrades.push(mapTradeRow(saved));
        } else {
          const [saved] = await db
            .update(paperTrades)
            .set({
              currentPrice: evalRes.lastPrice,
              unrealizedPnlUsd: pnlUsd,
              highestPriceSeen: evalRes.highestPriceSeen,
              lowestPriceSeen: evalRes.lowestPriceSeen,
              mfeUsd: nextMfeUsd,
              maeUsd: nextMaeUsd,
              lastPriceUpdatedAt: now,
            })
            .where(eq(paperTrades.id, row.id))
            .returning();

          updatedCount++;
          if (saved) updatedTrades.push(mapTradeRow(saved));
        }
      }
    } catch (err) {
      const msg =
        err instanceof MarketDataUnavailableError
          ? err.message
          : redactSecrets((err as Error).message || 'Live feed unavailable');
      feedErrors.push({ symbol, timeframe, error: msg });
    }
  }

  const now = new Date();
  if (feedErrors.length > 0 && feedErrors.length === pairGroups.size) {
    await db
      .update(paperEngineConfig)
      .set({
        lastTickAt: now,
        lastFeedStatus: 'DISCONNECTED',
        lastFeedError: feedErrors.map((f) => `${f.symbol}: ${f.error}`).join(' | ').slice(0, 400),
      })
      .where(eq(paperEngineConfig.id, 1));
    if (cfg.lastFeedStatus !== 'DISCONNECTED') {
      await logPaperEvent({
        level: 'ERROR',
        eventType: 'FEED_DISCONNECTED',
        message: `Live feed unavailable for open paper positions: ${feedErrors[0].error}`,
        details: { feedErrors },
      });
    }
  } else if (feedErrors.length > 0) {
    await db
      .update(paperEngineConfig)
      .set({
        lastTickAt: now,
        lastFeedStatus: 'DEGRADED',
        lastFeedError: feedErrors.map((f) => `${f.symbol}: ${f.error}`).join(' | ').slice(0, 400),
      })
      .where(eq(paperEngineConfig.id, 1));
  } else {
    await db
      .update(paperEngineConfig)
      .set({
        lastTickAt: now,
        lastFeedStatus: 'CONNECTED',
        lastFeedError: null,
      })
      .where(eq(paperEngineConfig.id, 1));
    if (cfg.lastFeedStatus === 'DISCONNECTED') {
      await logPaperEvent({
        level: 'INFO',
        eventType: 'FEED_RECONNECTED',
        message: 'Live market feed connection restored; open paper positions updated.',
      });
    }
  }

  return {
    openChecked: openRows.length,
    updatedCount,
    closedCount,
    feedErrors,
    trades: updatedTrades,
  };
}

export async function manualClosePaperTrade(tradeId: number, actorEmail: string | null): Promise<PaperTradeDTO> {
  if (!isDatabaseConfigured()) throw new Error('Database not configured.');
  const rows = await db.select().from(paperTrades).where(eq(paperTrades.id, tradeId)).limit(1);
  const row = rows[0];
  if (!row) throw new Error(`Paper trade #${tradeId} not found.`);
  if (row.status !== 'OPEN') throw new Error(`Paper trade #${tradeId} is already closed (${row.status}).`);

  let markPx = row.currentPrice;
  let note = `Manually closed in paper simulator (${actorEmail ?? 'user'}) at last live quote ${markPx}.`;
  try {
    const md = await getMarketData(row.symbol, row.timeframe as Timeframe, 'auto', { bypassCache: true });
    markPx = md.currentPrice;
    note = `Manually closed in paper simulator (${actorEmail ?? 'user'}) at live market price ${markPx}.`;
  } catch {
    note = `Manually closed in paper simulator (${actorEmail ?? 'user'}) using last verified price ${markPx} (live feed unavailable).`;
  }

  const { pnlUsd, rMultiple } = computeUsdPnl({
    symbol: row.symbol,
    direction: row.direction as 'BUY' | 'SELL',
    entryPrice: row.entryPrice,
    markPrice: markPx,
    stopLoss: row.stopLoss,
    units: row.units,
    lotSize: row.lotSize,
  });

  const now = new Date();
  const durationSeconds = Math.max(0, Math.round((now.getTime() - new Date(row.openedAt).getTime()) / 1000));
  const [updated] = await db
    .update(paperTrades)
    .set({
      status: 'CLOSED_MANUAL',
      outcome: 'MANUAL_CLOSE',
      currentPrice: markPx,
      exitPrice: markPx,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: pnlUsd,
      realizedR: rMultiple,
      realizedRiskToReward: rMultiple > 0 ? rMultiple : 0,
      gapOrSlippageNote: note,
      lastPriceUpdatedAt: now,
      closedAt: now,
      durationSeconds,
    })
    .where(eq(paperTrades.id, tradeId))
    .returning();

  if (row.signalId) {
    await updateSignalPaperMeta(row.signalId, {
      signalStatus: 'CLOSED_MANUAL',
      closedAt: now,
      lastEvaluatedPrice: markPx,
      lastEvaluatedAt: now,
    });
  }

  await logPaperEvent({
    level: 'INFO',
    eventType: 'TRADE_CLOSED_MANUAL',
    symbol: row.symbol,
    timeframe: row.timeframe,
    tradeId: row.id,
    signalId: row.signalId,
    message: `Paper trade #${row.id} manually closed @ ${markPx} | Simulated P&L $${pnlUsd} (${rMultiple}R).`,
  });

  return mapTradeRow(updated);
}

// ── Automated Market Scan Cycle ──

export async function scanSupportedMarketsTick(params: {
  symbols?: string[];
  timeframes?: Timeframe[];
  userUid?: string | null;
  forceEvenIfPaused?: boolean;
} = {}): Promise<{
  scannedPairs: number;
  signalsRecorded: number;
  tradesOpened: number;
  openRefreshed: number;
  tradesClosed: number;
  errors: Array<{ symbol: string; timeframe: string; error: string }>;
  openedTrades: PaperTradeDTO[];
}> {
  const cfg = await getOrInitPaperConfig();
  if (!cfg.enabled) {
    return { scannedPairs: 0, signalsRecorded: 0, tradesOpened: 0, openRefreshed: 0, tradesClosed: 0, errors: [], openedTrades: [] };
  }
  if (cfg.pausedByUser && !params.forceEvenIfPaused) {
    const refreshOnly = await refreshOpenPaperTrades();
    return {
      scannedPairs: 0,
      signalsRecorded: 0,
      tradesOpened: 0,
      openRefreshed: refreshOnly.updatedCount,
      tradesClosed: refreshOnly.closedCount,
      errors: refreshOnly.feedErrors,
      openedTrades: [],
    };
  }

  const targetSymbols = (params.symbols?.length ? params.symbols : cfg.supportedInstruments)
    .map((s) => resolveInstrumentSpec(s)?.symbol)
    .filter((s): s is string => Boolean(s))
    .slice(0, 6);

  const targetTimeframes = (params.timeframes?.length ? params.timeframes : cfg.monitoredTimeframes)
    .filter((tf): tf is Timeframe => Boolean(TIMEFRAME_MAP[tf]))
    .slice(0, 3);

  let scannedPairs = 0;
  let signalsRecorded = 0;
  let tradesOpened = 0;
  const errors: Array<{ symbol: string; timeframe: string; error: string }> = [];
  const openedTrades: PaperTradeDTO[] = [];

  for (const sym of targetSymbols) {
    for (const tf of targetTimeframes) {
      scannedPairs++;
      try {
        const md = await getMarketData(sym, tf, 'auto', { bypassCache: true });
        if (md.candles.length < 30) {
          errors.push({ symbol: sym, timeframe: tf, error: `Insufficient candles (${md.candles.length} < 30).` });
          continue;
        }
        const htf = TIMEFRAME_MAP[tf].htf;
        let htfSnap = null;
        if (htf) {
          try {
            const htfMd = await getMarketData(sym, htf, 'auto', { bypassCache: false });
            if (htfMd.candles.length >= 30) htfSnap = await computeQuantSnapshot(htfMd.candles, false);
          } catch {
            htfSnap = null;
          }
        }
        const [snap, calibration] = await Promise.all([
          computeQuantSnapshot(md.candles, true),
          loadCalibrationForPair(sym, tf),
        ]);
        const consensus = runConsensusEngine({
          symbol: sym,
          timeframe: tf,
          meta: md.meta,
          snap,
          htfTimeframe: htf,
          htfSnap,
          calibrationByEngine: calibration,
        });

        const saved = await saveImmutableSignalBatch({
          userUid: params.userUid ?? null,
          consensus,
          sourceType: 'live_ohlc',
        });
        signalsRecorded += saved.duplicateSkipped ? 0 : saved.ids.length;

        const execRes = await processConsensusSignalForPaperTrading({
          consensus,
          consensusSignalId: saved.consensusSignalId,
          userUid: params.userUid ?? null,
          liveMarketPrice: md.currentPrice,
        });
        if (execRes.executed && execRes.trade) {
          tradesOpened++;
          openedTrades.push(execRes.trade);
        }
      } catch (err) {
        const msg = redactSecrets((err as Error).message || 'Market scan failed.');
        errors.push({ symbol: sym, timeframe: tf, error: msg });
      }
    }
  }

  const refreshed = await refreshOpenPaperTrades();

  await logPaperEvent({
    level: errors.length > 0 ? 'WARN' : 'INFO',
    eventType: 'MARKET_SCAN_COMPLETE',
    message: `Paper scan completed across ${scannedPairs} pair/TF combinations: ${signalsRecorded} signal rows saved, ${tradesOpened} trades opened, ${refreshed.closedCount} closed.`,
    details: { scannedPairs, signalsRecorded, tradesOpened, closedCount: refreshed.closedCount, errorCount: errors.length },
  });

  return {
    scannedPairs,
    signalsRecorded,
    tradesOpened,
    openRefreshed: refreshed.updatedCount,
    tradesClosed: refreshed.closedCount,
    errors: [...errors, ...refreshed.feedErrors],
    openedTrades,
  };
}

let monitorTimer: ReturnType<typeof setInterval> | null = null;
let monitorBusy = false;

export function startPaperMonitorLoop(intervalMs = 35_000) {
  if (monitorTimer) return;
  monitorTimer = setInterval(async () => {
    if (monitorBusy || !isDatabaseConfigured()) return;
    monitorBusy = true;
    try {
      const cfg = await getOrInitPaperConfig();
      if (!cfg.enabled || cfg.pausedByUser) return;
      await refreshOpenPaperTrades();
    } catch (err) {
      console.error('Paper monitor tick warning:', (err as Error).message);
    } finally {
      monitorBusy = false;
    }
  }, intervalMs);
}

export function listAllSupportedInstrumentSymbols(): string[] {
  return INSTRUMENTS.map((i) => i.symbol);
}
