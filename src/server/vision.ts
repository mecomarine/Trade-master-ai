import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { normalizeSymbolGuess, TIMEFRAME_MAP } from '../shared/instruments.ts';
import type {
  ChartViewModuleItem,
  Direction,
  EngineId,
  Timeframe,
  VisionOverlayBox,
  VisionPipelineResult,
} from '../shared/types.ts';
import { runConsensusEngine, runSingleEngine, type CalibrationLookup } from './engines.ts';
import { getMarketData } from './marketData.ts';
import { computeQuantSnapshot } from './quantBridge.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable chart screenshot vision analysis.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function validateImageMagicBytes(buf: Buffer, mimeType: string): { ok: boolean; reason?: string } {
  if (buf.length < 16) return { ok: false, reason: 'File is too small to be a valid image.' };
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  if (mimeType === 'image/png' && isPng) return { ok: true };
  if ((mimeType === 'image/jpeg' || mimeType === 'image/jpg') && isJpeg) return { ok: true };
  if (mimeType === 'image/webp' && isWebp) return { ok: true };
  if (isPng || isJpeg || isWebp) return { ok: true };
  return { ok: false, reason: 'Unsupported or forged image header. Only genuine PNG, JPEG, or WebP screenshots are accepted.' };
}

function normalizeTimeframeGuess(raw: string | null | undefined): Timeframe | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase().replace(/\s+/g, '');
  const map: Record<string, Timeframe> = {
    '1m': '1m',
    m1: '1m',
    '1min': '1m',
    '1minute': '1m',
    '1': '1m',
    '5m': '5m',
    m5: '5m',
    '5min': '5m',
    '5minutes': '5m',
    '5': '5m',
    '15m': '15m',
    m15: '15m',
    '15min': '15m',
    '15minutes': '15m',
    '15': '15m',
    '30m': '30m',
    m30: '30m',
    '30min': '30m',
    '30minutes': '30m',
    '30': '30m',
    '1h': '1h',
    h1: '1h',
    '60m': '1h',
    '1hour': '1h',
    '60': '1h',
    '4h': '4h',
    h4: '4h',
    '240m': '4h',
    '4hours': '4h',
    '240': '4h',
    '1d': '1d',
    d1: '1d',
    d: '1d',
    daily: '1d',
    '1w': '1w',
    w1: '1w',
    w: '1w',
    weekly: '1w',
  };
  return map[s] ?? null;
}

interface RawVisionJson {
  isFinancialChart: boolean;
  platformGuess: string;
  detectedSymbol: string | null;
  symbolConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNREADABLE';
  detectedTimeframe: string | null;
  timeframeConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNREADABLE';
  chartType: string;
  visibleIndicators: string[];
  visiblePriceLabels: number[];
  screenshotLastPrice: number | null;
  candleObservations: string[];
  missingOrUnreadable: string[];
  uncertaintyStatement: string;
  chartViewsModules: Array<{
    name: string;
    bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    summary: string;
    metrics: string;
  }>;
  tradeEyes: {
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
  };
  synthesis: string;
}

export async function runChartVisionPipeline(opts: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  targetMode: 'single' | 'all_six';
  targetEngine: EngineId | 'all_six';
  overrideSymbol?: string;
  overrideTimeframe?: Timeframe;
  overrideNotes?: string;
  calibrationLoader?: (symbol: string, tf: Timeframe) => Promise<Partial<Record<EngineId, CalibrationLookup>>>;
}): Promise<VisionPipelineResult> {
  const check = validateImageMagicBytes(opts.buffer, opts.mimeType);
  if (!check.ok) {
    throw new Error(check.reason);
  }

  const sha256 = crypto.createHash('sha256').update(opts.buffer).digest('hex');
  const ai = getGeminiClient();
  const base64Data = opts.buffer.toString('base64');

  const systemInstruction = `You are a strict institutional financial computer-vision analyst for TRADEMASTER AI executing both ChartViews (8 modules) and Trade Eyes (Smart Money Concepts bounding-box extraction) across ALL global financial instruments and charting platforms.
CRITICAL HONESTY RULES:
1. NEVER invent exact historical OHLC values, hidden indicators, spread, broker name, or unreadable price axis labels.
2. Recognize ANY global Forex pair (majors, minors, exotics e.g. NZD/USD, GBP/JPY, USD/ZAR, USD/MXN, EUR/TRY), Cryptocurrency pair (PRESERVE EXACT QUOTE CURRENCY: report BTCUSDT separately from BTCUSD, ETHUSDT separately from ETHUSD — never conflate USDT with USD!), Precious Metals (XAUUSD, XAGUSD, XPTUSD, XPDUSD), Indices (NAS100, US30, SPX500, DE40, UK100, JP225), or Energy/Commodities from ANY charting platform (TradingView, MetaTrader 4/5, cTrader, Thinkorswim, Interactive Brokers, NinjaTrader, Binance, Coinbase, Kraken, Bybit, OKX, Webull, Bloomberg, or mobile brokerage apps).
3. If the image is NOT a financial chart, blurry, cropped without price axis, or if the symbol/quote currency/timeframe is ambiguous or missing, explicitly set confidence to UNREADABLE or LOW, list every missing detail in missingOrUnreadable, ask the user to confirm in uncertaintyStatement, and set tradeEyes.decision to WAIT.
4. Only put numbers in visiblePriceLabels that are genuinely legible on the y-axis or cursor tag of the screenshot.
5. Overlay bounding boxes (xPct, yPct, wPct, hPct) must be normalized percentages 0-100 relative to the full image (top-left origin). Include a CHART_BOUNDS box first when a chart area is visible.
6. For chartViewsModules return exactly 8 modules in order: 1. Price action, 2. Market structure, 3. Fibonacci retracement and extension, 4. Bollinger Bands, 5. Liquidity zones, 6. Fundamental and macroeconomic context, 7. Directional bias, 8. Trading plan and invalidation. Clearly note when an indicator (e.g. Bollinger Bands or Fibonacci) is NOT drawn on the screenshot.
7. Return compact, precise JSON matching the schema.`;

  const promptText = `Inspect this uploaded trading screenshot thoroughly.
${opts.overrideSymbol ? `User supplied symbol override: ${opts.overrideSymbol}. Still report what you visually read in detectedSymbol.` : ''}
${opts.overrideTimeframe ? `User supplied timeframe override: ${opts.overrideTimeframe}. Still report what you visually read in detectedTimeframe.` : ''}
${opts.overrideNotes ? `User context note: ${opts.overrideNotes.slice(0, 400)}` : ''}
Extract platform, exact symbol including quote currency (distinguish USD vs USDT vs USDC vs EUR), timeframe, chart type, visible indicators, legible price axis labels, last visible price (if readable), candle structure observations, missing/unreadable elements, the 8 ChartViews modules, and Trade Eyes SMC features with normalized overlay boxes.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        { inlineData: { mimeType: opts.mimeType, data: base64Data } },
        { text: promptText },
      ],
    },
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isFinancialChart: { type: Type.BOOLEAN },
          platformGuess: { type: Type.STRING },
          detectedSymbol: { type: Type.STRING, nullable: true },
          symbolConfidence: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW', 'UNREADABLE'] },
          detectedTimeframe: { type: Type.STRING, nullable: true },
          timeframeConfidence: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW', 'UNREADABLE'] },
          chartType: { type: Type.STRING },
          visibleIndicators: { type: Type.ARRAY, items: { type: Type.STRING } },
          visiblePriceLabels: { type: Type.ARRAY, items: { type: Type.NUMBER } },
          screenshotLastPrice: { type: Type.NUMBER, nullable: true },
          candleObservations: { type: Type.ARRAY, items: { type: Type.STRING } },
          missingOrUnreadable: { type: Type.ARRAY, items: { type: Type.STRING } },
          uncertaintyStatement: { type: Type.STRING },
          chartViewsModules: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                bias: { type: Type.STRING, enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
                summary: { type: Type.STRING },
                metrics: { type: Type.STRING },
              },
              required: ['name', 'bias', 'summary', 'metrics'],
            },
          },
          tradeEyes: {
            type: Type.OBJECT,
            properties: {
              overlays: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    type: {
                      type: Type.STRING,
                      enum: [
                        'CHART_BOUNDS',
                        'ORDER_BLOCK_BULL',
                        'ORDER_BLOCK_BEAR',
                        'FVG_BULL',
                        'FVG_BEAR',
                        'LIQUIDITY_BSL',
                        'LIQUIDITY_SSL',
                        'SWING_HIGH',
                        'SWING_LOW',
                        'MSS_BOS',
                        'ENTRY_ZONE',
                        'STOP_LOSS',
                        'TAKE_PROFIT',
                      ],
                    },
                    xPct: { type: Type.NUMBER },
                    yPct: { type: Type.NUMBER },
                    wPct: { type: Type.NUMBER },
                    hPct: { type: Type.NUMBER },
                    priceLabel: { type: Type.STRING },
                  },
                  required: ['label', 'type', 'xPct', 'yPct', 'wPct', 'hPct'],
                },
              },
              swingHighs: { type: Type.ARRAY, items: { type: Type.STRING } },
              swingLows: { type: Type.ARRAY, items: { type: Type.STRING } },
              orderBlocks: { type: Type.ARRAY, items: { type: Type.STRING } },
              fairValueGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
              liquidityPools: { type: Type.ARRAY, items: { type: Type.STRING } },
              liquiditySweeps: { type: Type.ARRAY, items: { type: Type.STRING } },
              marketStructureShifts: { type: Type.ARRAY, items: { type: Type.STRING } },
              decision: { type: Type.STRING, enum: ['BUY', 'SELL', 'WAIT'] },
              entryZoneText: { type: Type.STRING },
              stopLossText: { type: Type.STRING },
              takeProfitText: { type: Type.STRING },
            },
            required: [
              'overlays',
              'swingHighs',
              'swingLows',
              'orderBlocks',
              'fairValueGaps',
              'liquidityPools',
              'liquiditySweeps',
              'marketStructureShifts',
              'decision',
              'entryZoneText',
              'stopLossText',
              'takeProfitText',
            ],
          },
          synthesis: { type: Type.STRING },
        },
        required: [
          'isFinancialChart',
          'platformGuess',
          'symbolConfidence',
          'timeframeConfidence',
          'chartType',
          'visibleIndicators',
          'visiblePriceLabels',
          'candleObservations',
          'missingOrUnreadable',
          'uncertaintyStatement',
          'chartViewsModules',
          'tradeEyes',
          'synthesis',
        ],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini Vision returned an empty response.');
  }
  const parsed = JSON.parse(rawText) as RawVisionJson;

  // Resolve symbol & timeframe (user override takes priority over uncertain visual guess)
  const resolvedSymbol =
    normalizeSymbolGuess(opts.overrideSymbol) ?? normalizeSymbolGuess(parsed.detectedSymbol);
  const resolvedTimeframe =
    opts.overrideTimeframe ?? normalizeTimeframeGuess(parsed.detectedTimeframe);

  const requestedFields: string[] = [];
  if (!resolvedSymbol) {
    requestedFields.push('instrument & quote currency (e.g., XAUUSD, GBPJPY, USDZAR, BTCUSD vs BTCUSDT)');
  } else if (!opts.overrideSymbol && (parsed.symbolConfidence === 'LOW' || parsed.symbolConfidence === 'UNREADABLE')) {
    requestedFields.push(`confirm detected symbol (${resolvedSymbol} — low visual confidence)`);
  }
  if (!resolvedTimeframe) {
    requestedFields.push('timeframe (1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w)');
  } else if (!opts.overrideTimeframe && (parsed.timeframeConfidence === 'LOW' || parsed.timeframeConfidence === 'UNREADABLE')) {
    requestedFields.push(`confirm detected timeframe (${resolvedTimeframe} — low visual confidence)`);
  }
  if (parsed.screenshotLastPrice === null && parsed.visiblePriceLabels.length === 0) {
    requestedFields.push('visible price scale (re-upload uncropped y-axis)');
  }

  const missingList = [...parsed.missingOrUnreadable];
  if (!missingList.some((m) => m.toLowerCase().includes('spread'))) {
    missingList.push('Broker spread, order-book depth, and exact historical OHLC ticks cannot be verified from a static screenshot.');
  }

  // Step 8 & 9: Retrieve real live market data when symbol is resolved
  let liveComparison: VisionPipelineResult['liveComparison'] = {
    available: false,
    provider: null,
    mappedSymbol: null,
    livePrice: null,
    liveTimestamp: null,
    screenshotPrice: parsed.screenshotLastPrice,
    deltaAbs: null,
    deltaPct: null,
    staleWarning: null,
    error: null,
  };

  let engineResults: VisionPipelineResult['engineResults'] = [];
  let consensus: VisionPipelineResult['consensus'] = null;

  if (resolvedSymbol) {
    const tfToUse: Timeframe = resolvedTimeframe ?? '15m';
    try {
      const md = await getMarketData(resolvedSymbol, tfToUse, 'auto');
      const htf = TIMEFRAME_MAP[tfToUse].htf;
      let htfSnap = null;
      if (htf) {
        try {
          const htfMd = await getMarketData(resolvedSymbol, htf, 'auto');
          htfSnap = await computeQuantSnapshot(htfMd.candles, false);
        } catch {
          htfSnap = null;
        }
      }
      const snap = await computeQuantSnapshot(md.candles, false);
      const cal = opts.calibrationLoader ? await opts.calibrationLoader(resolvedSymbol, tfToUse) : undefined;

      let deltaAbs: number | null = null;
      let deltaPct: number | null = null;
      let staleWarning: string | null = null;
      if (parsed.screenshotLastPrice !== null && parsed.screenshotLastPrice > 0) {
        deltaAbs = Number((md.currentPrice - parsed.screenshotLastPrice).toFixed(5));
        deltaPct = Number(((deltaAbs / parsed.screenshotLastPrice) * 100).toFixed(3));
        const absPct = Math.abs(deltaPct);
        if (absPct >= 1.5) {
          staleWarning = `Major discrepancy (${deltaPct > 0 ? '+' : ''}${deltaPct}%) between screenshot price (${parsed.screenshotLastPrice}) and live ${md.meta.provider} price (${md.currentPrice}). Screenshot may be outdated, different contract/futures basis, or wrong symbol.`;
        } else if (absPct >= 0.4) {
          staleWarning = `Moderate drift (${deltaPct > 0 ? '+' : ''}${deltaPct}%) between screenshot and live feed (basis/spread or candle age). Anchor execution strictly to live broker pricing.`;
        }
      }

      liveComparison = {
        available: true,
        provider: md.meta.provider,
        mappedSymbol: md.meta.mappedSymbol,
        livePrice: md.currentPrice,
        liveTimestamp: md.meta.lastCandleTime,
        screenshotPrice: parsed.screenshotLastPrice,
        deltaAbs,
        deltaPct,
        staleWarning,
        error: null,
      };

      const ctx = {
        symbol: resolvedSymbol,
        timeframe: tfToUse,
        meta: md.meta,
        snap,
        htfTimeframe: htf,
        htfSnap,
        calibrationByEngine: cal,
      };

      if (opts.targetMode === 'all_six' || opts.targetEngine === 'all_six') {
        consensus = runConsensusEngine(ctx);
        engineResults = consensus.engines;
      } else {
        engineResults = [runSingleEngine(opts.targetEngine, ctx)];
      }
    } catch (err) {
      liveComparison.error = `Live market data unavailable for ${resolvedSymbol}: ${(err as Error).message}. Live-price-dependent trade signal withheld.`;
    }
  } else {
    liveComparison.error = 'Instrument could not be confirmed from screenshot. Select the symbol manually to cross-check live prices and run quantitative engines.';
  }

  const normalizedModules: ChartViewModuleItem[] = parsed.chartViewsModules.slice(0, 8).map((m, idx) => ({
    index: idx + 1,
    name: m.name,
    bias: m.bias,
    summary: m.summary,
    metrics: m.metrics,
  }));

  const safeOverlays: VisionOverlayBox[] = (parsed.tradeEyes.overlays ?? [])
    .slice(0, 14)
    .map((o) => ({
      ...o,
      xPct: Math.max(0, Math.min(98, Number(o.xPct) || 0)),
      yPct: Math.max(0, Math.min(98, Number(o.yPct) || 0)),
      wPct: Math.max(2, Math.min(100, Number(o.wPct) || 10)),
      hPct: Math.max(1.5, Math.min(100, Number(o.hPct) || 4)),
    }));

  const steps: VisionPipelineResult['steps'] = [
    {
      step: 1,
      title: 'Inspect Screenshot',
      status: parsed.isFinancialChart ? 'completed' : 'warning',
      summary: parsed.isFinancialChart
        ? `Valid ${opts.mimeType.replace('image/', '').toUpperCase()} (${(opts.buffer.length / 1024).toFixed(0)} KB). Detected platform: ${parsed.platformGuess}.`
        : 'Image does not appear to be a standard financial price chart. Trade assessment withheld.',
    },
    {
      step: 2,
      title: 'Identify Instrument',
      status: resolvedSymbol ? 'completed' : 'needs_input',
      summary: resolvedSymbol
        ? `Resolved: ${resolvedSymbol} (visual OCR: "${parsed.detectedSymbol ?? 'none'}", confidence: ${parsed.symbolConfidence}${opts.overrideSymbol ? ', overridden by user' : ''}).`
        : `Unidentified (visual OCR: "${parsed.detectedSymbol ?? 'unreadable'}"). Select symbol override below.`,
    },
    {
      step: 3,
      title: 'Identify Timeframe',
      status: resolvedTimeframe ? 'completed' : 'needs_input',
      summary: resolvedTimeframe
        ? `Resolved: ${TIMEFRAME_MAP[resolvedTimeframe].label} (visual OCR: "${parsed.detectedTimeframe ?? 'none'}", confidence: ${parsed.timeframeConfidence}${opts.overrideTimeframe ? ', overridden by user' : ''}).`
        : `Timeframe unclear ("${parsed.detectedTimeframe ?? 'unreadable'}"). Defaulted to 15m only if symbol verified; please confirm timeframe.`,
    },
    {
      step: 4,
      title: 'Chart Type & Visible Indicators',
      status: 'completed',
      summary: `${parsed.chartType}. Visible overlays/indicators: ${parsed.visibleIndicators.length ? parsed.visibleIndicators.join(', ') : 'None visibly drawn'}.`,
    },
    {
      step: 5,
      title: 'Extract Visible Price Labels & Candles',
      status: parsed.visiblePriceLabels.length > 0 ? 'completed' : 'warning',
      summary: parsed.visiblePriceLabels.length
        ? `${parsed.visiblePriceLabels.length} axis labels read (${parsed.visiblePriceLabels.slice(0, 6).join(', ')}). Last visible price: ${parsed.screenshotLastPrice ?? 'Not legible'}.`
        : 'Price axis labels could not be reliably read from image — exact prices not fabricated.',
      details: parsed.candleObservations.slice(0, 5),
    },
    {
      step: 6,
      title: 'Missing or Unreadable Information',
      status: 'warning',
      summary: `${missingList.length} inherent or visual limitation(s) documented.`,
      details: missingList.slice(0, 6),
    },
    {
      step: 7,
      title: 'Additional Information Request',
      status: requestedFields.length > 0 ? 'needs_input' : 'completed',
      summary: requestedFields.length
        ? `Please supply: ${requestedFields.join('; ')}.`
        : 'Essential metadata (instrument, timeframe, price scale) satisfied.',
    },
    {
      step: 8,
      title: 'Retrieve Current Market Data',
      status: liveComparison.available ? 'completed' : 'unavailable',
      summary: liveComparison.available
        ? `Fetched live ${resolvedSymbol} from ${liveComparison.provider} (${liveComparison.mappedSymbol}) at ${liveComparison.livePrice}.`
        : liveComparison.error ?? 'Live market data retrieval skipped.',
    },
    {
      step: 9,
      title: 'Compare Screenshot vs Live Price',
      status: !liveComparison.available
        ? 'unavailable'
        : liveComparison.staleWarning
        ? 'warning'
        : 'completed',
      summary:
        liveComparison.available && liveComparison.deltaPct !== null
          ? `Screenshot ${liveComparison.screenshotPrice} vs Live ${liveComparison.livePrice} (Δ ${liveComparison.deltaAbs! >= 0 ? '+' : ''}${liveComparison.deltaAbs} / ${liveComparison.deltaPct >= 0 ? '+' : ''}${liveComparison.deltaPct}%).`
          : liveComparison.available
          ? 'Live price loaded; screenshot had no legible cursor price for numerical delta.'
          : 'Comparison unavailable without verified live feed.',
    },
    {
      step: 10,
      title: 'Run Selected Analytical Engine(s)',
      status: engineResults.length > 0 ? 'completed' : 'unavailable',
      summary: engineResults.length
        ? `Executed ${engineResults.length} quantitative engine(s) on live OHLC + Gemini Vision ChartViews/Trade Eyes modules.`
        : 'Quantitative engines paused until instrument is verified and live OHLC is available.',
    },
    {
      step: 11,
      title: 'Structured Trading Assessment',
      status: engineResults.length > 0 ? 'completed' : 'warning',
      summary: consensus
        ? `Consensus verdict: ${consensus.verdict} (${consensus.agreement.buyCount} BUY · ${consensus.agreement.sellCount} SELL · ${consensus.agreement.waitCount} WAIT, N_eff=${consensus.agreement.effectiveIndependentEngines}).`
        : engineResults[0]
        ? `${engineResults[0].engineName}: ${engineResults[0].direction} (${engineResults[0].signalType}).`
        : `Visual-only observation: ${parsed.tradeEyes.decision} (non-executable without live data verification).`,
    },
  ];

  return {
    analysisId: null,
    imageMeta: {
      sha256,
      mimeType: opts.mimeType,
      sizeBytes: opts.buffer.length,
      filename: opts.filename.replace(/[^\w.\- ]+/g, '_').slice(0, 120),
    },
    steps,
    extraction: {
      platformGuess: parsed.platformGuess,
      detectedSymbol: parsed.detectedSymbol,
      resolvedSymbol,
      symbolConfidence: parsed.symbolConfidence,
      detectedTimeframe: parsed.detectedTimeframe,
      resolvedTimeframe,
      timeframeConfidence: parsed.timeframeConfidence,
      chartType: parsed.chartType,
      visibleIndicators: parsed.visibleIndicators,
      visiblePriceLabels: parsed.visiblePriceLabels.slice(0, 20),
      screenshotLastPrice: parsed.screenshotLastPrice,
      candleObservations: parsed.candleObservations,
      missingOrUnreadable: missingList,
      needsUserInput: requestedFields.length > 0,
      requestedFields,
      uncertaintyStatement: parsed.uncertaintyStatement,
    },
    liveComparison,
    targetMode: opts.targetMode,
    targetEngine: opts.targetEngine,
    visionChartViewsModules: normalizedModules,
    tradeEyesVision: {
      ...parsed.tradeEyes,
      overlays: safeOverlays,
      caveat:
        'Bounding boxes are approximate visual regions estimated from the uploaded screenshot; anchor all order levels strictly to live verified exchange/broker OHLC prices.',
    },
    engineResults,
    consensus,
    aiSynthesis: parsed.synthesis,
  };
}
