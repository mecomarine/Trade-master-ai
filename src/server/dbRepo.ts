import { and, desc, eq, gte, lte, ne } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  auditLogs,
  backtestRuns,
  chartAnalyses,
  notificationLogs,
  notificationRules,
  riskProfiles,
  signalAuditEvents,
  signals,
  strategyLabRuns,
  users,
  watchlistItems,
} from '../db/schema.ts';
import type { ConsensusAnalysis, EngineId, StructuredSignal, Timeframe } from '../shared/types.ts';
import type { BacktestResult } from './backtest.ts';
import type { CalibrationLookup } from './engines.ts';

function assertDb() {
  if (!isDatabaseConfigured()) {
    throw new Error('Database environment is not initialized.');
  }
}

export async function loadCalibrationForPair(
  symbol: string,
  timeframe: Timeframe
): Promise<Partial<Record<EngineId, CalibrationLookup>>> {
  if (!isDatabaseConfigured()) return {};
  try {
    const rows = await db
      .select()
      .from(backtestRuns)
      .where(and(eq(backtestRuns.symbol, symbol), eq(backtestRuns.timeframe, timeframe)))
      .orderBy(desc(backtestRuns.createdAt))
      .limit(24);

    const out: Partial<Record<EngineId, CalibrationLookup>> = {};
    for (const r of rows) {
      const eid = r.engineId as EngineId;
      if (out[eid]) continue;
      if (r.oosTotalTrades > 0) {
        out[eid] = {
          sampleSize: r.oosTotalTrades,
          winRate: r.oosWinRate,
          brierScore: null,
          profitFactor: r.oosProfitFactor,
          sourceLabel: `Backtest #${r.id} OOS (${r.startTimestamp.slice(0, 10)} → ${r.endTimestamp.slice(0, 10)})`,
        };
      }
    }
    return out;
  } catch (err) {
    console.error('loadCalibrationForPair failed:', err);
    return {};
  }
}

export async function saveImmutableSignalBatch(params: {
  userUid: string | null;
  consensus: ConsensusAnalysis;
  sourceType: 'live_ohlc' | 'chart_screenshot';
}): Promise<{ ids: number[]; consensusSignalId: number | null; duplicateSkipped: boolean }> {
  if (!isDatabaseConfigured()) return { ids: [], consensusSignalId: null, duplicateSkipped: false };
  try {
    const { consensus, userUid, sourceType } = params;

    // Duplicate-signal prevention: skip re-inserting identical live OHLC bar + consensus verdict
    if (sourceType === 'live_ohlc') {
      const existing = await db
        .select({ id: signals.id, batchId: signals.batchId })
        .from(signals)
        .where(
          and(
            eq(signals.engineId, 'consensus'),
            eq(signals.symbol, consensus.signal.asset),
            eq(signals.timeframe, consensus.signal.timeframe),
            eq(signals.dataTimestamp, consensus.signal.dataSource.timestamp),
            eq(signals.consensusVerdict, consensus.verdict)
          )
        )
        .orderBy(desc(signals.createdAt))
        .limit(1);

      if (existing[0]?.batchId) {
        const existingBatchRows = await db
          .select({ id: signals.id, engineId: signals.engineId })
          .from(signals)
          .where(eq(signals.batchId, existing[0].batchId));
        return {
          ids: existingBatchRows.map((r) => r.id),
          consensusSignalId: existingBatchRows.find((r) => r.engineId === 'consensus')?.id ?? existing[0].id,
          duplicateSkipped: true,
        };
      }
    }

    const allToInsert: Array<{ sig: StructuredSignal; isConsensus: boolean }> = [
      { sig: consensus.signal, isConsensus: true },
      ...consensus.engines.map((e) => ({ sig: e, isConsensus: false })),
    ];

    const values = allToInsert.map(({ sig, isConsensus }) => {
      const isWait = sig.direction === 'WAIT';
      const noTradeReason = isWait
        ? sig.decisionRationale?.noTradeReason ?? sig.decisionRationale?.whySelected ?? sig.reasonForSignal
        : null;
      return {
        userUid,
        batchId: consensus.batchId,
        engineId: sig.engineId,
        engineName: sig.engineName,
        symbol: sig.asset,
        timeframe: sig.timeframe,
        direction: sig.direction,
        tradeDecision: sig.tradeDecision ?? (isWait ? 'NO TRADE' : `${sig.direction} NOW`),
        strategyId: sig.strategyId ?? (sig.engineId === 'consensus' ? 'meta_consensus_neff' : sig.engineId),
        consensusVerdict: isConsensus ? consensus.verdict : null,
        signalType: sig.signalType,
        sourceType,
        signalTimestamp: new Date(sig.dataSource.timestamp),
        currentMarketPrice: sig.currentMarketPrice,
        entryPrice: sig.entryPrice,
        entryZoneLow: sig.entryZone?.low ?? null,
        entryZoneHigh: sig.entryZone?.high ?? null,
        stopLoss: sig.stopLoss,
        takeProfit1: sig.takeProfit1,
        takeProfit2: sig.takeProfit2,
        takeProfit3: sig.takeProfit3,
        riskToReward: sig.riskToReward,
        directionalProbability: sig.directionalProbability,
        probabilityCalibrationNote: sig.probabilityCalibration.note,
        marketRegime: sig.marketRegime,
        engineAgreementCount: isConsensus
          ? Math.max(consensus.agreement.buyCount, consensus.agreement.sellCount)
          : null,
        engineAgreementTotal: isConsensus ? consensus.agreement.totalEngines : null,
        effectiveIndependentEngines: isConsensus ? consensus.agreement.effectiveIndependentEngines : null,
        dataProvider: sig.dataSource.provider,
        mappedSymbol: sig.dataSource.mappedSymbol,
        dataTimestamp: sig.dataSource.timestamp,
        dataDelaySeconds: sig.dataSource.delaySeconds,
        signalExpiration: sig.signalExpiration,
        invalidationConditions: sig.signalInvalidation,
        reasonSummary: sig.reasonForSignal,
        structuredPayload: sig as unknown as Record<string, unknown>,
        confidenceScore: sig.directionalProbability ?? null, // Never invented when uncalibrated
        signalStrengthScore: sig.signalStrengthScore,
        signalStatus: sig.signalState ?? (isWait ? 'WAITING FOR CONFIRMATION' : 'ENTER NOW'),
        marketConditions: {
          regime: sig.marketRegime,
          detailedRegime: sig.detailedRegime ?? null,
          session: sig.sessionContext?.activeSession ?? null,
          liquidityExpectation: sig.sessionContext?.liquidityExpectation ?? null,
          estimatedSpreadPips: sig.executionPlan?.estimatedSpreadPips ?? null,
          dataDelaySeconds: sig.dataSource.delaySeconds,
          mtfAligned: sig.multiTimeframeConfirmation.aligned,
          htfTrend: sig.multiTimeframeConfirmation.htfTrend,
        },
        rejectionReason: noTradeReason,
        executionPrice: !isWait ? sig.executionPlan?.executableBrokerEntry ?? sig.entryPrice : null,
        closedAt: null,
        outcome: isWait ? 'NO_TRADE' : 'OPEN',
        isImmutable: true,
      };
    });

    const inserted = await db
      .insert(signals)
      .values(values)
      .returning({ id: signals.id, engineId: signals.engineId });
    return {
      ids: inserted.map((r) => r.id),
      consensusSignalId: inserted.find((r) => r.engineId === 'consensus')?.id ?? inserted[0]?.id ?? null,
      duplicateSkipped: false,
    };
  } catch (err) {
    console.error('saveImmutableSignalBatch failed:', err);
    throw new Error('Could not persist immutable signal batch.', { cause: err });
  }
}

export async function listSignals(filters: {
  symbol?: string;
  timeframe?: string;
  engineId?: string;
  strategyId?: string;
  direction?: string;
  outcome?: string;
  dateFrom?: string;
  dateTo?: string;
  excludeNoTrade?: boolean;
  onlyNoTrade?: boolean;
  limit?: number;
}) {
  if (!isDatabaseConfigured()) return [];
  try {
    const conds = [];
    if (filters.symbol) conds.push(eq(signals.symbol, filters.symbol.toUpperCase()));
    if (filters.timeframe) conds.push(eq(signals.timeframe, filters.timeframe.toLowerCase()));
    if (filters.engineId) conds.push(eq(signals.engineId, filters.engineId));
    if (filters.strategyId) conds.push(eq(signals.strategyId, filters.strategyId));
    if (filters.direction) conds.push(eq(signals.direction, filters.direction.toUpperCase()));
    if (filters.outcome) conds.push(eq(signals.outcome, filters.outcome.toUpperCase()));
    if (filters.onlyNoTrade) conds.push(eq(signals.outcome, 'NO_TRADE'));
    else if (filters.excludeNoTrade) conds.push(ne(signals.outcome, 'NO_TRADE'));
    if (filters.dateFrom) {
      const df = new Date(filters.dateFrom);
      if (!Number.isNaN(df.getTime())) conds.push(gte(signals.signalTimestamp, df));
    }
    if (filters.dateTo) {
      const dt = new Date(filters.dateTo);
      if (!Number.isNaN(dt.getTime())) conds.push(lte(signals.signalTimestamp, dt));
    }

    const q = db
      .select()
      .from(signals)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(signals.createdAt))
      .limit(Math.min(500, Math.max(1, filters.limit ?? 80)));

    return await q;
  } catch (err) {
    console.error('listSignals failed:', err);
    throw new Error('Failed to load signal history.', { cause: err });
  }
}

// Updates forward execution/outcome metadata ONLY (never modifies original signal entry, SL, TP, direction, or timestamp).
export async function updateSignalPaperMeta(
  signalId: number,
  patch: {
    outcome?: string;
    signalStatus?: string;
    rejectionReason?: string | null;
    executionPrice?: number | null;
    closedAt?: Date | null;
    lastEvaluatedPrice?: number | null;
    lastEvaluatedAt?: Date | null;
  }
) {
  if (!isDatabaseConfigured()) return null;
  try {
    const [updated] = await db
      .update(signals)
      .set(patch)
      .where(eq(signals.id, signalId))
      .returning();
    return updated ?? null;
  } catch (err) {
    console.error('updateSignalPaperMeta failed:', err);
    return null;
  }
}

export async function getSignalById(id: number) {
  assertDb();
  try {
    const rows = await db.select().from(signals).where(eq(signals.id, id)).limit(1);
    return rows[0] ?? null;
  } catch (err) {
    console.error('getSignalById failed:', err);
    throw new Error('Failed to retrieve signal record.', { cause: err });
  }
}

// Appends forward-price evaluation ONLY. Never mutates entry, SL, TP, direction, or timestamp.
export async function appendSignalOutcomeEvaluation(params: {
  signalId: number;
  previousOutcome: string;
  newOutcome: string;
  subsequentHigh: number;
  subsequentLow: number;
  mfePrice: number | null;
  maePrice: number | null;
  mfeR: number | null;
  maeR: number | null;
  lastEvaluatedPrice: number;
  candlesInspected: number;
  providerUsed: string;
}) {
  assertDb();
  try {
    const now = new Date();
    const updated = await db
      .update(signals)
      .set({
        outcome: params.newOutcome,
        subsequentHigh: params.subsequentHigh,
        subsequentLow: params.subsequentLow,
        mfePrice: params.mfePrice,
        maePrice: params.maePrice,
        mfeR: params.mfeR,
        maeR: params.maeR,
        lastEvaluatedPrice: params.lastEvaluatedPrice,
        lastEvaluatedAt: now,
      })
      .where(eq(signals.id, params.signalId))
      .returning();

    await db.insert(signalAuditEvents).values({
      signalId: params.signalId,
      previousOutcome: params.previousOutcome,
      newOutcome: params.newOutcome,
      evaluatedPrice: params.lastEvaluatedPrice,
      candlesInspected: params.candlesInspected,
      mfeR: params.mfeR,
      maeR: params.maeR,
      providerUsed: params.providerUsed,
    });

    return updated[0];
  } catch (err) {
    console.error('appendSignalOutcomeEvaluation failed:', err);
    throw new Error('Failed to record signal evaluation.', { cause: err });
  }
}

export async function saveBacktestRun(userUid: string | null, res: BacktestResult): Promise<number | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    const inserted = await db
      .insert(backtestRuns)
      .values({
        userUid,
        engineId: res.engineId,
        symbol: res.symbol,
        timeframe: res.timeframe,
        dataProvider: res.dataProvider,
        mappedSymbol: res.mappedSymbol,
        candleCount: res.candleCount,
        startTimestamp: res.startTimestamp,
        endTimestamp: res.endTimestamp,
        spreadPips: res.spreadPips,
        commissionPerLot: res.commissionPerLot,
        slippagePips: res.slippagePips,
        riskPerTradePct: res.riskPerTradePct,
        inSampleRatio: res.inSampleRatio,
        totalTrades: res.totalTrades,
        winningTrades: res.winningTrades,
        losingTrades: res.losingTrades,
        winRate: res.winRate,
        profitFactor: res.profitFactor,
        netReturnPct: res.netReturnPct,
        maxDrawdownPct: res.maxDrawdownPct,
        avgRiskToReward: res.avgRiskToReward,
        expectancyR: res.expectancyR,
        sharpeRatio: res.sharpeRatio,
        maxConsecutiveWins: res.maxConsecutiveWins,
        maxConsecutiveLosses: res.maxConsecutiveLosses,
        oosTotalTrades: res.oosTotalTrades,
        oosWinRate: res.oosWinRate,
        oosProfitFactor: res.oosProfitFactor,
        oosExpectancyR: res.oosExpectancyR,
        productionReady: res.productionReady,
        readinessReasons: res.readinessReasons,
        regimeBreakdown: res.regimeBreakdown as unknown as Record<string, unknown>,
        walkForwardFolds: res.walkForwardFolds as unknown as Array<Record<string, unknown>>,
        equityCurve: res.equityCurve as unknown as Array<Record<string, unknown>>,
        tradesSample: res.tradesSample as unknown as Array<Record<string, unknown>>,
      })
      .returning({ id: backtestRuns.id });
    return inserted[0]?.id ?? null;
  } catch (err) {
    console.error('saveBacktestRun failed:', err);
    throw new Error('Failed to persist backtest run.', { cause: err });
  }
}

export async function listBacktestRuns(limit = 30) {
  if (!isDatabaseConfigured()) return [];
  try {
    return await db
      .select()
      .from(backtestRuns)
      .orderBy(desc(backtestRuns.createdAt))
      .limit(limit);
  } catch (err) {
    console.error('listBacktestRuns failed:', err);
    throw new Error('Failed to load backtest history.', { cause: err });
  }
}

export async function saveStrategyLabRun(entry: {
  userUid: string | null;
  strategyId: string;
  engineId: string;
  symbol: string;
  timeframe: string;
  dataProvider: string;
  mappedSymbol: string;
  runType: 'unit_test' | 'oos_validation';
  passedGate: boolean;
  totalTrades: number;
  oosTrades: number;
  oosWinRate: number;
  oosProfitFactor: number;
  oosExpectancyR: number;
  maxDrawdownPct: number;
  summaryNote: string;
  regimeStats: Record<string, unknown>;
}) {
  if (!isDatabaseConfigured()) return null;
  try {
    const inserted = await db.insert(strategyLabRuns).values(entry).returning();
    return inserted[0] ?? null;
  } catch (err) {
    console.error('saveStrategyLabRun failed:', err);
    throw new Error('Failed to persist strategy laboratory run.', { cause: err });
  }
}

export async function listStrategyLabRuns(limit = 40) {
  if (!isDatabaseConfigured()) return [];
  try {
    return await db
      .select()
      .from(strategyLabRuns)
      .orderBy(desc(strategyLabRuns.createdAt))
      .limit(limit);
  } catch (err) {
    console.error('listStrategyLabRuns failed:', err);
    return [];
  }
}

export async function saveChartAnalysisRecord(params: {
  userUid: string | null;
  imageSha256: string;
  mimeType: string;
  fileSizeBytes: number;
  targetMode: string;
  targetEngine: string;
  detectedSymbol: string | null;
  detectedTimeframe: string | null;
  livePriceAtAnalysis: number | null;
  screenshotPriceDeltaPct: number | null;
  uncertaintyFlags: string[];
  pipelineResult: Record<string, unknown>;
}): Promise<number | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    const inserted = await db.insert(chartAnalyses).values(params).returning({ id: chartAnalyses.id });
    return inserted[0]?.id ?? null;
  } catch (err) {
    console.error('saveChartAnalysisRecord failed:', err);
    return null;
  }
}

export async function listChartAnalyses(limit = 15) {
  if (!isDatabaseConfigured()) return [];
  try {
    return await db
      .select({
        id: chartAnalyses.id,
        imageSha256: chartAnalyses.imageSha256,
        mimeType: chartAnalyses.mimeType,
        fileSizeBytes: chartAnalyses.fileSizeBytes,
        targetMode: chartAnalyses.targetMode,
        targetEngine: chartAnalyses.targetEngine,
        detectedSymbol: chartAnalyses.detectedSymbol,
        detectedTimeframe: chartAnalyses.detectedTimeframe,
        livePriceAtAnalysis: chartAnalyses.livePriceAtAnalysis,
        screenshotPriceDeltaPct: chartAnalyses.screenshotPriceDeltaPct,
        uncertaintyFlags: chartAnalyses.uncertaintyFlags,
        createdAt: chartAnalyses.createdAt,
      })
      .from(chartAnalyses)
      .orderBy(desc(chartAnalyses.createdAt))
      .limit(limit);
  } catch (err) {
    console.error('listChartAnalyses failed:', err);
    throw new Error('Failed to load chart analysis history.', { cause: err });
  }
}

export async function getOrInitRiskProfile(userUid: string) {
  assertDb();
  try {
    const rows = await db
      .select()
      .from(riskProfiles)
      .where(eq(riskProfiles.userUid, userUid))
      .limit(1);
    if (rows[0]) return rows[0];
    const created = await db
      .insert(riskProfiles)
      .values({ userUid, riskPerTradePct: 0.5 })
      .onConflictDoNothing()
      .returning();
    if (created[0]) return created[0];
    const retry = await db.select().from(riskProfiles).where(eq(riskProfiles.userUid, userUid)).limit(1);
    return retry[0];
  } catch (err) {
    console.error('getOrInitRiskProfile failed:', err);
    throw new Error('Failed to load risk profile.', { cause: err });
  }
}

export async function updateRiskProfile(
  userUid: string,
  patch: Partial<{
    accountBalance: number;
    accountCurrency: string;
    riskPerTradePct: number;
    maxDailyLossPct: number;
    maxOpenRiskPct: number;
    leverage: number;
    maxConsecutiveLosses: number;
    consecutiveLossesCurrent: number;
    dailyLossCurrentPct: number;
    openPositions: Array<{ symbol: string; direction: 'BUY' | 'SELL'; riskPct: number }>;
    correlationWarningEnabled: boolean;
  }>
) {
  assertDb();
  try {
    await getOrInitRiskProfile(userUid);
    const updated = await db
      .update(riskProfiles)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(riskProfiles.userUid, userUid))
      .returning();
    return updated[0];
  } catch (err) {
    console.error('updateRiskProfile failed:', err);
    throw new Error('Failed to update risk profile.', { cause: err });
  }
}

export async function getWatchlist(userUid: string) {
  assertDb();
  try {
    return await db
      .select()
      .from(watchlistItems)
      .where(eq(watchlistItems.userUid, userUid))
      .orderBy(watchlistItems.sortOrder, desc(watchlistItems.createdAt));
  } catch (err) {
    console.error('getWatchlist failed:', err);
    throw new Error('Failed to load watchlist.', { cause: err });
  }
}

export async function upsertWatchlistItem(
  userUid: string,
  item: { symbol: string; preferredTimeframe: string; preferredProvider: string; notes: string }
) {
  assertDb();
  try {
    const rows = await db
      .insert(watchlistItems)
      .values({
        userUid,
        symbol: item.symbol.toUpperCase(),
        preferredTimeframe: item.preferredTimeframe,
        preferredProvider: item.preferredProvider,
        notes: item.notes,
      })
      .onConflictDoUpdate({
        target: [watchlistItems.userUid, watchlistItems.symbol],
        set: {
          preferredTimeframe: item.preferredTimeframe,
          preferredProvider: item.preferredProvider,
          notes: item.notes,
        },
      })
      .returning();
    return rows[0];
  } catch (err) {
    console.error('upsertWatchlistItem failed:', err);
    throw new Error('Failed to save watchlist item.', { cause: err });
  }
}

export async function removeWatchlistItem(userUid: string, symbol: string) {
  assertDb();
  try {
    await db
      .delete(watchlistItems)
      .where(and(eq(watchlistItems.userUid, userUid), eq(watchlistItems.symbol, symbol.toUpperCase())));
  } catch (err) {
    console.error('removeWatchlistItem failed:', err);
    throw new Error('Failed to remove watchlist item.', { cause: err });
  }
}

export async function listNotificationRules(userUid: string) {
  assertDb();
  try {
    return await db
      .select()
      .from(notificationRules)
      .where(eq(notificationRules.userUid, userUid))
      .orderBy(desc(notificationRules.createdAt));
  } catch (err) {
    console.error('listNotificationRules failed:', err);
    throw new Error('Failed to load notification rules.', { cause: err });
  }
}

export async function createNotificationRule(
  userUid: string,
  rule: {
    symbol: string;
    timeframe: string;
    minConsensus: string;
    channelInApp: boolean;
    channelEmail: boolean;
    channelTelegram: boolean;
  }
) {
  assertDb();
  try {
    const rows = await db
      .insert(notificationRules)
      .values({ userUid, ...rule, symbol: rule.symbol.toUpperCase() })
      .returning();
    return rows[0];
  } catch (err) {
    console.error('createNotificationRule failed:', err);
    throw new Error('Failed to create notification rule.', { cause: err });
  }
}

export async function deleteNotificationRule(userUid: string, id: number) {
  assertDb();
  try {
    await db
      .delete(notificationRules)
      .where(and(eq(notificationRules.id, id), eq(notificationRules.userUid, userUid)));
  } catch (err) {
    console.error('deleteNotificationRule failed:', err);
    throw new Error('Failed to delete notification rule.', { cause: err });
  }
}

export async function listNotificationLogs(userUid: string | null) {
  if (!isDatabaseConfigured()) return [];
  try {
    if (!userUid) return [];
    return await db
      .select()
      .from(notificationLogs)
      .where(eq(notificationLogs.userUid, userUid))
      .orderBy(desc(notificationLogs.createdAt))
      .limit(50);
  } catch (err) {
    console.error('listNotificationLogs failed:', err);
    throw new Error('Failed to load notification logs.', { cause: err });
  }
}

export async function logNotification(entry: {
  userUid: string;
  symbol: string;
  timeframe: string;
  channel: string;
  verdict: string;
  message: string;
  deliveryStatus: string;
}) {
  if (!isDatabaseConfigured()) return;
  try {
    await db.insert(notificationLogs).values(entry);
  } catch (err) {
    console.error('logNotification failed:', err);
  }
}

export async function updateUserPreferences(
  userUid: string,
  patch: { subscriptionTier?: string; tradingMode?: string }
) {
  assertDb();
  try {
    const updated = await db
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.uid, userUid))
      .returning();
    return updated[0];
  } catch (err) {
    console.error('updateUserPreferences failed:', err);
    throw new Error('Failed to update user preferences.', { cause: err });
  }
}

export async function listAuditLogs(limit = 60) {
  assertDb();
  try {
    return await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit);
  } catch (err) {
    console.error('listAuditLogs failed:', err);
    throw new Error('Failed to load audit logs.', { cause: err });
  }
}

export async function computePerformanceSummary() {
  if (!isDatabaseConfigured()) {
    return {
      totalSignals: 0,
      actionableSignals: 0,
      waitSignals: 0,
      evaluatedSignals: 0,
      openSignals: 0,
      tpHits: 0,
      slHits: 0,
      ambiguousHits: 0,
      expiredCount: 0,
      rejectedCount: 0,
      winRateVerified: null,
      avgMfeR: null,
      avgMaeR: null,
      byEngine: [],
      byStrategy: [],
      bySymbol: [],
      byTimeframe: [],
      byRegime: [],
      backtestCount: 0,
      productionReadyCount: 0,
      strategyLabRunCount: 0,
    };
  }
  try {
    const [allSignals, allBacktests, allLabRuns] = await Promise.all([
      db.select().from(signals).orderBy(desc(signals.createdAt)).limit(1000),
      db.select().from(backtestRuns).orderBy(desc(backtestRuns.createdAt)).limit(200),
      db.select().from(strategyLabRuns).orderBy(desc(strategyLabRuns.createdAt)).limit(100),
    ]);

    const actionable = allSignals.filter((s) => s.direction !== 'WAIT');
    const waitCount = allSignals.length - actionable.length;
    const closed = actionable.filter((s) =>
      ['TP1_HIT', 'TP2_HIT', 'TP3_HIT', 'SL_HIT', 'AMBIGUOUS'].includes(s.outcome)
    );
    const open = actionable.filter((s) => s.outcome === 'OPEN');
    const tpHits = closed.filter((s) => s.outcome.startsWith('TP')).length;
    const slHits = closed.filter((s) => s.outcome === 'SL_HIT').length;
    const ambiguousHits = closed.filter((s) => s.outcome === 'AMBIGUOUS').length;
    const expiredCount = allSignals.filter((s) => s.outcome === 'EXPIRED' || s.outcome === 'INVALIDATED').length;
    const rejectedCount = allSignals.filter((s) => s.outcome === 'REJECTED').length;
    const withExcursion = actionable.filter((s) => s.mfeR !== null && s.maeR !== null);

    type Bucket = {
      key: string;
      label: string;
      total: number;
      actionable: number;
      buy: number;
      sell: number;
      wait: number;
      open: number;
      tpHits: number;
      slHits: number;
      ambiguousHits: number;
      mfeSum: number;
      maeSum: number;
      excCount: number;
    };

    const accumulate = (map: Map<string, Bucket>, key: string, label: string, s: (typeof allSignals)[number]) => {
      const cur = map.get(key) ?? {
        key,
        label,
        total: 0,
        actionable: 0,
        buy: 0,
        sell: 0,
        wait: 0,
        open: 0,
        tpHits: 0,
        slHits: 0,
        ambiguousHits: 0,
        mfeSum: 0,
        maeSum: 0,
        excCount: 0,
      };
      cur.total++;
      if (s.direction === 'WAIT') {
        cur.wait++;
      } else {
        cur.actionable++;
        if (s.direction === 'BUY') cur.buy++;
        if (s.direction === 'SELL') cur.sell++;
        if (s.outcome === 'OPEN') cur.open++;
        if (s.outcome.startsWith('TP')) cur.tpHits++;
        if (s.outcome === 'SL_HIT') cur.slHits++;
        if (s.outcome === 'AMBIGUOUS') cur.ambiguousHits++;
        if (s.mfeR !== null && s.maeR !== null) {
          cur.mfeSum += s.mfeR;
          cur.maeSum += s.maeR;
          cur.excCount++;
        }
      }
      map.set(key, cur);
    };

    const finalize = (b: Bucket) => {
      const closedN = b.tpHits + b.slHits + b.ambiguousHits;
      return {
        key: b.key,
        label: b.label,
        total: b.total,
        actionable: b.actionable,
        buy: b.buy,
        sell: b.sell,
        wait: b.wait,
        open: b.open,
        tpHits: b.tpHits,
        slHits: b.slHits,
        ambiguousHits: b.ambiguousHits,
        winRateVerified: closedN > 0 ? Number(((b.tpHits / closedN) * 100).toFixed(1)) : null,
        avgMfeR: b.excCount > 0 ? Number((b.mfeSum / b.excCount).toFixed(2)) : null,
        avgMaeR: b.excCount > 0 ? Number((b.maeSum / b.excCount).toFixed(2)) : null,
      };
    };

    const engineMap = new Map<string, Bucket>();
    const strategyMap = new Map<string, Bucket>();
    const symMap = new Map<string, Bucket>();
    const tfMap = new Map<string, Bucket>();
    const regimeMap = new Map<string, Bucket>();

    for (const s of allSignals) {
      accumulate(engineMap, s.engineId, s.engineName, s);
      const stratKey = s.strategyId || s.engineId;
      const payload = s.structuredPayload as Record<string, unknown> | null;
      const stratLabel =
        typeof payload?.strategyName === 'string' && payload.strategyName.trim()
          ? payload.strategyName
          : stratKey.replace(/_/g, ' ');
      accumulate(strategyMap, stratKey, stratLabel, s);
      accumulate(symMap, s.symbol, s.symbol, s);
      accumulate(tfMap, s.timeframe, s.timeframe.toUpperCase(), s);
      const detReg = typeof payload?.detailedRegime === 'string' ? payload.detailedRegime : s.marketRegime;
      accumulate(regimeMap, detReg, detReg.replace(/_/g, ' '), s);
    }

    return {
      totalSignals: allSignals.length,
      actionableSignals: actionable.length,
      waitSignals: waitCount,
      evaluatedSignals: closed.length,
      openSignals: open.length,
      tpHits,
      slHits,
      ambiguousHits,
      expiredCount,
      rejectedCount,
      winRateVerified: closed.length > 0 ? Number(((tpHits / closed.length) * 100).toFixed(1)) : null,
      avgMfeR: withExcursion.length
        ? Number((withExcursion.reduce((a, s) => a + (s.mfeR ?? 0), 0) / withExcursion.length).toFixed(2))
        : null,
      avgMaeR: withExcursion.length
        ? Number((withExcursion.reduce((a, s) => a + (s.maeR ?? 0), 0) / withExcursion.length).toFixed(2))
        : null,
      byEngine: Array.from(engineMap.values()).map((e) => ({
        engineId: e.key,
        engineName: e.label,
        ...finalize(e),
      })),
      byStrategy: Array.from(strategyMap.values()).map((st) => ({
        strategyId: st.key,
        strategyName: st.label,
        ...finalize(st),
      })),
      bySymbol: Array.from(symMap.values()).map((sy) => ({
        symbol: sy.key,
        ...finalize(sy),
      })),
      byTimeframe: Array.from(tfMap.values()).map((tf) => ({
        timeframe: tf.key,
        ...finalize(tf),
      })),
      byRegime: Array.from(regimeMap.values()).map((rg) => ({
        regime: rg.key,
        ...finalize(rg),
      })),
      backtestCount: allBacktests.length,
      productionReadyCount: allBacktests.filter((b) => b.productionReady).length,
      strategyLabRunCount: allLabRuns.length,
    };
  } catch (err) {
    console.error('computePerformanceSummary failed:', err);
    throw new Error('Failed to compute performance metrics.', { cause: err });
  }
}
