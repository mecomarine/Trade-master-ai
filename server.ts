import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';

import { INSTRUMENTS, resolveInstrumentSpec, TIMEFRAME_MAP } from './src/shared/instruments.ts';
import {
  BREAKOUT_RETEST_CRITERIA,
  EDUCATIONAL_DISCLAIMER,
  ENGINE_STRATEGY_PROFILES,
  FIBONACCI_RATIOS_SPEC,
  MARKET_REGIME_SPECS,
  PRICE_ACTION_SPECS,
  SMC_CONCEPTS,
  SR_METHODS_SPEC,
  STRATEGY_CURRICULA,
  TREND_INDICATORS_SPEC,
} from './src/shared/strategyKnowledge.ts';
import type { EngineId, ProviderId, Timeframe } from './src/shared/types.ts';
import {
  checkProviderHealth,
  getMarketData,
  getMarketOverviewQuotes,
  MarketDataUnavailableError,
} from './src/server/marketData.ts';
import { discoverAllInstruments, fetchCrossPairBasis } from './src/server/discovery.ts';
import { MTF_HIERARCHY_PRESETS, runMultiTimeframeAnalysis } from './src/server/mtf.ts';
import { computeQuantSnapshot, runQuantUnitTests } from './src/server/quantBridge.ts';
import { ENGINE_CATALOG, ENGINE_IDS, runConsensusEngine, runSingleEngine } from './src/server/engines.ts';
import { runHistoricalBacktest } from './src/server/backtest.ts';
import { calculateRisk } from './src/server/risk.ts';
import { runChartVisionPipeline } from './src/server/vision.ts';
import {
  optionalAuth,
  recordAuditLog,
  requireAuth,
  requireRole,
  type AuthRequest,
} from './src/server/auth.ts';
import {
  appendSignalOutcomeEvaluation,
  computePerformanceSummary,
  createNotificationRule,
  deleteNotificationRule,
  getOrInitRiskProfile,
  getSignalById,
  getWatchlist,
  listAuditLogs,
  listBacktestRuns,
  listChartAnalyses,
  listNotificationLogs,
  listNotificationRules,
  listSignals,
  listStrategyLabRuns,
  loadCalibrationForPair,
  removeWatchlistItem,
  saveBacktestRun,
  saveChartAnalysisRecord,
  saveImmutableSignalBatch,
  saveStrategyLabRun,
  updateRiskProfile,
  updateUserPreferences,
  upsertWatchlistItem,
} from './src/server/dbRepo.ts';
import { dispatchMatchingAlerts } from './src/server/notifications.ts';
import { isDatabaseConfigured } from './src/db/index.ts';

const TIMEFRAME_ENUM = z.enum(['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w']);
const PROVIDER_ENUM = z.enum(['auto', 'yahoo', 'binance', 'coinbase', 'kraken', 'twelvedata']);
const ENGINE_ENUM = z.enum([
  'minute_fx',
  'signals_trading',
  'gold_hunterz',
  'chart_views',
  'trenaly',
  'trade_eyes',
]);

function parseSymbol(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const spec = resolveInstrumentSpec(raw);
  return spec ? spec.symbol : null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.mimetype);
    if (!ok) {
      cb(new Error('Only PNG, JPEG, or WebP chart screenshots are allowed.'));
      return;
    }
    cb(null, true);
  },
});

async function evaluateSignalForwardPrice(signalId: number) {
  const sig = await getSignalById(signalId);
  if (!sig) throw new Error('Signal not found.');
  if (sig.direction === 'WAIT' || sig.entryPrice === null || sig.stopLoss === null || sig.takeProfit1 === null) {
    return { updated: sig, note: 'WAIT / non-actionable signal requires no price execution audit.' };
  }
  const tf = (TIMEFRAME_ENUM.safeParse(sig.timeframe).success ? sig.timeframe : '15m') as Timeframe;
  const md = await getMarketData(sig.symbol, tf, 'auto', { extendedHistory: true, bypassCache: true });
  const sigEpoch = Math.floor(new Date(sig.signalTimestamp).getTime() / 1000);
  const subsequent = md.candles.filter((c) => c.time > sigEpoch);

  if (subsequent.length === 0) {
    return {
      updated: sig,
      note: 'No closed candles strictly after the signal timestamp yet. Re-evaluate once subsequent bars form.',
    };
  }

  const entry = sig.entryPrice;
  const sl = sig.stopLoss;
  const tp1 = sig.takeProfit1;
  const tp2 = sig.takeProfit2 ?? tp1;
  const tp3 = sig.takeProfit3 ?? tp2;
  const risk = Math.abs(entry - sl);
  const isBuy = sig.direction === 'BUY';

  let maxHigh = subsequent[0].high;
  let minLow = subsequent[0].low;
  let newOutcome = sig.outcome === 'NO_TRADE' ? 'OPEN' : sig.outcome;

  for (const bar of subsequent) {
    if (bar.high > maxHigh) maxHigh = bar.high;
    if (bar.low < minLow) minLow = bar.low;
    if (newOutcome === 'OPEN') {
      if (isBuy) {
        // Conservative ordering: check SL before TP within the same bar
        if (bar.low <= sl) newOutcome = 'SL_HIT';
        else if (bar.high >= tp3) newOutcome = 'TP3_HIT';
        else if (bar.high >= tp2) newOutcome = 'TP2_HIT';
        else if (bar.high >= tp1) newOutcome = 'TP1_HIT';
      } else {
        if (bar.high >= sl) newOutcome = 'SL_HIT';
        else if (bar.low <= tp3) newOutcome = 'TP3_HIT';
        else if (bar.low <= tp2) newOutcome = 'TP2_HIT';
        else if (bar.low <= tp1) newOutcome = 'TP1_HIT';
      }
    } else if (newOutcome === 'TP1_HIT') {
      if (isBuy && bar.high >= tp3) newOutcome = 'TP3_HIT';
      else if (isBuy && bar.high >= tp2) newOutcome = 'TP2_HIT';
      else if (!isBuy && bar.low <= tp3) newOutcome = 'TP3_HIT';
      else if (!isBuy && bar.low <= tp2) newOutcome = 'TP2_HIT';
    } else if (newOutcome === 'TP2_HIT') {
      if (isBuy && bar.high >= tp3) newOutcome = 'TP3_HIT';
      else if (!isBuy && bar.low <= tp3) newOutcome = 'TP3_HIT';
    }
  }

  const mfePrice = isBuy ? maxHigh - entry : entry - minLow;
  const maePrice = isBuy ? entry - minLow : maxHigh - entry;
  const mfeR = risk > 0 ? Number((Math.max(0, mfePrice) / risk).toFixed(2)) : null;
  const maeR = risk > 0 ? Number((Math.max(0, maePrice) / risk).toFixed(2)) : null;

  const updated = await appendSignalOutcomeEvaluation({
    signalId: sig.id,
    previousOutcome: sig.outcome,
    newOutcome,
    subsequentHigh: maxHigh,
    subsequentLow: minLow,
    mfePrice: Number(mfePrice.toFixed(5)),
    maePrice: Number(maePrice.toFixed(5)),
    mfeR,
    maeR,
    lastEvaluatedPrice: md.currentPrice,
    candlesInspected: subsequent.length,
    providerUsed: `${md.meta.provider} (${md.meta.mappedSymbol})`,
  });

  return { updated, note: `Inspected ${subsequent.length} subsequent verified candles.` };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (iframe-compatible: no X-Frame-Options: DENY)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const generalLimiter = rateLimit({
    windowMs: 60_000,
    max: 160,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  });

  const heavyLimiter = rateLimit({
    windowMs: 60_000,
    max: 24,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded for heavy quantitative/vision computation.' },
  });

  app.use('/api', generalLimiter);

  // ── Health & Configuration Status (No secrets ever leaked!) ──
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'TRADEMASTER AI', timestamp: new Date().toISOString() });
  });

  app.get('/api/providers/health', async (_req, res) => {
    try {
      const providers = await checkProviderHealth();
      res.json({ providers, checkedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/config/status', (_req, res) => {
    res.json({
      executionSafety: {
        liveAutoTradingEnabled: false,
        withdrawalPermissionsRequested: false,
        allowedModes: ['analysis_only', 'paper_trading'],
      },
      integrations: [
        {
          key: 'GEMINI_API_KEY',
          label: 'Gemini Vision API (gemini-4-hydrogen)',
          configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
          required: true,
          scope: 'Chart screenshot 11-step analysis (ChartViews & Trade Eyes)',
        },
        {
          key: 'TWELVEDATA_API_KEY',
          label: 'Twelve Data Spot FX & Metals',
          configured: Boolean(process.env.TWELVEDATA_API_KEY?.trim()),
          required: false,
          scope: 'Optional spot XAU/USD & FX upgrade over public Yahoo COMEX/FX feeds',
        },
        {
          key: 'ALPHAVANTAGE_API_KEY',
          label: 'Alpha Vantage Macro/FX',
          configured: Boolean(process.env.ALPHAVANTAGE_API_KEY?.trim()),
          required: false,
          scope: 'Optional backup macro & FX feed',
        },
        {
          key: 'POLYGON_API_KEY',
          label: 'Polygon.io Market Data',
          configured: Boolean(process.env.POLYGON_API_KEY?.trim()),
          required: false,
          scope: 'Optional institutional indices & FX feed',
        },
        {
          key: 'TELEGRAM_BOT_TOKEN',
          label: 'Telegram Bot Alerts',
          configured: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()),
          required: false,
          scope: 'Optional consensus signal dispatch to Telegram',
        },
        {
          key: 'RESEND_API_KEY',
          label: 'Email Alert Delivery (Resend)',
          configured: Boolean(process.env.RESEND_API_KEY?.trim()),
          required: false,
          scope: 'Optional transactional email alert delivery',
        },
      ],
      persistenceReady: isDatabaseConfigured(),
      quantRuntime: 'Python 3.11 (quant_engine/indicators.py)',
      engineCatalog: ENGINE_CATALOG,
    });
  });

  // ── Market Data & Universal Dynamic Discovery Endpoints ──
  app.get('/api/market/instruments', (_req, res) => {
    res.json({ instruments: INSTRUMENTS, engines: ENGINE_CATALOG });
  });

  app.get('/api/market/discover', async (req, res) => {
    try {
      const refresh = req.query.refresh === 'true';
      const catalogue = await discoverAllInstruments(refresh);

      const search = typeof req.query.search === 'string' ? req.query.search.trim().toUpperCase() : '';
      const assetClass = typeof req.query.assetClass === 'string' ? req.query.assetClass.trim().toLowerCase() : 'all';
      const subClass = typeof req.query.subClass === 'string' ? req.query.subClass.trim().toLowerCase() : 'all';
      const provider = typeof req.query.provider === 'string' ? req.query.provider.trim().toLowerCase() : 'all';
      const quote = typeof req.query.quote === 'string' ? req.query.quote.trim().toUpperCase() : 'ALL';
      const limit = Math.min(250, Math.max(1, Number(req.query.limit ?? 80) || 80));
      const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);

      let filtered = catalogue.instruments;
      if (assetClass && assetClass !== 'all') {
        filtered = filtered.filter((i) => i.assetClass === assetClass);
      }
      if (subClass && subClass !== 'all') {
        filtered = filtered.filter((i) => i.subClass.toLowerCase() === subClass);
      }
      if (provider && provider !== 'all') {
        filtered = filtered.filter(
          (i) => i.providerId === provider || i.alternateProviders.some((a) => a.providerId === provider)
        );
      }
      if (quote && quote !== 'ALL') {
        filtered = filtered.filter((i) => i.quoteCurrency.toUpperCase() === quote);
      }
      if (search) {
        const clean = search.replace(/[^A-Z0-9/]/g, '');
        const noSlash = clean.replace(/\//g, '');
        filtered = filtered.filter(
          (i) =>
            i.symbol.includes(noSlash) ||
            i.displayPair.toUpperCase().includes(clean) ||
            i.name.toUpperCase().includes(search) ||
            i.baseCurrency.toUpperCase().includes(noSlash)
        );
      }

      res.json({
        discoveredAt: catalogue.discoveredAt,
        cached: catalogue.cached,
        totalCount: catalogue.totalCount,
        filteredCount: filtered.length,
        limit,
        offset,
        countsByClass: catalogue.countsByClass,
        countsByProvider: catalogue.countsByProvider,
        providerStatuses: catalogue.providerStatuses,
        instruments: filtered.slice(offset, offset + limit),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/market/basis', async (req, res) => {
    try {
      const base = typeof req.query.base === 'string' ? req.query.base : 'BTC';
      const result = await fetchCrossPairBasis(base);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ── Multi-Timeframe Hierarchical Analysis Endpoints ──
  app.get('/api/mtf/presets', (_req, res) => {
    res.json({ presets: MTF_HIERARCHY_PRESETS });
  });

  const mtfSchema = z.object({
    symbol: z.string().min(2).max(20),
    provider: PROVIDER_ENUM.default('auto'),
    hierarchyId: z.string().max(64).default('institutional_top_down'),
    customTimeframes: z.array(TIMEFRAME_ENUM).min(2).max(8).optional(),
  });

  app.post('/api/mtf/analyze', heavyLimiter, async (req, res) => {
    const parsed = mtfSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid multi-timeframe request.', details: parsed.error.flatten() });
    }
    const symbol = parseSymbol(parsed.data.symbol);
    if (!symbol) return res.status(400).json({ error: `Unsupported symbol: ${parsed.data.symbol}` });
    try {
      const analysis = await runMultiTimeframeAnalysis({
        symbol,
        provider: parsed.data.provider as ProviderId,
        hierarchyId: parsed.data.hierarchyId,
        customTimeframes: parsed.data.customTimeframes,
      });
      res.json({ analysis });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Permanent Strategy Knowledge System & 15-Lesson Operational Lab ──
  app.get('/api/strategies/knowledge', async (_req, res) => {
    try {
      const labRuns = await listStrategyLabRuns(40);
      res.json({
        disclaimer: EDUCATIONAL_DISCLAIMER,
        smcConcepts: SMC_CONCEPTS,
        priceActionSpecs: PRICE_ACTION_SPECS,
        trendIndicators: TREND_INDICATORS_SPEC,
        srMethods: SR_METHODS_SPEC,
        breakoutRetestCriteria: BREAKOUT_RETEST_CRITERIA,
        fibonacciRatios: FIBONACCI_RATIOS_SPEC,
        marketRegimes: MARKET_REGIME_SPECS,
        curricula: STRATEGY_CURRICULA,
        engineProfiles: ENGINE_STRATEGY_PROFILES,
        labRuns,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const strategyOosSchema = z.object({
    strategyId: z.string().min(2).max(64),
    symbol: z.string().min(2).max(20),
    timeframe: TIMEFRAME_ENUM.default('1h'),
    provider: PROVIDER_ENUM.default('auto'),
    spreadPips: z.number().min(0).max(200).optional(),
    slippagePips: z.number().min(0).max(50).optional(),
  });

  app.post('/api/strategies/test-oos', heavyLimiter, optionalAuth, async (req: AuthRequest, res) => {
    const parsed = strategyOosSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid strategy OOS test request.', details: parsed.error.flatten() });
    }
    const curriculum = STRATEGY_CURRICULA.find((c) => c.id === parsed.data.strategyId);
    if (!curriculum) {
      return res.status(400).json({ error: `Unknown strategyId: ${parsed.data.strategyId}` });
    }
    const spec = resolveInstrumentSpec(parsed.data.symbol);
    if (!spec) {
      return res.status(400).json({ error: `Unsupported symbol: ${parsed.data.symbol}` });
    }

    try {
      const md = await getMarketData(spec.symbol, parsed.data.timeframe, parsed.data.provider as ProviderId, {
        extendedHistory: true,
      });
      const spreadPips = parsed.data.spreadPips ?? spec.typicalSpreadPips;
      const slippagePips = parsed.data.slippagePips ?? Number((spec.typicalSpreadPips * 0.25).toFixed(2));
      const bt = await runHistoricalBacktest({
        engineId: curriculum.primaryEngineId,
        symbol: spec.symbol,
        timeframe: parsed.data.timeframe,
        candles: md.candles,
        meta: md.meta,
        spreadPips,
        commissionPerLot: spec.assetClass === 'forex' ? 7.0 : 4.0,
        slippagePips,
        riskPerTradePct: 0.5,
        inSampleRatio: 0.6,
        targetTp: 'tp1',
      });

      const savedBacktestId = await saveBacktestRun(req.appUser?.uid ?? null, bt);
      const savedLabRun = await saveStrategyLabRun({
        userUid: req.appUser?.uid ?? null,
        strategyId: curriculum.id,
        engineId: curriculum.primaryEngineId,
        symbol: spec.symbol,
        timeframe: parsed.data.timeframe,
        dataProvider: md.meta.provider,
        mappedSymbol: md.meta.mappedSymbol,
        runType: 'oos_validation',
        passedGate: bt.productionReady,
        totalTrades: bt.totalTrades,
        oosTrades: bt.oosTotalTrades,
        oosWinRate: bt.oosWinRate,
        oosProfitFactor: bt.oosProfitFactor,
        oosExpectancyR: bt.oosExpectancyR,
        maxDrawdownPct: bt.maxDrawdownPct,
        summaryNote: bt.productionReady
          ? `PASSED OOS readiness gate (${bt.oosTotalTrades} OOS trades, PF ${bt.oosProfitFactor}, WR ${(bt.oosWinRate * 100).toFixed(1)}%).`
          : `NOT READY: ${bt.readinessReasons.slice(0, 2).join(' ')}`,
        regimeStats: bt.regimeBreakdown as unknown as Record<string, unknown>,
      });

      await recordAuditLog({
        req,
        action: 'STRATEGY_OOS_TEST',
        resource: `${curriculum.id}:${spec.symbol}:${parsed.data.timeframe}`,
        details: {
          backtestId: savedBacktestId,
          labRunId: savedLabRun?.id ?? null,
          oosTrades: bt.oosTotalTrades,
          passedGate: bt.productionReady,
        },
      });

      res.json({ backtestId: savedBacktestId, labRun: savedLabRun, backtest: bt });
    } catch (err) {
      if (err instanceof MarketDataUnavailableError) {
        return res.status(503).json({ code: 'DATA_UNAVAILABLE', error: err.message });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/market/overview', async (req, res) => {
    try {
      const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols.split(',') : undefined;
      const quotes = await getMarketOverviewQuotes(rawSymbols);
      res.json({ quotes, fetchedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/market/candles', async (req, res) => {
    const symbol = parseSymbol(req.query.symbol ?? 'XAUUSD');
    if (!symbol) return res.status(400).json({ error: 'Invalid or unsupported instrument symbol.' });
    const tfParse = TIMEFRAME_ENUM.safeParse(req.query.timeframe ?? '15m');
    if (!tfParse.success) return res.status(400).json({ error: 'Invalid timeframe.' });
    const provParse = PROVIDER_ENUM.safeParse(req.query.provider ?? 'auto');
    if (!provParse.success) return res.status(400).json({ error: 'Invalid provider.' });

    try {
      const md = await getMarketData(symbol, tfParse.data, provParse.data);
      const snap = md.candles.length >= 30 ? await computeQuantSnapshot(md.candles, true) : null;
      res.json({ market: md, quant: snap });
    } catch (err) {
      if (err instanceof MarketDataUnavailableError) {
        return res.status(503).json({
          code: 'DATA_UNAVAILABLE',
          error: err.message,
          symbol: err.symbol,
          providersTried: err.providerTried,
        });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Multi-Engine Live Analysis & Consensus ──
  const runAnalysisSchema = z.object({
    symbol: z.string().min(2).max(16),
    timeframe: TIMEFRAME_ENUM.default('15m'),
    provider: PROVIDER_ENUM.default('auto'),
    persist: z.boolean().default(true),
    engineId: ENGINE_ENUM.optional(),
  });

  app.post('/api/analysis/run', heavyLimiter, optionalAuth, async (req: AuthRequest, res) => {
    const parsed = runAnalysisSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid analysis request.', details: parsed.error.flatten() });
    }
    const symbol = parseSymbol(parsed.data.symbol);
    if (!symbol) return res.status(400).json({ error: `Unsupported symbol: ${parsed.data.symbol}` });

    const { timeframe, provider, persist } = parsed.data;
    try {
      const md = await getMarketData(symbol, timeframe, provider as ProviderId, { bypassCache: true });
      if (md.candles.length < 30) {
        return res.status(503).json({
          code: 'DATA_UNAVAILABLE',
          error: `Only ${md.candles.length} candles returned for ${symbol} (${timeframe}). Minimum 30 required; signal generation blocked.`,
        });
      }

      const htf = TIMEFRAME_MAP[timeframe].htf;
      let htfSnap = null;
      if (htf) {
        try {
          const htfMd = await getMarketData(symbol, htf, provider as ProviderId);
          if (htfMd.candles.length >= 30) {
            htfSnap = await computeQuantSnapshot(htfMd.candles, false);
          }
        } catch {
          htfSnap = null;
        }
      }

      const [snap, calibration] = await Promise.all([
        computeQuantSnapshot(md.candles, true),
        loadCalibrationForPair(symbol, timeframe),
      ]);

      const ctx = {
        symbol,
        timeframe,
        meta: md.meta,
        snap,
        htfTimeframe: htf,
        htfSnap,
        calibrationByEngine: calibration,
      };

      const consensus = runConsensusEngine(ctx);

      if (persist && isDatabaseConfigured()) {
        try {
          const ids = await saveImmutableSignalBatch({
            userUid: req.appUser?.uid ?? null,
            consensus,
            sourceType: 'live_ohlc',
          });
          consensus.savedSignalIds = ids;
        } catch (dbErr) {
          console.error('Signal persist warning:', dbErr);
        }
      }

      if (req.appUser) {
        await dispatchMatchingAlerts({
          userUid: req.appUser.uid,
          userEmail: req.appUser.email,
          consensus,
        });
      }

      await recordAuditLog({
        req,
        action: 'ANALYSIS_RUN',
        resource: `${symbol}:${timeframe}`,
        details: {
          verdict: consensus.verdict,
          provider: md.meta.provider,
          mappedSymbol: md.meta.mappedSymbol,
          persistedCount: consensus.savedSignalIds?.length ?? 0,
        },
      });

      res.json({ market: md, quant: snap, consensus });
    } catch (err) {
      if (err instanceof MarketDataUnavailableError) {
        return res.status(503).json({
          code: 'DATA_UNAVAILABLE',
          error: `${err.message} Live-price-dependent signal generation has been blocked.`,
          symbol: err.symbol,
          providersTried: err.providerTried,
        });
      }
      console.error('Analysis error:', err);
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Chart Screenshot Vision 11-Step Pipeline (Gemini Vision + Live OHLC) ──
  app.post(
    '/api/vision/analyze',
    heavyLimiter,
    optionalAuth,
    (req, res, next) => {
      upload.single('chart')(req, res, (err) => {
        if (err) {
          return res.status(400).json({ error: (err as Error).message });
        }
        next();
      });
    },
    async (req: AuthRequest, res) => {
      if (!req.file) {
        return res.status(400).json({ error: 'Please upload a chart screenshot (PNG, JPEG, or WebP, max 8 MB).' });
      }
      if (!process.env.GEMINI_API_KEY?.trim()) {
        return res.status(503).json({
          code: 'GEMINI_KEY_MISSING',
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets. Vision chart analysis cannot execute.',
        });
      }

      const rawMode = String(req.body.targetMode ?? 'all_six');
      const targetMode: 'single' | 'all_six' = rawMode === 'single' ? 'single' : 'all_six';
      const rawEngine = String(req.body.targetEngine ?? 'chart_views');
      const targetEngine: EngineId | 'all_six' =
        targetMode === 'all_six'
          ? 'all_six'
          : ENGINE_IDS.includes(rawEngine as EngineId)
          ? (rawEngine as EngineId)
          : 'chart_views';

      const overrideSymbol =
        typeof req.body.overrideSymbol === 'string' && req.body.overrideSymbol.trim()
          ? req.body.overrideSymbol.trim().toUpperCase()
          : undefined;
      const tfOverrideParse =
        typeof req.body.overrideTimeframe === 'string' && req.body.overrideTimeframe.trim()
          ? TIMEFRAME_ENUM.safeParse(req.body.overrideTimeframe.trim())
          : null;
      const overrideTimeframe = tfOverrideParse?.success ? tfOverrideParse.data : undefined;
      const overrideNotes = typeof req.body.notes === 'string' ? req.body.notes.slice(0, 400) : undefined;

      try {
        const result = await runChartVisionPipeline({
          buffer: req.file.buffer,
          mimeType: req.file.mimetype,
          filename: req.file.originalname,
          targetMode,
          targetEngine,
          overrideSymbol,
          overrideTimeframe,
          overrideNotes,
          calibrationLoader: loadCalibrationForPair,
        });

        const recordId = await saveChartAnalysisRecord({
          userUid: req.appUser?.uid ?? null,
          imageSha256: result.imageMeta.sha256,
          mimeType: result.imageMeta.mimeType,
          fileSizeBytes: result.imageMeta.sizeBytes,
          targetMode,
          targetEngine,
          detectedSymbol: result.extraction.resolvedSymbol ?? result.extraction.detectedSymbol,
          detectedTimeframe: result.extraction.resolvedTimeframe ?? result.extraction.detectedTimeframe,
          livePriceAtAnalysis: result.liveComparison.livePrice,
          screenshotPriceDeltaPct: result.liveComparison.deltaPct,
          uncertaintyFlags: result.extraction.missingOrUnreadable,
          pipelineResult: result as unknown as Record<string, unknown>,
        });
        result.analysisId = recordId;

        if (result.consensus && isDatabaseConfigured()) {
          try {
            result.consensus.savedSignalIds = await saveImmutableSignalBatch({
              userUid: req.appUser?.uid ?? null,
              consensus: result.consensus,
              sourceType: 'chart_screenshot',
            });
          } catch (e) {
            console.error('Vision consensus signal save failed:', e);
          }
        }

        await recordAuditLog({
          req,
          action: 'VISION_CHART_ANALYZE',
          resource: result.extraction.resolvedSymbol ?? 'UNIDENTIFIED',
          details: {
            targetMode,
            targetEngine,
            sha256: result.imageMeta.sha256.slice(0, 12),
            deltaPct: result.liveComparison.deltaPct,
          },
        });

        res.json(result);
      } catch (err) {
        console.error('Vision pipeline error:', err);
        const msg = (err as Error).message || 'Vision analysis failed.';
        const status = msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID') ? 403 : msg.includes('RESOURCE_EXHAUSTED') ? 429 : 500;
        res.status(status).json({ error: msg });
      }
    }
  );

  app.get('/api/vision/history', async (_req, res) => {
    try {
      const rows = await listChartAnalyses(20);
      res.json({ analyses: rows });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Walk-Forward Historical Backtesting ──
  const backtestSchema = z.object({
    engineId: ENGINE_ENUM,
    symbol: z.string().min(2).max(16),
    timeframe: TIMEFRAME_ENUM.default('1h'),
    provider: PROVIDER_ENUM.default('auto'),
    spreadPips: z.number().min(0).max(200).default(1.5),
    commissionPerLot: z.number().min(0).max(50).default(7.0),
    slippagePips: z.number().min(0).max(50).default(0.4),
    riskPerTradePct: z.number().min(0.1).max(5).default(0.5),
    inSampleRatio: z.number().min(0.4).max(0.8).default(0.6),
    targetTp: z.enum(['tp1', 'tp2']).default('tp1'),
  });

  app.post('/api/backtest/run', heavyLimiter, optionalAuth, async (req: AuthRequest, res) => {
    const parsed = backtestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid backtest parameters.', details: parsed.error.flatten() });
    }
    const symbol = parseSymbol(parsed.data.symbol);
    if (!symbol) return res.status(400).json({ error: `Unsupported symbol: ${parsed.data.symbol}` });

    try {
      const md = await getMarketData(symbol, parsed.data.timeframe, parsed.data.provider as ProviderId, {
        extendedHistory: true,
      });
      const result = await runHistoricalBacktest({
        ...parsed.data,
        symbol,
        candles: md.candles,
        meta: md.meta,
      });

      const savedId = await saveBacktestRun(req.appUser?.uid ?? null, result);

      await recordAuditLog({
        req,
        action: 'BACKTEST_RUN',
        resource: `${parsed.data.engineId}:${symbol}:${parsed.data.timeframe}`,
        details: {
          savedId,
          totalTrades: result.totalTrades,
          oosTotalTrades: result.oosTotalTrades,
          productionReady: result.productionReady,
        },
      });

      res.json({ id: savedId, result });
    } catch (err) {
      if (err instanceof MarketDataUnavailableError) {
        return res.status(503).json({ code: 'DATA_UNAVAILABLE', error: err.message });
      }
      console.error('Backtest error:', err);
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/backtest/history', async (_req, res) => {
    try {
      const rows = await listBacktestRuns(30);
      res.json({ runs: rows });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const compareAllSchema = z.object({
    symbol: z.string().min(2).max(20),
    timeframe: TIMEFRAME_ENUM.default('1h'),
    provider: PROVIDER_ENUM.default('auto'),
    spreadPips: z.number().min(0).max(200).optional(),
    commissionPerLot: z.number().min(0).max(50).default(7.0),
    slippagePips: z.number().min(0).max(50).optional(),
    riskPerTradePct: z.number().min(0.1).max(5).default(0.5),
    inSampleRatio: z.number().min(0.4).max(0.8).default(0.6),
    targetTp: z.enum(['tp1', 'tp2']).default('tp1'),
    persistRuns: z.boolean().default(true),
  });

  app.post('/api/backtest/compare-all', heavyLimiter, optionalAuth, async (req: AuthRequest, res) => {
    const parsed = compareAllSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid comparison parameters.', details: parsed.error.flatten() });
    }
    const spec = resolveInstrumentSpec(parsed.data.symbol);
    if (!spec) return res.status(400).json({ error: `Unsupported symbol: ${parsed.data.symbol}` });

    try {
      const md = await getMarketData(spec.symbol, parsed.data.timeframe, parsed.data.provider as ProviderId, {
        extendedHistory: true,
      });
      const spreadPips = parsed.data.spreadPips ?? spec.typicalSpreadPips;
      const slippagePips = parsed.data.slippagePips ?? Number((spec.typicalSpreadPips * 0.25).toFixed(2));

      const comparisons = [];
      for (const engineId of ENGINE_IDS) {
        const result = await runHistoricalBacktest({
          engineId,
          symbol: spec.symbol,
          timeframe: parsed.data.timeframe,
          candles: md.candles,
          meta: md.meta,
          spreadPips,
          commissionPerLot: parsed.data.commissionPerLot,
          slippagePips,
          riskPerTradePct: parsed.data.riskPerTradePct,
          inSampleRatio: parsed.data.inSampleRatio,
          targetTp: parsed.data.targetTp,
        });
        let savedId: number | null = null;
        if (parsed.data.persistRuns) {
          savedId = await saveBacktestRun(req.appUser?.uid ?? null, result);
        }
        const profile = ENGINE_STRATEGY_PROFILES[engineId];
        comparisons.push({
          savedId,
          engineId,
          engineName: profile.engineName,
          strategyId: profile.primaryStrategyId,
          totalTrades: result.totalTrades,
          winningTrades: result.winningTrades,
          losingTrades: result.losingTrades,
          winRate: result.winRate,
          profitFactor: result.profitFactor,
          netReturnPct: result.netReturnPct,
          maxDrawdownPct: result.maxDrawdownPct,
          expectancyR: result.expectancyR,
          sharpeRatio: result.sharpeRatio,
          oosTotalTrades: result.oosTotalTrades,
          oosWinRate: result.oosWinRate,
          oosProfitFactor: result.oosProfitFactor,
          oosExpectancyR: result.oosExpectancyR,
          productionReady: result.productionReady,
          readinessReasons: result.readinessReasons,
          regimeBreakdown: result.regimeBreakdown,
        });
      }

      res.json({
        symbol: spec.symbol,
        timeframe: parsed.data.timeframe,
        provider: md.meta.provider,
        mappedSymbol: md.meta.mappedSymbol,
        candleCount: md.candles.length,
        startTimestamp: md.candles[0] ? new Date(md.candles[0].time * 1000).toISOString() : null,
        endTimestamp: md.candles.length ? new Date(md.candles[md.candles.length - 1].time * 1000).toISOString() : null,
        spreadPips,
        slippagePips,
        integrityNote: 'All 6 engines evaluated identically on the same causal historical candle slice. Losing engines and negative expectancies are preserved in full.',
        comparisons,
      });
    } catch (err) {
      if (err instanceof MarketDataUnavailableError) {
        return res.status(503).json({ code: 'DATA_UNAVAILABLE', error: err.message });
      }
      console.error('Compare-all backtest error:', err);
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Immutable Signal Performance Database (No DELETE / rewrite endpoints!) ──
  app.get('/api/signals', async (req, res) => {
    try {
      const rows = await listSignals({
        symbol: typeof req.query.symbol === 'string' && req.query.symbol !== 'ALL' ? req.query.symbol : undefined,
        engineId: typeof req.query.engineId === 'string' && req.query.engineId !== 'ALL' ? req.query.engineId : undefined,
        direction: typeof req.query.direction === 'string' && req.query.direction !== 'ALL' ? req.query.direction : undefined,
        outcome: typeof req.query.outcome === 'string' && req.query.outcome !== 'ALL' ? req.query.outcome : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 100,
      });
      res.json({ signals: rows, immutablePolicy: 'Original signal parameters cannot be altered or deleted.' });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/signals/:id/evaluate', heavyLimiter, optionalAuth, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid signal ID.' });
    try {
      const outcome = await evaluateSignalForwardPrice(id);
      await recordAuditLog({
        req,
        action: 'SIGNAL_EVALUATE',
        resource: `signal:${id}`,
        details: { outcome: outcome.updated.outcome },
      });
      res.json(outcome);
    } catch (err) {
      if (err instanceof MarketDataUnavailableError) {
        return res.status(503).json({ code: 'DATA_UNAVAILABLE', error: err.message });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/signals/evaluate-open', heavyLimiter, optionalAuth, async (req: AuthRequest, res) => {
    try {
      const openRows = await listSignals({ outcome: 'OPEN', limit: 20 });
      const results = [];
      for (const row of openRows) {
        try {
          const r = await evaluateSignalForwardPrice(row.id);
          results.push({ id: row.id, outcome: r.updated.outcome, note: r.note });
        } catch (e) {
          results.push({ id: row.id, outcome: row.outcome, error: (e as Error).message });
        }
      }
      await recordAuditLog({
        req,
        action: 'SIGNAL_BATCH_EVALUATE',
        resource: 'signals',
        details: { inspected: results.length },
      });
      res.json({ evaluatedCount: results.length, results });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/performance/summary', async (_req, res) => {
    try {
      const summary = await computePerformanceSummary();
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Risk Management ──
  const riskCalcSchema = z.object({
    symbol: z.string(),
    direction: z.enum(['BUY', 'SELL']),
    accountBalance: z.number().positive().max(1e9),
    riskPerTradePct: z.number().min(0.05).max(10),
    entryPrice: z.number().positive(),
    stopLoss: z.number().positive(),
    takeProfit1: z.number().positive().nullable().optional(),
    leverage: z.number().int().min(1).max(1000).default(30),
    maxDailyLossPct: z.number().min(0.1).max(25).default(2),
    dailyLossCurrentPct: z.number().min(0).max(100).default(0),
    maxOpenRiskPct: z.number().min(0.1).max(50).default(3),
    consecutiveLossesCurrent: z.number().int().min(0).max(50).default(0),
    maxConsecutiveLosses: z.number().int().min(1).max(20).default(3),
    openPositions: z
      .array(
        z.object({
          symbol: z.string(),
          direction: z.enum(['BUY', 'SELL']),
          riskPct: z.number().min(0).max(25),
        })
      )
      .default([]),
  });

  app.post('/api/risk/calculate', (req, res) => {
    const parsed = riskCalcSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid risk inputs.', details: parsed.error.flatten() });
    }
    const sym = parseSymbol(parsed.data.symbol);
    if (!sym) return res.status(400).json({ error: 'Unsupported symbol.' });
    try {
      res.json(calculateRisk({ ...parsed.data, symbol: sym }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/risk/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const profile = await getOrInitRiskProfile(req.appUser!.uid);
      res.json({ profile });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const riskProfilePatchSchema = z.object({
    accountBalance: z.number().positive().max(1e9).optional(),
    accountCurrency: z.enum(['USD', 'EUR', 'GBP']).optional(),
    riskPerTradePct: z.number().min(0.05).max(5).optional(),
    maxDailyLossPct: z.number().min(0.25).max(20).optional(),
    maxOpenRiskPct: z.number().min(0.25).max(30).optional(),
    leverage: z.number().int().min(1).max(500).optional(),
    maxConsecutiveLosses: z.number().int().min(1).max(15).optional(),
    consecutiveLossesCurrent: z.number().int().min(0).max(50).optional(),
    dailyLossCurrentPct: z.number().min(0).max(50).optional(),
    openPositions: z
      .array(
        z.object({
          symbol: z.string().min(2).max(16),
          direction: z.enum(['BUY', 'SELL']),
          riskPct: z.number().min(0.05).max(10),
        })
      )
      .max(20)
      .optional(),
    correlationWarningEnabled: z.boolean().optional(),
  });

  app.put('/api/risk/profile', requireAuth, async (req: AuthRequest, res) => {
    const parsed = riskProfilePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid risk profile payload.', details: parsed.error.flatten() });
    }
    try {
      const profile = await updateRiskProfile(req.appUser!.uid, parsed.data);
      await recordAuditLog({
        req,
        action: 'RISK_PROFILE_UPDATE',
        resource: `user:${req.appUser!.uid}`,
        details: { riskPerTradePct: profile.riskPerTradePct },
      });
      res.json({ profile });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Persistent Watchlist (Authenticated) ──
  app.get('/api/watchlist', requireAuth, async (req: AuthRequest, res) => {
    try {
      const items = await getWatchlist(req.appUser!.uid);
      res.json({ items });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const watchlistSchema = z.object({
    symbol: z.string(),
    preferredTimeframe: TIMEFRAME_ENUM.default('15m'),
    preferredProvider: PROVIDER_ENUM.default('auto'),
    notes: z.string().max(280).default(''),
  });

  app.post('/api/watchlist', requireAuth, async (req: AuthRequest, res) => {
    const parsed = watchlistSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid watchlist item.' });
    const sym = parseSymbol(parsed.data.symbol);
    if (!sym) return res.status(400).json({ error: 'Unsupported symbol.' });
    try {
      const item = await upsertWatchlistItem(req.appUser!.uid, { ...parsed.data, symbol: sym });
      res.json({ item });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/watchlist/:symbol', requireAuth, async (req: AuthRequest, res) => {
    const sym = parseSymbol(req.params.symbol);
    if (!sym) return res.status(400).json({ error: 'Unsupported symbol.' });
    try {
      await removeWatchlistItem(req.appUser!.uid, sym);
      res.json({ removed: sym });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Notifications (Authenticated) ──
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [rules, logs] = await Promise.all([
        listNotificationRules(req.appUser!.uid),
        listNotificationLogs(req.appUser!.uid),
      ]);
      res.json({
        rules,
        logs,
        channels: {
          inApp: true,
          telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()),
          emailConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const ruleSchema = z.object({
    symbol: z.string().min(2).max(16),
    timeframe: z.union([z.literal('ALL'), TIMEFRAME_ENUM]).default('15m'),
    minConsensus: z.enum(['STRONG_ONLY', 'BUY_OR_SELL', 'RETEST_INCLUDED']).default('BUY_OR_SELL'),
    channelInApp: z.boolean().default(true),
    channelEmail: z.boolean().default(false),
    channelTelegram: z.boolean().default(false),
  });

  app.post('/api/notifications/rules', requireAuth, async (req: AuthRequest, res) => {
    const parsed = ruleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid notification rule.' });
    const rawSym = parsed.data.symbol.trim().toUpperCase();
    const sym = rawSym === 'ALL' ? 'ALL' : parseSymbol(rawSym);
    if (!sym) {
      return res.status(400).json({ error: 'Unsupported symbol.' });
    }
    try {
      const rule = await createNotificationRule(req.appUser!.uid, { ...parsed.data, symbol: sym });
      res.json({ rule });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/notifications/rules/:id', requireAuth, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid rule ID.' });
    try {
      await deleteNotificationRule(req.appUser!.uid, id);
      res.json({ deleted: id });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Account, RBAC & Subscription Management ──
  app.get('/api/account/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.appUser });
  });

  const prefSchema = z.object({
    subscriptionTier: z.enum(['research', 'professional', 'institutional']).optional(),
    tradingMode: z.enum(['analysis_only', 'paper_trading']).optional(), // Live auto-trading intentionally disallowed!
  });

  app.put('/api/account/preferences', requireAuth, async (req: AuthRequest, res) => {
    const parsed = prefSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid preference value. Automatic live trading is disabled by policy.' });
    }
    try {
      const updated = await updateUserPreferences(req.appUser!.uid, parsed.data);
      await recordAuditLog({
        req,
        action: 'ACCOUNT_PREFS_UPDATE',
        resource: `user:${req.appUser!.uid}`,
        details: parsed.data,
      });
      res.json({ user: updated });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Admin Security Audit Log (RBAC enforced!) ──
  app.get('/api/admin/audit-logs', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const logs = await listAuditLogs(80);
      res.json({ logs });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Live Python Quantitative Unit Test Execution ──
  app.post('/api/quant/run-tests', heavyLimiter, async (_req, res) => {
    const result = await runQuantUnitTests();
    res.json(result);
  });

  // ── Engine Single-Run Helper (for quick inspection) ──
  app.get('/api/engines/:engineId/metadata', (req, res) => {
    const found = ENGINE_CATALOG.find((e) => e.id === req.params.engineId);
    if (!found) return res.status(404).json({ error: 'Unknown engine.' });
    res.json({ engine: found });
  });

  // Suppress unused import lint if runSingleEngine referenced indirectly
  void runSingleEngine;

  // ── Vite Dev Middleware / Production Static Serving ──
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist/index.html'));
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`TRADEMASTER AI server listening on http://0.0.0.0:${port}`);
    // Warm universal instrument discovery cache in background (non-blocking)
    discoverAllInstruments(false).catch((err) => {
      console.warn('Background instrument discovery warning:', (err as Error).message);
    });
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
