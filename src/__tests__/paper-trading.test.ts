import assert from 'node:assert/strict';
import 'dotenv/config';
import { eq, inArray } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { paperEngineLogs, paperTrades, signals } from '../db/schema.ts';
import {
  computePaperAnalyticsFromRows,
  computeUsdPnl,
  evaluatePaperTradeCandleProgression,
  MIN_STRATEGY_SAMPLE,
  PAPER_EXECUTION_MODE,
  paperTradesToCsv,
  processConsensusSignalForPaperTrading,
  sanitizeCsvCell,
} from '../server/paperTrading.ts';
import { saveImmutableSignalBatch } from '../server/dbRepo.ts';
import type { ConsensusAnalysis, PaperTradeDTO, StructuredSignal } from '../shared/types.ts';

function makeMockTrade(overrides: Partial<PaperTradeDTO> = {}): PaperTradeDTO {
  const nowIso = new Date().toISOString();
  return {
    id: 1,
    signalId: 100,
    batchId: 'test-batch',
    dedupKey: 'XAUUSD:15m:strat_a:1700000000:BUY',
    symbol: 'XAUUSD',
    timeframe: '15m',
    engineId: 'gold_hunterz',
    strategyId: 'strat_a',
    strategyName: 'Strategy A',
    direction: 'BUY',
    tradeDecision: 'BUY NOW',
    status: 'CLOSED_WIN',
    outcome: 'TP_HIT',
    requestedEntryPrice: 2650,
    entryPrice: 2650.2,
    stopLoss: 2640,
    takeProfit: 2665.5,
    takeProfit2: 2675,
    takeProfit3: 2685,
    currentPrice: 2665.5,
    exitPrice: 2665.5,
    lotSize: 0.1,
    units: 10,
    riskAmountUsd: 102,
    spreadPipsApplied: 2,
    slippagePipsApplied: 0.5,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: 153,
    realizedR: 1.5,
    plannedRiskToReward: 1.5,
    realizedRiskToReward: 1.5,
    highestPriceSeen: 2666,
    lowestPriceSeen: 2648,
    mfeUsd: 158,
    maeUsd: 22,
    ambiguousReason: null,
    gapOrSlippageNote: null,
    marketConditions: {},
    dataProvider: 'Yahoo Finance',
    mappedSymbol: 'GC=F',
    signalTimestamp: nowIso,
    openedAt: nowIso,
    lastPriceUpdatedAt: nowIso,
    closedAt: nowIso,
    durationSeconds: 900,
    executionMode: PAPER_EXECUTION_MODE,
    ...overrides,
  };
}

function makeMockStructuredSignal(overrides: Partial<StructuredSignal> = {}): StructuredSignal {
  const nowIso = new Date().toISOString();
  return {
    engineId: 'consensus',
    engineName: 'TradeMaster Consensus Engine',
    methodology: 'Test consensus',
    asset: 'XAUUSD',
    direction: 'BUY',
    tradeDecision: 'BUY NOW',
    strategyId: 'test_e2e_strategy',
    strategyName: 'E2E Test Strategy',
    signalType: 'MARKET ENTRY',
    timeframe: '15m',
    timeframeLabel: '15 Minutes',
    currentMarketPrice: 2650,
    entryPrice: 2650,
    entryZone: { low: 2649, high: 2651 },
    stopLoss: 2640,
    takeProfit1: 2665,
    takeProfit2: 2675,
    takeProfit3: 2685,
    riskToReward: 1.5,
    directionalProbability: null,
    probabilityCalibration: {
      calibrated: false,
      sampleSize: 0,
      brierScore: null,
      method: 'Uncalibrated',
      note: 'No invented confidence',
    },
    signalStrengthScore: 68,
    marketStructure: 'BULLISH',
    liquidityAnalysis: 'SSL swept',
    momentum: 'Bullish',
    multiTimeframeConfirmation: {
      higherTimeframe: '1h',
      htfTrend: 'BULLISH',
      aligned: true,
      summary: 'Aligned',
    },
    signalInvalidation: 'Close below 2640',
    dataSource: {
      provider: 'Test Feed',
      mappedSymbol: 'XAUUSD',
      timestamp: nowIso,
      timezone: 'UTC',
      delaySeconds: 0,
      isProxy: false,
      disclaimer: 'Test only',
    },
    signalExpiration: nowIso,
    reasonForSignal: 'Test breakout + retest confirmed',
    marketRegime: 'TRENDING_BULL',
    signalState: 'ENTER NOW',
    executionPlan: {
      theoreticalChartEntry: 2650,
      estimatedSpreadPrice: 0.2,
      estimatedSpreadPips: 2.0,
      estimatedSlippagePrice: 0.05,
      estimatedSlippagePips: 0.5,
      executableBrokerEntry: 2650.15,
      effectiveRiskAfterCosts: 10.2,
      netRiskToRewardTp1: 1.45,
      netRiskToRewardTp2: 2.4,
      quoteCurrency: 'USD',
      executionConditionsNote: 'Test execution plan',
    },
    ...overrides,
  };
}

function makeMockConsensus(sig: StructuredSignal, batchId: string): ConsensusAnalysis {
  return {
    batchId,
    verdict: sig.direction === 'WAIT' ? 'WAIT' : 'BUY',
    signal: sig,
    engines: [],
    agreement: {
      buyCount: sig.direction === 'BUY' ? 5 : 0,
      sellCount: 0,
      waitCount: sig.direction === 'WAIT' ? 6 : 1,
      totalEngines: 6,
      rawAgreementRatio: sig.direction === 'BUY' ? 0.833 : 0,
      effectiveIndependentEngines: sig.direction === 'BUY' ? 2.4 : 0,
      effectiveAgreementDirection: sig.direction,
      correlationNote: 'Test',
    },
    correlationMatrix: {
      engineIds: ['minute_fx', 'signals_trading', 'gold_hunterz', 'chart_views', 'trenaly', 'trade_eyes'],
      labels: ['MFX', 'ST', 'GHZ', 'CV', 'TRN', 'TE'],
      values: Array.from({ length: 6 }, () => Array(6).fill(0)),
    },
    dispersion: {
      entrySpreadAbs: 0.5,
      entrySpreadAtr: 0.1,
      stopLossQuality: 'SOLID',
      tpFeasibilityNote: 'Solid',
    },
    dataFreshness: {
      fresh: true,
      ageSeconds: 5,
      warning: null,
    },
    historicalWeightingNote: 'Neutral test weights',
  };
}

async function runTests() {
  console.log('Running Paper Trading & Accuracy Engine verification suite...');

  // 1. Ambiguous single-candle rule (BOTH SL and TP touched -> CLOSED_AMBIGUOUS, NEVER win)
  const ambigEval = evaluatePaperTradeCandleProgression({
    direction: 'BUY',
    entryPrice: 2650,
    stopLoss: 2640,
    takeProfit: 2665,
    candles: [{ time: 1700000900, open: 2651, high: 2668, low: 2638, close: 2660, volume: 100 }],
    highestPriceSeen: 2650,
    lowestPriceSeen: 2650,
  });
  assert.equal(ambigEval.closed, true);
  assert.equal(ambigEval.status, 'CLOSED_AMBIGUOUS');
  assert.equal(ambigEval.outcome, 'AMBIGUOUS');
  assert.ok(ambigEval.ambiguousReason?.includes('never counted as a win'));

  // 2. Market gap through Stop-Loss at bar open
  const gapEval = evaluatePaperTradeCandleProgression({
    direction: 'BUY',
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.11,
    candles: [{ time: 1700000900, open: 1.093, high: 1.096, low: 1.092, close: 1.094, volume: 100 }],
    highestPriceSeen: 1.1,
    lowestPriceSeen: 1.1,
    slippagePrice: 0.0002,
  });
  assert.equal(gapEval.closed, true);
  assert.equal(gapEval.status, 'CLOSED_LOSS');
  assert.equal(gapEval.outcome, 'SL_HIT');
  assert.ok((gapEval.exitPrice ?? 999) < 1.093);
  assert.ok(gapEval.gapOrSlippageNote?.includes('Gap below Stop-Loss'));

  // 3. Clean TP win & USD P&L math
  const tpEval = evaluatePaperTradeCandleProgression({
    direction: 'SELL',
    entryPrice: 1.25,
    stopLoss: 1.255,
    takeProfit: 1.24,
    candles: [{ time: 1700000900, open: 1.249, high: 1.252, low: 1.239, close: 1.241, volume: 50 }],
    highestPriceSeen: 1.25,
    lowestPriceSeen: 1.25,
  });
  assert.equal(tpEval.closed, true);
  assert.equal(tpEval.status, 'CLOSED_WIN');
  assert.equal(tpEval.outcome, 'TP_HIT');
  assert.equal(tpEval.exitPrice, 1.24);

  const pnlCheck = computeUsdPnl({
    symbol: 'EURUSD',
    direction: 'SELL',
    entryPrice: 1.25,
    markPrice: 1.24,
    stopLoss: 1.255,
    units: 10000,
    lotSize: 0.1,
  });
  assert.equal(pnlCheck.pnlUsd, 100);
  assert.equal(pnlCheck.rMultiple, 2);

  // 4. Analytics math: winRate = wins / completedTrades * 100 (excluding open; counting ambiguous in completedTrades)
  const sampleTrades: PaperTradeDTO[] = [
    makeMockTrade({ id: 1, status: 'CLOSED_WIN', outcome: 'TP_HIT', realizedPnlUsd: 150, realizedR: 1.5, strategyId: 's1', strategyName: 'Strat 1' }),
    makeMockTrade({ id: 2, status: 'CLOSED_WIN', outcome: 'TP_HIT', realizedPnlUsd: 150, realizedR: 1.5, strategyId: 's1', strategyName: 'Strat 1' }),
    makeMockTrade({ id: 3, status: 'CLOSED_LOSS', outcome: 'SL_HIT', realizedPnlUsd: -100, realizedR: -1.0, strategyId: 's1', strategyName: 'Strat 1' }),
    makeMockTrade({ id: 4, status: 'CLOSED_AMBIGUOUS', outcome: 'AMBIGUOUS', realizedPnlUsd: 0, realizedR: 0, strategyId: 's1', strategyName: 'Strat 1' }),
    makeMockTrade({ id: 5, status: 'OPEN', outcome: 'OPEN', realizedPnlUsd: null, unrealizedPnlUsd: 40, strategyId: 's1', strategyName: 'Strat 1' }),
  ];
  const smallAnalytics = computePaperAnalyticsFromRows({
    trades: sampleTrades,
    startingCapitalUsd: 10000,
    noTradeSignals: 3,
    expiredSignals: 1,
  });
  assert.equal(smallAnalytics.completedTrades, 4); // 2 wins + 1 loss + 1 ambiguous (OPEN excluded!)
  assert.equal(smallAnalytics.wins, 2);
  assert.equal(smallAnalytics.losses, 1);
  assert.equal(smallAnalytics.ambiguousCount, 1);
  assert.equal(smallAnalytics.openTrades, 1);
  assert.equal(smallAnalytics.winRate, 50.0); // 2 / 4 * 100 = 50% (ambiguous NOT counted as win!)
  assert.equal(smallAnalytics.lossRate, 25.0);
  assert.equal(smallAnalytics.profitFactor, 3.0); // 300 / 100
  assert.equal(smallAnalytics.netSimulatedPnlUsd, 200);
  assert.equal(smallAnalytics.virtualEquityUsd, 10240); // 10000 + 200 + 40
  assert.equal(smallAnalytics.strategyComparison.hasSufficientComparison, false);
  assert.equal(smallAnalytics.strategyComparison.strongestStrategy, null);
  assert.equal(smallAnalytics.strategyComparison.weakestStrategy, null);

  // 5. Strategy Comparison sufficiency gate (>= 10 completed trades across 2+ strategies)
  const manyTrades: PaperTradeDTO[] = [];
  for (let i = 0; i < MIN_STRATEGY_SAMPLE; i++) {
    manyTrades.push(
      makeMockTrade({
        id: 10 + i,
        strategyId: 'alpha',
        strategyName: 'Alpha Strategy',
        status: i < 7 ? 'CLOSED_WIN' : 'CLOSED_LOSS',
        outcome: i < 7 ? 'TP_HIT' : 'SL_HIT',
        realizedPnlUsd: i < 7 ? 150 : -100,
        realizedR: i < 7 ? 1.5 : -1.0,
      })
    );
    manyTrades.push(
      makeMockTrade({
        id: 50 + i,
        strategyId: 'beta',
        strategyName: 'Beta Strategy',
        status: i < 3 ? 'CLOSED_WIN' : 'CLOSED_LOSS',
        outcome: i < 3 ? 'TP_HIT' : 'SL_HIT',
        realizedPnlUsd: i < 3 ? 120 : -100,
        realizedR: i < 3 ? 1.2 : -1.0,
      })
    );
  }
  const compAnalytics = computePaperAnalyticsFromRows({
    trades: manyTrades,
    startingCapitalUsd: 10000,
  });
  assert.equal(compAnalytics.strategyComparison.hasSufficientComparison, true);
  assert.equal(compAnalytics.strategyComparison.strongestStrategy?.strategyId, 'alpha');
  assert.equal(compAnalytics.strategyComparison.weakestStrategy?.strategyId, 'beta');

  // 6. CSV formula injection sanitization
  assert.equal(sanitizeCsvCell('=CMD|calc'), "'=CMD|calc");
  assert.equal(sanitizeCsvCell(-42.5), '-42.5');
  const csv = paperTradesToCsv([makeMockTrade({ strategyName: '=HYPERLINK("bad")' })]);
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes('PAPER_SIMULATION_ONLY'));

  // 7. Full PostgreSQL E2E persistence validation (cleaned up afterward)
  if (isDatabaseConfigured()) {
    const createdSignalIds: number[] = [];
    const createdTradeIds: number[] = [];
    const testBatchPrefix = `e2e-paper-${Date.now()}`;

    try {
      // A) NO TRADE signal must record in signals, and NEVER open a paper trade
      const noTradeSig = makeMockStructuredSignal({
        direction: 'WAIT',
        tradeDecision: 'NO TRADE',
        signalType: 'NONE',
        entryPrice: null,
        entryZone: null,
        stopLoss: null,
        takeProfit1: null,
        takeProfit2: null,
        takeProfit3: null,
        riskToReward: null,
        signalStrengthScore: 5,
        signalState: 'WAITING FOR CONFIRMATION',
        decisionRationale: {
          whySelected: 'E2E test NO TRADE condition',
          retestZoneNote: null,
          requiredConfirmation: null,
          noTradeReason: 'E2E test: low ADX',
        },
      });
      const savedNoTrade = await saveImmutableSignalBatch({
        userUid: null,
        consensus: makeMockConsensus(noTradeSig, `${testBatchPrefix}-notrade`),
        sourceType: 'live_ohlc',
      });
      createdSignalIds.push(...savedNoTrade.ids);
      assert.ok(savedNoTrade.consensusSignalId !== null);

      const noTradeExec = await processConsensusSignalForPaperTrading({
        consensus: makeMockConsensus(noTradeSig, `${testBatchPrefix}-notrade`),
        consensusSignalId: savedNoTrade.consensusSignalId,
        userUid: null,
      });
      assert.equal(noTradeExec.executed, false);
      assert.equal(noTradeExec.trade, null);

      // Verify NO TRADE persisted with confidenceScore=null (never invented!)
      const [persistedNoTrade] = await db
        .select()
        .from(signals)
        .where(eq(signals.id, savedNoTrade.consensusSignalId!));
      assert.equal(persistedNoTrade.outcome, 'NO_TRADE');
      assert.equal(persistedNoTrade.confidenceScore, null);

      // B) Valid actionable signal records & opens simulated paper trade (and prevents duplicate)
      const uniqueTs = new Date(Date.now() - 120_000).toISOString();
      const validSig = makeMockStructuredSignal({
        symbol: 'XAGUSD',
        asset: 'XAGUSD',
        timeframe: '30m',
        currentMarketPrice: 30.5,
        entryPrice: 30.5,
        stopLoss: 30.0,
        takeProfit1: 31.25,
        takeProfit2: 31.75,
        takeProfit3: 32.25,
        dataSource: {
          provider: 'Test E2E Feed',
          mappedSymbol: 'SI=F',
          timestamp: uniqueTs,
          timezone: 'UTC',
          delaySeconds: 0,
          isProxy: false,
          disclaimer: 'Test E2E',
        },
      } as Partial<StructuredSignal>);

      const validConsensus = makeMockConsensus(validSig, `${testBatchPrefix}-valid`);
      const savedValid = await saveImmutableSignalBatch({
        userUid: null,
        consensus: validConsensus,
        sourceType: 'live_ohlc',
      });
      createdSignalIds.push(...savedValid.ids);
      assert.ok(savedValid.consensusSignalId !== null);

      const firstExec = await processConsensusSignalForPaperTrading({
        consensus: validConsensus,
        consensusSignalId: savedValid.consensusSignalId,
        userUid: null,
        liveMarketPrice: 30.5,
      });
      assert.equal(firstExec.executed, true);
      assert.ok(firstExec.trade !== null);
      assert.equal(firstExec.trade!.executionMode, 'PAPER_SIMULATION_ONLY');
      createdTradeIds.push(firstExec.trade!.id);

      // Duplicate execution check on repeated signal
      const dupExec = await processConsensusSignalForPaperTrading({
        consensus: validConsensus,
        consensusSignalId: savedValid.consensusSignalId,
        userUid: null,
        liveMarketPrice: 30.5,
      });
      assert.equal(dupExec.executed, false);
      assert.equal(dupExec.duplicatePrevented, true);

      // Verify DB persistence across fresh query
      const [dbTrade] = await db
        .select()
        .from(paperTrades)
        .where(eq(paperTrades.id, firstExec.trade!.id));
      assert.equal(dbTrade.status, 'OPEN');
      assert.equal(dbTrade.executionMode, 'PAPER_SIMULATION_ONLY');
      console.log('✓ PostgreSQL E2E paper trade recording & deduplication verified.');
    } finally {
      // Clean up synthetic test records cleanly
      if (createdTradeIds.length) {
        await db.delete(paperEngineLogs).where(inArray(paperEngineLogs.tradeId, createdTradeIds));
        await db.delete(paperTrades).where(inArray(paperTrades.id, createdTradeIds));
      }
      if (createdSignalIds.length) {
        await db.delete(paperEngineLogs).where(inArray(paperEngineLogs.signalId, createdSignalIds));
        await db.delete(signals).where(inArray(signals.id, createdSignalIds));
      }
    }
  } else {
    console.log('Skipping DB integration block (DATABASE_URL not configured in test env).');
  }

  console.log('ALL PAPER TRADING & ACCURACY TESTS PASSED ✓');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Paper trading test failure:', err);
  process.exit(1);
});
