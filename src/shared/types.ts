export type AssetClass = 'metals' | 'forex' | 'indices' | 'crypto' | 'energy' | 'macro';

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

export type Direction = 'BUY' | 'SELL' | 'WAIT';

export type TradeDecision =
  | 'BUY NOW'
  | 'BUY ON RETEST'
  | 'SELL NOW'
  | 'SELL ON RETEST'
  | 'WAIT FOR CONFIRMATION'
  | 'NO TRADE';

export type SignalType =
  | 'MARKET ENTRY'
  | 'LIMIT ENTRY'
  | 'BUY ON RETEST'
  | 'SELL ON RETEST'
  | 'NONE';

export type SignalLifecycleState =
  | 'WAITING FOR CONFIRMATION'
  | 'ENTRY READY'
  | 'ENTER NOW'
  | 'ENTRY MISSED'
  | 'SIGNAL EXPIRED'
  | 'SIGNAL INVALIDATED'
  | 'DATA UNAVAILABLE';

export type EngineResearchLabel =
  | 'BULLISH BIAS — NOT AN ENTRY'
  | 'BEARISH BIAS — NOT AN ENTRY'
  | 'NEUTRAL — NOT AN ENTRY'
  | 'WAIT — NOT AN ENTRY';

export type ReasonCode =
  | 'RETEST_NOT_CONFIRMED'
  | 'CONFIRMATION_NOT_CONFIRMED'
  | 'DATA_STALE'
  | 'INSUFFICIENT_AGREEMENT'
  | 'HTF_CONFLICT'
  | 'BREAKOUT_NO_RETEST';

export function engineDirectionToResearchLabel(dir: string): EngineResearchLabel {
  if (dir === 'BUY' || dir === 'BULLISH') return 'BULLISH BIAS — NOT AN ENTRY';
  if (dir === 'SELL' || dir === 'BEARISH') return 'BEARISH BIAS — NOT AN ENTRY';
  if (dir === 'WAIT') return 'WAIT — NOT AN ENTRY';
  return 'NEUTRAL — NOT AN ENTRY';
}

export function consensusAllowsAction(
  verdict: string,
  agreement: number,
  total: number,
  retestConfirmed: boolean,
  candleCloseConfirmed: boolean,
  dataFresh: boolean,
  historySufficient: boolean,
  noHtfConflict: boolean
): boolean {
  if (!dataFresh || !historySufficient || !noHtfConflict) return false;
  if (agreement < Math.ceil(total * 0.67) || agreement < 4) return false;
  if (!retestConfirmed || !candleCloseConfirmed) return false;
  if (verdict === 'NO TRADE' || verdict === 'NEUTRAL' || verdict === 'WAIT' || verdict.startsWith('WAIT ')) return false;
  return true;
}

export type ConsensusVerdict =
  | 'STRONG BUY BIAS'
  | 'BUY'
  | 'BUY ON RETEST'
  | 'WAIT FOR BUY CONFIRMATION'
  | 'NEUTRAL'
  | 'WAIT'
  | 'SELL'
  | 'SELL ON RETEST'
  | 'WAIT FOR SELL CONFIRMATION'
  | 'STRONG SELL BIAS';

export type EngineId =
  | 'minute_fx'
  | 'signals_trading'
  | 'gold_hunterz'
  | 'chart_views'
  | 'trenaly'
  | 'trade_eyes';

export type MarketRegime =
  | 'TRENDING_BULL'
  | 'TRENDING_BEAR'
  | 'RANGING_LOW_VOL'
  | 'RANGING_HIGH_VOL'
  | 'TRANSITIONAL_CHOP';

export type DetailedMarketRegime =
  | 'TRENDING_BULLISH'
  | 'TRENDING_BEARISH'
  | 'SIDEWAYS'
  | 'HIGH_VOLATILITY'
  | 'LOW_VOLATILITY'
  | 'VOLATILITY_EXPANSION'
  | 'VOLATILITY_CONTRACTION'
  | 'UNCERTAIN_TRANSITIONING';

export type ProviderId =
  | 'auto'
  | 'yahoo'
  | 'binance'
  | 'coinbase'
  | 'kraken'
  | 'twelvedata'
  | 'frankfurter';

export interface Candle {
  time: number; // Unix seconds (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface InstrumentSpec {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  decimals: number;
  pipSize: number;
  tickSize: number;
  contractSize: number; // units per 1 standard lot
  pipValuePerLotUsd: number; // approximate USD value per pip for 1.00 lot when quote is USD
  quoteCurrency: string;
  baseCurrency?: string;
  displayPair?: string;
  subClass?: string;
  tradingStatus?: 'ACTIVE' | 'SESSION_BASED' | 'LIMITED';
  availableTimeframes?: Timeframe[];
  discoveredFrom?: string;
  typicalSpreadPips: number;
  correlationGroup: string;
  defaultProvider: Exclude<ProviderId, 'auto'>;
  mappings: Partial<Record<Exclude<ProviderId, 'auto'>, {
    providerSymbol: string;
    exchangeLabel: string;
    isProxy: boolean;
    pricingNote: string;
    delaySeconds: number;
  }>>;
}

export interface DiscoveredInstrument {
  symbol: string;
  displayPair: string;
  name: string;
  assetClass: AssetClass;
  subClass: string; // major | minor | exotic | spot_usd | spot_usdt | spot_eur | metals | indices | energy | macro
  baseCurrency: string;
  quoteCurrency: string;
  provider: string;
  providerId: Exclude<ProviderId, 'auto'>;
  providerSymbol: string;
  exchangeOrBroker: string;
  availableTimeframes: Timeframe[];
  tradingStatus: 'ACTIVE' | 'SESSION_BASED' | 'LIMITED';
  dataFreshness: string;
  delaySeconds: number;
  minPriceIncrement: number;
  pipSize: number;
  decimals: number;
  contractSize: number;
  typicalSpreadPips: number;
  isProxy: boolean;
  pricingNote: string;
  alternateProviders: Array<{
    providerId: Exclude<ProviderId, 'auto'>;
    providerSymbol: string;
    exchangeLabel: string;
    quoteCurrency: string;
    isProxy: boolean;
  }>;
}

export interface MarketDataMeta {
  symbol: string;
  timeframe: Timeframe;
  provider: string;
  providerId: Exclude<ProviderId, 'auto'>;
  mappedSymbol: string;
  exchangeName: string;
  timezone: string;
  currency: string;
  bid: number | null;
  ask: number | null;
  spread: number | null;
  fetchedAt: string;
  providerTimestamp: string;
  localTimestamp: string;
  lastCandleTime: string;
  dataDelaySeconds: number;
  dataAgeSeconds: number;
  connectionStatus: 'CONNECTED' | 'DELAYED' | 'DISCONNECTED';
  freshnessStatus: 'FRESH' | 'DELAYED' | 'STALE' | 'UNAVAILABLE';
  isProxy: boolean;
  pricingDisclaimer: string;
  candleCount: number;
  hasRealVolume: boolean;
}

export interface MarketDataResponse {
  candles: Candle[];
  meta: MarketDataMeta;
  currentPrice: number;
  prevClose: number;
  changeAbs: number;
  changePct: number;
  sessionHigh: number;
  sessionLow: number;
}

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  type: 'HIGH' | 'LOW';
}

export interface SRZone {
  type: 'SUPPORT' | 'RESISTANCE';
  level: number;
  zoneLow: number;
  zoneHigh: number;
  touches: number;
  lastTouchIndex: number;
}

export interface OrderBlock {
  type: 'BULLISH' | 'BEARISH';
  index: number;
  time: number;
  zoneLow: number;
  zoneHigh: number;
  displacementAtr: number;
  mitigated: boolean;
}

export interface FairValueGap {
  type: 'BULLISH' | 'BEARISH';
  index: number;
  time: number;
  gapLow: number;
  gapHigh: number;
  midpoint: number;
  sizeAtr: number;
  mitigated: boolean;
}

export interface LiquidityPool {
  type: 'BSL' | 'SSL';
  level: number;
  touches: number;
  swept: boolean;
  sweepIndex: number | null;
  label: string;
}

export interface QuantSnapshot {
  engineRuntime: 'typescript-native' | 'python-3.11' | 'typescript-fallback';
  candleCount: number;
  lastClose: number;
  lastTime: number;
  ema: Record<'9' | '20' | '21' | '50' | '100' | '200', number | null>;
  emaPrev: Record<'9' | '20' | '50', number | null>;
  emaSeries: {
    ema20: Array<{ time: number; value: number }>;
    ema50: Array<{ time: number; value: number }>;
    ema200: Array<{ time: number; value: number }>;
  };
  sma: Record<'20' | '50' | '200', number | null>;
  rsi14: number | null;
  rsiPrev: number | null;
  rsiDivergence: 'BULLISH' | 'BEARISH' | 'NONE';
  macd: {
    line: number | null;
    signal: number | null;
    histogram: number | null;
    prevHistogram: number | null;
    crossover: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NONE';
  };
  atr14: number | null;
  atrPct: number | null;
  atrPercentile: number | null;
  adx14: {
    adx: number | null;
    plusDi: number | null;
    minusDi: number | null;
  };
  bollinger: {
    upper: number | null;
    middle: number | null;
    lower: number | null;
    bandwidthPct: number | null;
    percentB: number | null;
    squeeze: boolean;
    series: Array<{ time: number; upper: number; middle: number; lower: number }>;
  };
  stochastic: {
    k: number | null;
    d: number | null;
    prevK: number | null;
    prevD: number | null;
  };
  vwap: {
    value: number | null;
    valid: boolean;
    note: string;
  };
  fibonacci: {
    direction: 'UPSWING' | 'DOWNSWING';
    swingHigh: number;
    swingLow: number;
    retracements: Record<'0.236' | '0.382' | '0.5' | '0.618' | '0.786', number>;
    extensions: Record<'1.272' | '1.618' | '2.0', number>;
  } | null;
  pivots: {
    p: number;
    r1: number;
    r2: number;
    r3: number;
    s1: number;
    s2: number;
    s3: number;
  } | null;
  swings: SwingPoint[];
  supportResistance: SRZone[];
  trend: {
    direction: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
    structureSequence: string;
    emaAlignment: 'BULLISH_STACK' | 'BEARISH_STACK' | 'MIXED';
    linRegSlopePctPerBar: number;
    linRegR2: number;
  };
  volatility: {
    state: 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME';
    rollingReturnStdPct: number;
    annualizedVolPct: number;
    rangeToAtrRatio: number;
  };
  candlesticks: {
    detected: Array<{
      name: string;
      bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
      barOffset: number;
      strength: number;
    }>;
    upperWickRatio: number;
    lowerWickRatio: number;
    bodyRatio: number;
  };
  breakout: {
    status:
      | 'BULLISH_BREAKOUT'
      | 'BEARISH_BREAKOUT'
      | 'BULLISH_RETEST'
      | 'BEARISH_RETEST'
      | 'FAILED_BULL_BREAKOUT'
      | 'FAILED_BEAR_BREAKOUT'
      | 'CONSOLIDATION'
      | 'NONE';
    donchianHigh20: number | null;
    donchianLow20: number | null;
    level: number | null;
    expansionRatio: number;
    candleClosedBeyond?: boolean;
    failedBreakout?: 'FAILED_BULL_BREAKOUT' | 'FAILED_BEAR_BREAKOUT' | 'NONE';
  };
  regime: MarketRegime;
  detailedRegime?: DetailedMarketRegime;
  regimeTags?: DetailedMarketRegime[];
  keyLevels?: {
    pdh: number | null;
    pdl: number | null;
    pwh: number | null;
    pwl: number | null;
    dynamicEma20: number | null;
    dynamicEma50: number | null;
    dynamicEma100: number | null;
    dynamicEma200: number | null;
  };
  chartPatterns: Array<{
    name: string;
    bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    description: string;
    keyLevel: number;
  }>;
  smc: {
    lastEvent: 'BULLISH_BOS' | 'BEARISH_BOS' | 'BULLISH_CHOCH' | 'BEARISH_CHOCH' | 'NONE';
    lastEventLevel: number | null;
    lastEventTime: number | null;
    orderBlocks: OrderBlock[];
    breakerBlocks?: Array<{
      type: 'BULLISH' | 'BEARISH';
      index: number;
      time: number;
      zoneLow: number;
      zoneHigh: number;
      originType: 'BULLISH_OB_FAILED' | 'BEARISH_OB_FAILED';
    }>;
    mitigationBlocks?: Array<{
      type: 'BULLISH' | 'BEARISH';
      index: number;
      time: number;
      zoneLow: number;
      zoneHigh: number;
    }>;
    fairValueGaps: FairValueGap[];
    inverseFairValueGaps?: Array<{
      type: 'BULLISH' | 'BEARISH';
      index: number;
      time: number;
      gapLow: number;
      gapHigh: number;
      midpoint: number;
      invertedAtIndex: number;
    }>;
    liquidityPools: LiquidityPool[];
    equalHighs?: number[];
    equalLows?: number[];
    recentSweep: {
      type: 'BSL_SWEEP_BEARISH' | 'SSL_SWEEP_BULLISH' | 'NONE';
      level: number | null;
      barsAgo: number | null;
    };
    displacement?: {
      detected: boolean;
      direction: 'BULLISH' | 'BEARISH' | 'NONE';
      bodyAtr: number;
      closePositionPct: number;
    };
    inducement?: {
      type: 'BULLISH_IDM' | 'BEARISH_IDM' | 'NONE';
      level: number | null;
      swept: boolean;
      note: string;
    };
    dealingRange?: {
      high: number;
      low: number;
      equilibrium: number;
      oteBullLow: number;
      oteBullHigh: number;
      oteBearLow: number;
      oteBearHigh: number;
    } | null;
    premiumDiscount: {
      zone: 'PREMIUM' | 'EQUILIBRIUM' | 'DISCOUNT';
      pctInRange: number;
      rangeHigh: number;
      rangeLow: number;
    } | null;
  };
}

export interface TwelveFactorItem {
  index: number;
  name: string;
  rawValue: string;
  thresholdRule: string;
  vote: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  score: number; // -1 to +1
  weight: number;
  weightedContribution: number;
  evidence: string;
}

export interface ChartViewModuleItem {
  index: number;
  name: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  summary: string;
  metrics: string;
}

export interface StructuredSignal {
  engineId: EngineId | 'consensus';
  engineName: string;
  methodology: string;
  asset: string;
  direction: Direction;
  tradeDecision?: TradeDecision;
  decisionRationale?: {
    whySelected: string;
    retestZoneNote: string | null;
    requiredConfirmation: string | null;
    noTradeReason: string | null;
  };
  strategyId?: string;
  strategyName?: string;
  publicMethodologyDisclosure?: string;
  executionPlan?: {
    theoreticalChartEntry: number | null;
    estimatedSpreadPrice: number;
    estimatedSpreadPips: number;
    estimatedSlippagePrice: number;
    estimatedSlippagePips: number;
    executableBrokerEntry: number | null;
    effectiveRiskAfterCosts: number | null;
    netRiskToRewardTp1: number | null;
    netRiskToRewardTp2: number | null;
    quoteCurrency: string;
    executionConditionsNote: string;
  };
  signalQuality?: {
    directionalAgreement: { score: number; label: string; detail: string };
    setupQuality: { score: number; label: string; detail: string };
    confirmationQuality: { score: number; label: string; detail: string };
    executionFeasibility: { score: number; label: string; detail: string };
    historicalProbability: {
      value: number | null;
      calibrated: boolean;
      sampleSize: number;
      detail: string;
    };
  };
  signalType: SignalType;
  timeframe: Timeframe;
  timeframeLabel: string;
  currentMarketPrice: number;
  entryPrice: number | null;
  entryZone: { low: number; high: number } | null;
  stopLoss: number | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  takeProfit3: number | null;
  riskToReward: number | null;
  directionalProbability: number | null; // null unless empirically calibrated
  probabilityCalibration: {
    calibrated: boolean;
    sampleSize: number;
    brierScore: number | null;
    method: string;
    note: string;
  };
  signalStrengthScore: number; // -100 to +100 deterministic model score (NOT a win probability!)
  marketStructure: string;
  liquidityAnalysis: string;
  momentum: string;
  multiTimeframeConfirmation: {
    higherTimeframe: Timeframe | null;
    htfTrend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNAVAILABLE';
    aligned: boolean;
    summary: string;
  };
  signalInvalidation: string;
  dataSource: {
    provider: string;
    mappedSymbol: string;
    timestamp: string;
    timezone: string;
    delaySeconds: number;
    isProxy: boolean;
    disclaimer: string;
  };
  signalExpiration: string;
  reasonForSignal: string;
  marketRegime: MarketRegime;
  detailedRegime?: DetailedMarketRegime;
  // Engine-specific transparent breakdowns
  twelveFactors?: TwelveFactorItem[];
  chartViewModules?: ChartViewModuleItem[];
  sessionContext?: {
    activeSession: string;
    utcHour: number;
    liquidityExpectation: 'LOW' | 'MODERATE' | 'HIGH';
    newsRiskNote: string;
  };
  trenalyClassification?: {
    marketClass: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
    patterns: Array<{ name: string; bias: string; description: string; keyLevel: number }>;
    oosValidationSummary: string;
  };
  smcDetails?: {
    lastEvent: string;
    lastEventLevel: number | null;
    activeOrderBlocks: number;
    unmitigatedFvgs: number;
    inverseFvgs?: number;
    breakerBlocks?: number;
    mitigationBlocks?: number;
    recentSweep: string;
    premiumDiscount: string;
    inducement?: string;
    displacement?: string;
  };
  keyChecklist?: Array<{ label: string; value: string; status: 'bullish' | 'bearish' | 'neutral' | 'warning' }>;
  signalState?: SignalLifecycleState;
  executionStatus?: 'OK' | 'ERROR';
  executionError?: string;
}

export interface MultiTimeframeRow {
  timeframe: Timeframe;
  label: string;
  role: string;
  available: boolean;
  error?: string;
  lastClose: number | null;
  lastCandleTime: string | null;
  trend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNAVAILABLE';
  structureSequence: string;
  emaAlignment: string;
  smcEvent: string;
  regime: MarketRegime | null;
  detailedRegime: DetailedMarketRegime | null;
  rsi14: number | null;
  adx14: number | null;
  atrPct: number | null;
  breakoutStatus: string;
  recentSweep: string;
  premiumDiscount: string;
}

export interface MultiTimeframeConflict {
  higherTf: Timeframe;
  lowerTf: Timeframe;
  higherTrend: string;
  lowerTrend: string;
  severity: 'MAJOR' | 'MODERATE';
  explanation: string;
}

export interface MultiTimeframeAnalysis {
  symbol: string;
  displayPair: string;
  provider: ProviderId;
  hierarchyId: string;
  hierarchyName: string;
  hierarchyDescription: string;
  fetchedAt: string;
  rows: MultiTimeframeRow[];
  alignmentScore: number; // 0..100
  bullishCount: number;
  bearishCount: number;
  sidewaysCount: number;
  unavailableCount: number;
  dominantBias: 'BULLISH' | 'BEARISH' | 'CONFLICTED' | 'SIDEWAYS';
  conflicts: MultiTimeframeConflict[];
  summary: string;
}

export interface ConsensusAnalysis {
  batchId: string;
  verdict: ConsensusVerdict;
  signal: StructuredSignal;
  engines: StructuredSignal[];
  agreement: {
    buyCount: number;
    sellCount: number;
    waitCount: number;
    totalEngines: number;
    rawAgreementRatio: number;
    effectiveIndependentEngines: number; // Kish's N_eff accounting for strategy correlation
    effectiveAgreementDirection: Direction;
    correlationNote: string;
  };
  correlationMatrix: {
    engineIds: EngineId[];
    labels: string[];
    values: number[][];
  };
  dispersion: {
    entrySpreadAbs: number | null;
    entrySpreadAtr: number | null;
    stopLossQuality: 'SOLID' | 'TIGHT' | 'WIDE' | 'NONE';
    tpFeasibilityNote: string;
  };
  dataFreshness: {
    fresh: boolean;
    ageSeconds: number;
    warning: string | null;
  };
  historicalWeightingNote: string;
  savedSignalIds?: number[];
  duplicateSkipped?: boolean;
  riskGuardrailBlocked?: boolean;
  riskGuardrailReason?: string;
  paperExecution?: {
    executed: boolean;
    reason: string;
    tradeId: number | null;
    duplicatePrevented: boolean;
    executionMode: 'PAPER_SIMULATION_ONLY';
  };
}

export interface VisionOverlayBox {
  label: string;
  type: 'CHART_BOUNDS' | 'ORDER_BLOCK_BULL' | 'ORDER_BLOCK_BEAR' | 'FVG_BULL' | 'FVG_BEAR' | 'LIQUIDITY_BSL' | 'LIQUIDITY_SSL' | 'SWING_HIGH' | 'SWING_LOW' | 'MSS_BOS' | 'ENTRY_ZONE' | 'STOP_LOSS' | 'TAKE_PROFIT';
  xPct: number; // 0-100
  yPct: number; // 0-100
  wPct: number; // 0-100
  hPct: number; // 0-100
  priceLabel?: string;
}

export interface VisionPipelineResult {
  analysisId: number | null;
  imageMeta: {
    sha256: string;
    mimeType: string;
    sizeBytes: number;
    filename: string;
  };
  steps: Array<{
    step: number;
    title: string;
    status: 'completed' | 'warning' | 'needs_input' | 'unavailable';
    summary: string;
    details?: string[];
  }>;
  extraction: {
    platformGuess: string;
    detectedSymbol: string | null;
    resolvedSymbol: string | null;
    symbolConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNREADABLE';
    detectedTimeframe: string | null;
    resolvedTimeframe: Timeframe | null;
    timeframeConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNREADABLE';
    chartType: string;
    visibleIndicators: string[];
    visiblePriceLabels: number[];
    screenshotLastPrice: number | null;
    candleObservations: string[];
    missingOrUnreadable: string[];
    needsUserInput: boolean;
    requestedFields: string[];
    uncertaintyStatement: string;
  };
  liveComparison: {
    available: boolean;
    provider: string | null;
    mappedSymbol: string | null;
    livePrice: number | null;
    liveTimestamp: string | null;
    screenshotPrice: number | null;
    deltaAbs: number | null;
    deltaPct: number | null;
    staleWarning: string | null;
    error: string | null;
  };
  targetMode: 'single' | 'all_six';
  targetEngine: EngineId | 'all_six';
  visionChartViewsModules: ChartViewModuleItem[];
  tradeEyesVision: {
    overlays: VisionOverlayBox[];
    swingHighs: string[];
    swingLows: string[];
    orderBlocks: string[];
    fairValueGaps: string[];
    liquidityPools: string[];
    liquiditySweeps: string[];
    marketStructureShifts: string[];
    decision: Direction;
    entryZoneText: string;
    stopLossText: string;
    takeProfitText: string;
    caveat: string;
  };
  screenshotAssessment: {
    verdict: 'BUY' | 'SELL' | 'NO TRADE';
    instrumentDetected: string | null;
    timeframeDetected: string | null;
    marketStructure: string;
    trendDirection: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNCLEAR';
    supportResistanceLevels: string[];
    breakoutsAndRetests: string;
    priceRejection: string;
    observedChartFacts: string[];
    aiInterpretations: string[];
    entryZone: string | null;
    stopLoss: string | null;
    takeProfitLevels: string[];
    riskToRewardEstimate: string | null;
    confirmationConditions: string[];
    reasonsToAvoid: string[];
    visualConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
    visualConfidenceReason: string;
    historicalChartNotice: string;
  };
  engineResults: StructuredSignal[];
  consensus: ConsensusAnalysis | null;
  aiSynthesis: string;
}

export type PaperPositionSizingMode = 'risk_percent' | 'fixed_lot' | 'fixed_usd';

export type PaperTradeStatus =
  | 'OPEN'
  | 'CLOSED_WIN'
  | 'CLOSED_LOSS'
  | 'CLOSED_AMBIGUOUS'
  | 'CLOSED_MANUAL'
  | 'EXPIRED'
  | 'REJECTED';

export type PaperTradeOutcome =
  | 'OPEN'
  | 'TP_HIT'
  | 'SL_HIT'
  | 'AMBIGUOUS'
  | 'EXPIRED'
  | 'INVALIDATED'
  | 'REJECTED'
  | 'MANUAL_CLOSE';

export interface PaperEngineConfigDTO {
  id: number;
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
  lastTickAt: string | null;
  lastFeedStatus: 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED' | 'IDLE';
  lastFeedError: string | null;
  updatedByEmail: string | null;
  updatedAt: string;
  executionMode: 'PAPER_SIMULATION_ONLY';
}

export interface PaperTradeDTO {
  id: number;
  signalId: number | null;
  batchId: string;
  dedupKey: string;
  symbol: string;
  timeframe: string;
  engineId: string;
  strategyId: string;
  strategyName: string;
  direction: 'BUY' | 'SELL';
  tradeDecision: string;
  status: PaperTradeStatus;
  outcome: PaperTradeOutcome;
  requestedEntryPrice: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  takeProfit2: number | null;
  takeProfit3: number | null;
  currentPrice: number;
  exitPrice: number | null;
  lotSize: number;
  units: number;
  riskAmountUsd: number;
  spreadPipsApplied: number;
  slippagePipsApplied: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number | null;
  realizedR: number | null;
  plannedRiskToReward: number | null;
  realizedRiskToReward: number | null;
  highestPriceSeen: number;
  lowestPriceSeen: number;
  mfeUsd: number;
  maeUsd: number;
  ambiguousReason: string | null;
  gapOrSlippageNote: string | null;
  marketConditions: Record<string, unknown>;
  dataProvider: string;
  mappedSymbol: string;
  signalTimestamp: string;
  openedAt: string;
  lastPriceUpdatedAt: string;
  closedAt: string | null;
  durationSeconds: number | null;
  executionMode: 'PAPER_SIMULATION_ONLY';
}

export interface PaperEngineLogDTO {
  id: number;
  level: 'INFO' | 'WARN' | 'ERROR';
  eventType: string;
  symbol: string | null;
  timeframe: string | null;
  tradeId: number | null;
  signalId: number | null;
  message: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface PaperAccuracyBreakdownRow {
  key: string;
  label: string;
  completedTrades: number;
  wins: number;
  losses: number;
  ambiguous: number;
  openTrades: number;
  rejected: number;
  winRate: number | null;
  lossRate: number | null;
  profitFactor: number | null;
  netPnlUsd: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  avgWinUsd: number | null;
  avgLossUsd: number | null;
  avgRewardToRisk: number | null;
  expectancyR: number | null;
  sufficientSample: boolean;
}

export interface PaperStrategyComparison {
  minSampleRequired: number;
  sufficientStrategiesCount: number;
  hasSufficientComparison: boolean;
  strongestStrategy: {
    strategyId: string;
    strategyName: string;
    completedTrades: number;
    winRate: number | null;
    profitFactor: number | null;
    netPnlUsd: number;
    expectancyR: number | null;
  } | null;
  weakestStrategy: {
    strategyId: string;
    strategyName: string;
    completedTrades: number;
    winRate: number | null;
    profitFactor: number | null;
    netPnlUsd: number;
    expectancyR: number | null;
  } | null;
  insufficiencyNote: string | null;
  strategies: PaperAccuracyBreakdownRow[];
}

export interface PaperAccuracyAnalyticsDTO {
  executionMode: 'PAPER_SIMULATION_ONLY';
  startingCapitalUsd: number;
  virtualEquityUsd: number;
  totalTradesRecorded: number;
  completedTrades: number;
  wins: number;
  losses: number;
  ambiguousCount: number;
  openTrades: number;
  rejectedTrades: number;
  expiredSignals: number;
  noTradeSignals: number;
  winRate: number | null;
  lossRate: number | null;
  profitFactor: number | null;
  netSimulatedPnlUsd: number;
  unrealizedPnlUsd: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  avgWinUsd: number | null;
  avgLossUsd: number | null;
  avgRewardToRisk: number | null;
  expectancyUsd: number | null;
  expectancyR: number | null;
  byInstrument: PaperAccuracyBreakdownRow[];
  byTimeframe: PaperAccuracyBreakdownRow[];
  byStrategy: PaperAccuracyBreakdownRow[];
  byEngine: PaperAccuracyBreakdownRow[];
  strategyComparison: PaperStrategyComparison;
}
