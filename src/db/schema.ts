import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('analyst'), // 'admin' | 'analyst' | 'viewer'
  subscriptionTier: text('subscription_tier').notNull().default('research'), // 'research' | 'professional' | 'institutional'
  tradingMode: text('trading_mode').notNull().default('analysis_only'), // 'analysis_only' | 'paper_trading'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const riskProfiles = pgTable('risk_profiles', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .notNull()
    .unique()
    .references(() => users.uid, { onDelete: 'cascade' }),
  accountBalance: doublePrecision('account_balance').notNull().default(10000),
  accountCurrency: text('account_currency').notNull().default('USD'),
  riskPerTradePct: doublePrecision('risk_per_trade_pct').notNull().default(0.5),
  maxDailyLossPct: doublePrecision('max_daily_loss_pct').notNull().default(2.0),
  maxOpenRiskPct: doublePrecision('max_open_risk_pct').notNull().default(3.0),
  leverage: integer('leverage').notNull().default(30),
  maxConsecutiveLosses: integer('max_consecutive_losses').notNull().default(3),
  consecutiveLossesCurrent: integer('consecutive_losses_current').notNull().default(0),
  dailyLossCurrentPct: doublePrecision('daily_loss_current_pct').notNull().default(0),
  openPositions: jsonb('open_positions').$type<Array<{ symbol: string; direction: 'BUY' | 'SELL'; riskPct: number }>>().notNull().default([]),
  correlationWarningEnabled: boolean('correlation_warning_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const watchlistItems = pgTable(
  'watchlist_items',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    symbol: text('symbol').notNull(),
    preferredTimeframe: text('preferred_timeframe').notNull().default('15m'),
    preferredProvider: text('preferred_provider').notNull().default('auto'),
    notes: text('notes').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('watchlist_user_symbol_idx').on(t.userUid, t.symbol)]
);

// IMMUTABLE signal performance database.
// Original signal entry/SL/TP/direction/engine fields are never mutated or deleted.
export const signals = pgTable(
  'signals',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
    batchId: text('batch_id').notNull(),
    engineId: text('engine_id').notNull(), // minute_fx | signals_trading | gold_hunterz | chart_views | trenaly | trade_eyes | consensus
    engineName: text('engine_name').notNull(),
    symbol: text('symbol').notNull(),
    timeframe: text('timeframe').notNull(),
    direction: text('direction').notNull(), // BUY | SELL | WAIT
    tradeDecision: text('trade_decision').notNull().default('NO TRADE'), // BUY NOW | BUY ON RETEST | SELL NOW | SELL ON RETEST | WAIT FOR CONFIRMATION | NO TRADE
    strategyId: text('strategy_id').notNull().default('core_engine'),
    consensusVerdict: text('consensus_verdict'), // STRONG BUY BIAS | BUY | BUY ON RETEST | etc.
    signalType: text('signal_type').notNull(), // MARKET ENTRY | LIMIT ENTRY | BUY ON RETEST | SELL ON RETEST | NONE
    sourceType: text('source_type').notNull().default('live_ohlc'), // live_ohlc | chart_screenshot
    signalTimestamp: timestamp('signal_timestamp', { withTimezone: true }).notNull(),
    currentMarketPrice: doublePrecision('current_market_price').notNull(),
    entryPrice: doublePrecision('entry_price'),
    entryZoneLow: doublePrecision('entry_zone_low'),
    entryZoneHigh: doublePrecision('entry_zone_high'),
    stopLoss: doublePrecision('stop_loss'),
    takeProfit1: doublePrecision('take_profit_1'),
    takeProfit2: doublePrecision('take_profit_2'),
    takeProfit3: doublePrecision('take_profit_3'),
    riskToReward: doublePrecision('risk_to_reward'),
    directionalProbability: doublePrecision('directional_probability'), // NULL unless empirically calibrated
    probabilityCalibrationNote: text('probability_calibration_note').notNull(),
    marketRegime: text('market_regime').notNull(),
    engineAgreementCount: integer('engine_agreement_count'),
    engineAgreementTotal: integer('engine_agreement_total'),
    effectiveIndependentEngines: doublePrecision('effective_independent_engines'),
    dataProvider: text('data_provider').notNull(),
    mappedSymbol: text('mapped_symbol').notNull(),
    dataTimestamp: text('data_timestamp').notNull(),
    dataDelaySeconds: integer('data_delay_seconds').notNull().default(0),
    signalExpiration: text('signal_expiration').notNull(),
    invalidationConditions: text('invalidation_conditions').notNull(),
    reasonSummary: text('reason_summary').notNull(),
    structuredPayload: jsonb('structured_payload').$type<Record<string, unknown>>().notNull(),
    // Forward price audit columns (append-evaluated from subsequent real OHLC candles)
    outcome: text('outcome').notNull().default('OPEN'), // OPEN | TP1_HIT | TP2_HIT | TP3_HIT | SL_HIT | EXPIRED | NO_TRADE
    subsequentHigh: doublePrecision('subsequent_high'),
    subsequentLow: doublePrecision('subsequent_low'),
    mfePrice: doublePrecision('mfe_price'),
    maePrice: doublePrecision('mae_price'),
    mfeR: doublePrecision('mfe_r'),
    maeR: doublePrecision('mae_r'),
    lastEvaluatedPrice: doublePrecision('last_evaluated_price'),
    lastEvaluatedAt: timestamp('last_evaluated_at', { withTimezone: true }),
    isImmutable: boolean('is_immutable').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('signals_symbol_tf_idx').on(t.symbol, t.timeframe),
    index('signals_engine_idx').on(t.engineId),
    index('signals_strategy_idx').on(t.strategyId),
    index('signals_regime_idx').on(t.marketRegime),
    index('signals_created_idx').on(t.createdAt),
    index('signals_user_idx').on(t.userUid),
  ]
);

export const signalAuditEvents = pgTable('signal_audit_events', {
  id: serial('id').primaryKey(),
  signalId: integer('signal_id')
    .notNull()
    .references(() => signals.id, { onDelete: 'restrict' }),
  previousOutcome: text('previous_outcome').notNull(),
  newOutcome: text('new_outcome').notNull(),
  evaluatedPrice: doublePrecision('evaluated_price').notNull(),
  candlesInspected: integer('candles_inspected').notNull(),
  mfeR: doublePrecision('mfe_r'),
  maeR: doublePrecision('mae_r'),
  providerUsed: text('provider_used').notNull(),
  evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const backtestRuns = pgTable(
  'backtest_runs',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
    engineId: text('engine_id').notNull(),
    symbol: text('symbol').notNull(),
    timeframe: text('timeframe').notNull(),
    dataProvider: text('data_provider').notNull(),
    mappedSymbol: text('mapped_symbol').notNull(),
    candleCount: integer('candle_count').notNull(),
    startTimestamp: text('start_timestamp').notNull(),
    endTimestamp: text('end_timestamp').notNull(),
    spreadPips: doublePrecision('spread_pips').notNull(),
    commissionPerLot: doublePrecision('commission_per_lot').notNull(),
    slippagePips: doublePrecision('slippage_pips').notNull(),
    riskPerTradePct: doublePrecision('risk_per_trade_pct').notNull(),
    inSampleRatio: doublePrecision('in_sample_ratio').notNull(),
    totalTrades: integer('total_trades').notNull(),
    winningTrades: integer('winning_trades').notNull(),
    losingTrades: integer('losing_trades').notNull(),
    winRate: doublePrecision('win_rate').notNull(),
    profitFactor: doublePrecision('profit_factor').notNull(),
    netReturnPct: doublePrecision('net_return_pct').notNull(),
    maxDrawdownPct: doublePrecision('max_drawdown_pct').notNull(),
    avgRiskToReward: doublePrecision('avg_risk_to_reward').notNull(),
    expectancyR: doublePrecision('expectancy_r').notNull(),
    sharpeRatio: doublePrecision('sharpe_ratio'),
    maxConsecutiveWins: integer('max_consecutive_wins').notNull(),
    maxConsecutiveLosses: integer('max_consecutive_losses').notNull(),
    oosTotalTrades: integer('oos_total_trades').notNull(),
    oosWinRate: doublePrecision('oos_win_rate').notNull(),
    oosProfitFactor: doublePrecision('oos_profit_factor').notNull(),
    oosExpectancyR: doublePrecision('oos_expectancy_r').notNull(),
    productionReady: boolean('production_ready').notNull().default(false),
    readinessReasons: jsonb('readiness_reasons').$type<string[]>().notNull(),
    regimeBreakdown: jsonb('regime_breakdown').$type<Record<string, unknown>>().notNull(),
    walkForwardFolds: jsonb('walk_forward_folds').$type<Array<Record<string, unknown>>>().notNull(),
    equityCurve: jsonb('equity_curve').$type<Array<Record<string, unknown>>>().notNull(),
    tradesSample: jsonb('trades_sample').$type<Array<Record<string, unknown>>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('backtest_engine_symbol_idx').on(t.engineId, t.symbol, t.timeframe)]
);

export const chartAnalyses = pgTable('chart_analyses', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
  imageSha256: text('image_sha256').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull(),
  targetMode: text('target_mode').notNull(), // 'single' | 'all_six'
  targetEngine: text('target_engine').notNull(),
  detectedSymbol: text('detected_symbol'),
  detectedTimeframe: text('detected_timeframe'),
  livePriceAtAnalysis: doublePrecision('live_price_at_analysis'),
  screenshotPriceDeltaPct: doublePrecision('screenshot_price_delta_pct'),
  uncertaintyFlags: jsonb('uncertainty_flags').$type<string[]>().notNull(),
  pipelineResult: jsonb('pipeline_result').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notificationRules = pgTable('notification_rules', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  timeframe: text('timeframe').notNull().default('15m'),
  minConsensus: text('min_consensus').notNull().default('BUY_OR_SELL'), // STRONG_ONLY | BUY_OR_SELL | RETEST_INCLUDED
  channelInApp: boolean('channel_in_app').notNull().default(true),
  channelEmail: boolean('channel_email').notNull().default(false),
  channelTelegram: boolean('channel_telegram').notNull().default(false),
  enabled: boolean('enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notificationLogs = pgTable('notification_logs', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').references(() => users.uid, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  timeframe: text('timeframe').notNull(),
  channel: text('channel').notNull(), // in_app | email | telegram
  verdict: text('verdict').notNull(),
  message: text('message').notNull(),
  deliveryStatus: text('delivery_status').notNull(), // logged | sent | skipped_unconfigured | failed
  read: boolean('read').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid'),
    userEmail: text('user_email'),
    action: text('action').notNull(),
    resource: text('resource').notNull(),
    status: text('status').notNull().default('ok'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    ipHash: text('ip_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('audit_created_idx').on(t.createdAt)]
);

// Strategy Knowledge Lessons 12-15: Verified automated test cases & OOS strategy performance runs.
// Losing runs are never deleted or suppressed.
export const strategyLabRuns = pgTable(
  'strategy_lab_runs',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
    strategyId: text('strategy_id').notNull(),
    engineId: text('engine_id').notNull(),
    symbol: text('symbol').notNull(),
    timeframe: text('timeframe').notNull(),
    dataProvider: text('data_provider').notNull(),
    mappedSymbol: text('mapped_symbol').notNull(),
    runType: text('run_type').notNull().default('oos_validation'), // 'unit_test' | 'oos_validation'
    passedGate: boolean('passed_gate').notNull().default(false),
    totalTrades: integer('total_trades').notNull().default(0),
    oosTrades: integer('oos_trades').notNull().default(0),
    oosWinRate: doublePrecision('oos_win_rate').notNull().default(0),
    oosProfitFactor: doublePrecision('oos_profit_factor').notNull().default(0),
    oosExpectancyR: doublePrecision('oos_expectancy_r').notNull().default(0),
    maxDrawdownPct: doublePrecision('max_drawdown_pct').notNull().default(0),
    summaryNote: text('summary_note').notNull(),
    regimeStats: jsonb('regime_stats').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('strategy_lab_strategy_idx').on(t.strategyId, t.symbol, t.timeframe)]
);
