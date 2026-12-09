import { INSTRUMENTS, resolveInstrumentSpec } from '../shared/instruments.ts';
import type {
  Candle,
  MarketDataMeta,
  MarketDataResponse,
  ProviderId,
  Timeframe,
} from '../shared/types.ts';

export class MarketDataUnavailableError extends Error {
  public readonly code = 'DATA_UNAVAILABLE';
  public readonly symbol: string;
  public readonly providerTried: string[];

  constructor(message: string, symbol: string, providerTried: string[]) {
    super(message);
    this.name = 'MarketDataUnavailableError';
    this.symbol = symbol;
    this.providerTried = providerTried;
  }
}

interface CacheEntry {
  expiresAt: number;
  data: MarketDataResponse;
}

const cache = new Map<string, CacheEntry>();

function cacheTtlMs(tf: Timeframe): number {
  if (tf === '1m') return 12_000;
  if (tf === '5m' || tf === '15m') return 25_000;
  if (tf === '30m' || tf === '1h') return 45_000;
  return 90_000;
}

function aggregateCandles(candles: Candle[], bucketSeconds: number): Candle[] {
  if (!candles.length) return [];
  const buckets = new Map<number, Candle>();
  for (const c of candles) {
    const key = Math.floor(c.time / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        time: key,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

function finalizeResponse(
  candles: Candle[],
  metaBase: Omit<MarketDataMeta, 'fetchedAt' | 'lastCandleTime' | 'candleCount' | 'hasRealVolume'>
): MarketDataResponse {
  const cleaned = candles
    .filter(
      (c) =>
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.high >= c.low &&
        c.close > 0
    )
    .sort((a, b) => a.time - b.time);

  // Deduplicate timestamps keeping latest
  const dedup: Candle[] = [];
  for (const c of cleaned) {
    if (dedup.length > 0 && dedup[dedup.length - 1].time === c.time) {
      dedup[dedup.length - 1] = c;
    } else {
      dedup.push(c);
    }
  }

  if (dedup.length < 2) {
    throw new Error('Upstream provider returned fewer than 2 valid OHLC candles.');
  }

  const last = dedup[dedup.length - 1];
  // Compute ~24h / prior-period change
  const lookbackIdx = Math.max(0, dedup.length - 25);
  const prevClose = dedup[lookbackIdx].close;
  const recent = dedup.slice(lookbackIdx);
  const sessionHigh = Math.max(...recent.map((c) => c.high));
  const sessionLow = Math.min(...recent.map((c) => c.low));
  const changeAbs = last.close - prevClose;
  const changePct = prevClose > 0 ? (changeAbs / prevClose) * 100 : 0;
  const nonZeroVol = dedup.slice(-30).filter((c) => c.volume > 0).length;

  return {
    candles: dedup,
    currentPrice: last.close,
    prevClose,
    changeAbs,
    changePct,
    sessionHigh,
    sessionLow,
    meta: {
      ...metaBase,
      fetchedAt: new Date().toISOString(),
      lastCandleTime: new Date(last.time * 1000).toISOString(),
      candleCount: dedup.length,
      hasRealVolume: nonZeroVol >= 10,
    },
  };
}

async function fetchYahoo(
  symbol: string,
  timeframe: Timeframe,
  extendedHistory = false
): Promise<MarketDataResponse> {
  const spec = resolveInstrumentSpec(symbol);
  const mapping = spec?.mappings.yahoo;
  if (!spec || !mapping) {
    throw new Error(`Yahoo Finance mapping unavailable for ${symbol}`);
  }

  const intervalMap: Record<Timeframe, { interval: string; range: string; aggregateSec?: number }> = {
    '1m': { interval: '1m', range: extendedHistory ? '5d' : '2d' },
    '5m': { interval: '5m', range: extendedHistory ? '1mo' : '5d' },
    '15m': { interval: '15m', range: extendedHistory ? '1mo' : '10d' },
    '30m': { interval: '30m', range: extendedHistory ? '1mo' : '14d' },
    '1h': { interval: '60m', range: extendedHistory ? '3mo' : '1mo' },
    '4h': { interval: '60m', range: extendedHistory ? '6mo' : '3mo', aggregateSec: 4 * 3600 },
    '1d': { interval: '1d', range: extendedHistory ? '2y' : '1y' },
    '1w': { interval: '1wk', range: extendedHistory ? '10y' : '5y' },
  };
  const cfg = intervalMap[timeframe];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    mapping.providerSymbol
  )}?interval=${cfg.interval}&range=${cfg.range}&includePrePost=false`;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeMasterAI/1.0)' },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    throw new Error(`Yahoo Finance HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    chart?: {
      result?: Array<{
        meta?: {
          exchangeName?: string;
          exchangeTimezoneName?: string;
          currency?: string;
          regularMarketPrice?: number;
        };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
      error?: { description?: string } | null;
    };
  };

  if (json.chart?.error) {
    throw new Error(`Yahoo Finance error: ${json.chart.error.description ?? 'unknown'}`);
  }
  const result = json.chart?.result?.[0];
  const ts = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0];
  if (!result || !ts.length || !q) {
    throw new Error(`Yahoo Finance returned empty dataset for ${mapping.providerSymbol}`);
  }

  let candles: Candle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i];
    const h = q.high?.[i];
    const l = q.low?.[i];
    const c = q.close?.[i];
    const v = q.volume?.[i] ?? 0;
    if (o != null && h != null && l != null && c != null) {
      candles.push({ time: ts[i], open: o, high: h, low: l, close: c, volume: v ?? 0 });
    }
  }
  if (cfg.aggregateSec) {
    candles = aggregateCandles(candles, cfg.aggregateSec);
  }
  const limit = extendedHistory ? 900 : 320;
  if (candles.length > limit) {
    candles = candles.slice(-limit);
  }

  return finalizeResponse(candles, {
    symbol,
    timeframe,
    provider: 'Yahoo Finance',
    providerId: 'yahoo',
    mappedSymbol: mapping.providerSymbol,
    exchangeName: result.meta?.exchangeName ?? mapping.exchangeLabel,
    timezone: result.meta?.exchangeTimezoneName ?? 'UTC',
    currency: result.meta?.currency ?? spec.quoteCurrency,
    dataDelaySeconds: mapping.delaySeconds,
    isProxy: mapping.isProxy,
    pricingDisclaimer: mapping.pricingNote,
  });
}

async function fetchCoinbase(
  symbol: string,
  timeframe: Timeframe,
  extendedHistory = false
): Promise<MarketDataResponse> {
  const spec = resolveInstrumentSpec(symbol);
  const mapping = spec?.mappings.coinbase;
  if (!spec || !mapping) {
    throw new Error(`Coinbase mapping unavailable for ${symbol}`);
  }

  const granMap: Record<Timeframe, { gran: number; aggSec?: number }> = {
    '1m': { gran: 60 },
    '5m': { gran: 300 },
    '15m': { gran: 900 },
    '30m': { gran: 900, aggSec: 1800 },
    '1h': { gran: 3600 },
    '4h': { gran: 3600, aggSec: 14400 },
    '1d': { gran: 86400 },
    '1w': { gran: 86400, aggSec: 604800 },
  };
  const cfg = granMap[timeframe];

  const fetchBatch = async (endSec?: number): Promise<Candle[]> => {
    const params = new URLSearchParams({ granularity: String(cfg.gran) });
    if (endSec) {
      const startSec = endSec - cfg.gran * 295;
      params.set('start', new Date(startSec * 1000).toISOString());
      params.set('end', new Date(endSec * 1000).toISOString());
    }
    const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(
      mapping.providerSymbol
    )}/candles?${params.toString()}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'TradeMasterAI/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Coinbase HTTP ${res.status}`);
    const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
    // Coinbase format: [time, low, high, open, close, volume]
    return rows.map((r) => ({
      time: Number(r[0]),
      low: Number(r[1]),
      high: Number(r[2]),
      open: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
    }));
  };

  let all = await fetchBatch();
  if (extendedHistory || cfg.aggSec) {
    const sorted = all.sort((a, b) => a.time - b.time);
    const oldest = sorted[0]?.time;
    if (oldest) {
      const prev = await fetchBatch(oldest - cfg.gran);
      all = [...prev, ...all];
    }
  }
  if (cfg.aggSec) {
    all = aggregateCandles(all, cfg.aggSec);
  }
  return finalizeResponse(all, {
    symbol,
    timeframe,
    provider: 'Coinbase Exchange',
    providerId: 'coinbase',
    mappedSymbol: mapping.providerSymbol,
    exchangeName: 'Coinbase Spot USD',
    timezone: 'UTC',
    currency: 'USD',
    dataDelaySeconds: mapping.delaySeconds,
    isProxy: mapping.isProxy,
    pricingDisclaimer: mapping.pricingNote,
  });
}

async function fetchBinance(
  symbol: string,
  timeframe: Timeframe,
  extendedHistory = false
): Promise<MarketDataResponse> {
  const spec = resolveInstrumentSpec(symbol);
  const mapping = spec?.mappings.binance;
  if (!spec || !mapping) {
    throw new Error(`Binance mapping unavailable for ${symbol}`);
  }
  const limit = extendedHistory ? 750 : 300;
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(
    mapping.providerSymbol
  )}&interval=${timeframe}&limit=${limit}`;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'TradeMasterAI/1.0' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const rows = (await res.json()) as Array<Array<string | number>>;
  const candles: Candle[] = rows.map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));

  return finalizeResponse(candles, {
    symbol,
    timeframe,
    provider: 'Binance Spot',
    providerId: 'binance',
    mappedSymbol: mapping.providerSymbol,
    exchangeName: mapping.exchangeLabel,
    timezone: 'UTC',
    currency: spec.quoteCurrency,
    dataDelaySeconds: mapping.delaySeconds,
    isProxy: mapping.isProxy,
    pricingDisclaimer: mapping.pricingNote,
  });
}

async function fetchKraken(symbol: string, timeframe: Timeframe): Promise<MarketDataResponse> {
  const spec = resolveInstrumentSpec(symbol);
  const mapping = spec?.mappings.kraken;
  if (!spec || !mapping) {
    throw new Error(`Kraken mapping unavailable for ${symbol}`);
  }
  const intMap: Record<Timeframe, number> = {
    '1m': 1,
    '5m': 5,
    '15m': 15,
    '30m': 30,
    '1h': 60,
    '4h': 240,
    '1d': 1440,
    '1w': 10080,
  };
  const url = `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(
    mapping.providerSymbol
  )}&interval=${intMap[timeframe]}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Kraken HTTP ${res.status}`);
  const json = (await res.json()) as {
    error?: string[];
    result?: Record<string, Array<Array<string | number>> | number>;
  };
  if (json.error?.length) throw new Error(`Kraken error: ${json.error.join(', ')}`);
  const key = Object.keys(json.result ?? {}).find((k) => k !== 'last');
  const rows = key ? (json.result?.[key] as Array<Array<string | number>>) : [];
  if (!rows?.length) throw new Error('Kraken returned empty OHLC array');

  const candles: Candle[] = rows.slice(-400).map((r) => ({
    time: Number(r[0]),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[6]),
  }));

  return finalizeResponse(candles, {
    symbol,
    timeframe,
    provider: 'Kraken Spot',
    providerId: 'kraken',
    mappedSymbol: mapping.providerSymbol,
    exchangeName: 'Kraken Exchange USD',
    timezone: 'UTC',
    currency: 'USD',
    dataDelaySeconds: mapping.delaySeconds,
    isProxy: mapping.isProxy,
    pricingDisclaimer: mapping.pricingNote,
  });
}

async function fetchTwelveData(
  symbol: string,
  timeframe: Timeframe,
  extendedHistory = false
): Promise<MarketDataResponse> {
  const apiKey = process.env.TWELVEDATA_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('TWELVEDATA_API_KEY is not configured on the server.');
  }
  const spec = resolveInstrumentSpec(symbol);
  const mapping = spec?.mappings.twelvedata;
  if (!spec || !mapping) {
    throw new Error(`Twelve Data mapping unavailable for ${symbol}`);
  }
  const intMap: Record<Timeframe, string> = {
    '1m': '1min',
    '5m': '5min',
    '15m': '15min',
    '30m': '30min',
    '1h': '1h',
    '4h': '4h',
    '1d': '1day',
    '1w': '1week',
  };
  const outputsize = extendedHistory ? 600 : 260;
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(
    mapping.providerSymbol
  )}&interval=${intMap[timeframe]}&outputsize=${outputsize}&timezone=UTC&apikey=${encodeURIComponent(
    apiKey
  )}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`Twelve Data HTTP ${res.status}`);
  const json = (await res.json()) as {
    status?: string;
    message?: string;
    values?: Array<{
      datetime: string;
      open: string;
      high: string;
      low: string;
      close: string;
      volume?: string;
    }>;
  };
  if (json.status === 'error' || !json.values?.length) {
    throw new Error(`Twelve Data error: ${json.message ?? 'empty response'}`);
  }
  const candles: Candle[] = json.values.map((v) => ({
    time: Math.floor(new Date(v.datetime.replace(' ', 'T') + 'Z').getTime() / 1000),
    open: Number(v.open),
    high: Number(v.high),
    low: Number(v.low),
    close: Number(v.close),
    volume: Number(v.volume ?? 0),
  }));

  return finalizeResponse(candles, {
    symbol,
    timeframe,
    provider: 'Twelve Data',
    providerId: 'twelvedata',
    mappedSymbol: mapping.providerSymbol,
    exchangeName: mapping.exchangeLabel,
    timezone: 'UTC',
    currency: spec.quoteCurrency,
    dataDelaySeconds: mapping.delaySeconds,
    isProxy: mapping.isProxy,
    pricingDisclaimer: mapping.pricingNote,
  });
}

async function runProvider(
  providerId: Exclude<ProviderId, 'auto'>,
  symbol: string,
  timeframe: Timeframe,
  extendedHistory: boolean
): Promise<MarketDataResponse> {
  switch (providerId) {
    case 'yahoo':
      return fetchYahoo(symbol, timeframe, extendedHistory);
    case 'coinbase':
      return fetchCoinbase(symbol, timeframe, extendedHistory);
    case 'binance':
      return fetchBinance(symbol, timeframe, extendedHistory);
    case 'kraken':
      return fetchKraken(symbol, timeframe);
    case 'twelvedata':
      return fetchTwelveData(symbol, timeframe, extendedHistory);
    default:
      throw new Error(`Provider ${providerId} does not support OHLC candlestick feeds.`);
  }
}

export async function getMarketData(
  symbol: string,
  timeframe: Timeframe,
  preferredProvider: ProviderId = 'auto',
  options: { extendedHistory?: boolean; bypassCache?: boolean } = {}
): Promise<MarketDataResponse> {
  const upper = symbol.trim().toUpperCase().replace(/[/\-_\s]/g, '');
  const spec = resolveInstrumentSpec(upper);
  if (!spec) {
    throw new MarketDataUnavailableError(
      `Unsupported or unrecognized instrument "${symbol}". Browse the Dynamic Instrument Catalogue to select a live provider-verified symbol.`,
      upper,
      []
    );
  }

  const ext = Boolean(options.extendedHistory);
  const cacheKey = `${upper}:${timeframe}:${preferredProvider}:${ext ? 'ext' : 'std'}`;
  if (!options.bypassCache) {
    const hit = cache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.data;
    }
  }

  // If user explicitly requests a specific provider, NEVER silently substitute another unrelated feed!
  if (preferredProvider !== 'auto') {
    if (!spec.mappings[preferredProvider]) {
      throw new MarketDataUnavailableError(
        `Provider "${preferredProvider}" has no verified instrument mapping for ${upper}. Switch provider to see available feeds.`,
        upper,
        [preferredProvider]
      );
    }
    try {
      const data = await runProvider(preferredProvider, upper, timeframe, ext);
      cache.set(cacheKey, { data, expiresAt: Date.now() + cacheTtlMs(timeframe) });
      return data;
    } catch (err) {
      throw new MarketDataUnavailableError(
        `Explicit provider "${preferredProvider}" failed for ${upper} (${timeframe}): ${(err as Error).message}. No synthetic substitute generated.`,
        upper,
        [preferredProvider]
      );
    }
  }

  // Auto mode tries verified mappings in strict priority order (never crossing unrelated assets!)
  const candidates: Array<Exclude<ProviderId, 'auto'>> = [];
  if (process.env.TWELVEDATA_API_KEY?.trim() && spec.mappings.twelvedata) {
    candidates.push('twelvedata');
  }
  candidates.push(spec.defaultProvider);
  // Only fall back among true same-asset mappings (NEVER silently swap XAUUSD spot/futures to PAXG crypto token!)
  for (const key of Object.keys(spec.mappings) as Array<Exclude<ProviderId, 'auto'>>) {
    if (candidates.includes(key)) continue;
    if (key === 'twelvedata' && !process.env.TWELVEDATA_API_KEY?.trim()) continue;
    if (upper === 'XAUUSD' && (key === 'binance' || key === 'kraken')) continue; // Keep tokenized gold strictly opt-in!
    candidates.push(key);
  }

  const errors: string[] = [];
  for (const pid of candidates) {
    try {
      const data = await runProvider(pid, upper, timeframe, ext);
      cache.set(cacheKey, { data, expiresAt: Date.now() + cacheTtlMs(timeframe) });
      return data;
    } catch (err) {
      errors.push(`${pid}: ${(err as Error).message}`);
    }
  }

  throw new MarketDataUnavailableError(
    `All configured market-data providers failed for ${upper} (${timeframe}). Details: ${errors.join(' | ')}`,
    upper,
    candidates
  );
}

export async function getMarketOverviewQuotes(symbols?: string[]) {
  const list = symbols?.length
    ? symbols
        .map((s) => resolveInstrumentSpec(s)?.symbol)
        .filter((s): s is string => Boolean(s))
        .slice(0, 40)
    : INSTRUMENTS.map((i) => i.symbol);

  const results = await Promise.all(
    list.map(async (sym) => {
      const spec = resolveInstrumentSpec(sym)!;
      try {
        const md = await getMarketData(sym, '1h', 'auto');
        return {
          symbol: sym,
          name: spec.name,
          assetClass: spec.assetClass,
          decimals: spec.decimals,
          available: true as const,
          price: md.currentPrice,
          changeAbs: md.changeAbs,
          changePct: md.changePct,
          sessionHigh: md.sessionHigh,
          sessionLow: md.sessionLow,
          provider: md.meta.provider,
          providerId: md.meta.providerId,
          mappedSymbol: md.meta.mappedSymbol,
          isProxy: md.meta.isProxy,
          dataDelaySeconds: md.meta.dataDelaySeconds,
          lastCandleTime: md.meta.lastCandleTime,
          pricingDisclaimer: md.meta.pricingDisclaimer,
          sparkline: md.candles.slice(-24).map((c) => c.close),
        };
      } catch (err) {
        return {
          symbol: sym,
          name: spec.name,
          assetClass: spec.assetClass,
          decimals: spec.decimals,
          available: false as const,
          price: null,
          changeAbs: null,
          changePct: null,
          sessionHigh: null,
          sessionLow: null,
          provider: null,
          providerId: null,
          mappedSymbol: null,
          isProxy: false,
          dataDelaySeconds: null,
          lastCandleTime: null,
          pricingDisclaimer: (err as Error).message,
          sparkline: [] as number[],
        };
      }
    })
  );
  return results;
}

export async function checkProviderHealth() {
  const probes: Array<{
    id: string;
    name: string;
    assetCoverage: string;
    requiresKey: boolean;
    keyConfigured: boolean;
    envVar: string | null;
    probeUrl: string | null;
    note: string;
  }> = [
    {
      id: 'yahoo',
      name: 'Yahoo Finance Chart API',
      assetCoverage: 'COMEX Metals futures, FX, US Index futures, Energy, DXY, Crypto',
      requiresKey: false,
      keyConfigured: true,
      envVar: null,
      probeUrl: 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=15m&range=1d',
      note: 'Public feed; futures proxies labeled explicitly with delay.',
    },
    {
      id: 'coinbase',
      name: 'Coinbase Exchange Public API',
      assetCoverage: 'BTC-USD, ETH-USD, SOL-USD spot candles',
      requiresKey: false,
      keyConfigured: true,
      envVar: null,
      probeUrl: 'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=900',
      note: 'Direct USD spot orderbook candles (distinct from CFD quotes).',
    },
    {
      id: 'binance',
      name: 'Binance Public Spot API',
      assetCoverage: 'BTCUSDT, ETHUSDT, SOLUSDT, PAXGUSDT (opt-in)',
      requiresKey: false,
      keyConfigured: true,
      envVar: null,
      probeUrl: 'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=2',
      note: 'USDT-quoted crypto exchange feed; never equated to broker CFDs.',
    },
    {
      id: 'kraken',
      name: 'Kraken Public OHLC API',
      assetCoverage: 'XXBTZUSD, XETHZUSD, PAXGUSD (opt-in)',
      requiresKey: false,
      keyConfigured: true,
      envVar: null,
      probeUrl: 'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=15',
      note: 'USD-quoted spot feed.',
    },
    {
      id: 'frankfurter',
      name: 'European Central Bank (Frankfurter)',
      assetCoverage: 'Official daily FX reference cross-check rates',
      requiresKey: false,
      keyConfigured: true,
      envVar: null,
      probeUrl: 'https://api.frankfurter.app/latest?from=EUR&to=USD',
      note: 'Reference FX benchmark only (daily fix, non-intraday).',
    },
    {
      id: 'twelvedata',
      name: 'Twelve Data Spot FX & Metals',
      assetCoverage: 'Spot XAU/USD, XAG/USD, FX majors',
      requiresKey: true,
      keyConfigured: Boolean(process.env.TWELVEDATA_API_KEY?.trim()),
      envVar: 'TWELVEDATA_API_KEY',
      probeUrl: process.env.TWELVEDATA_API_KEY?.trim()
        ? `https://api.twelvedata.com/price?symbol=XAU/USD&apikey=${encodeURIComponent(
            process.env.TWELVEDATA_API_KEY.trim()
          )}`
        : null,
      note: 'Optional spot metals & FX upgrade via server Secrets.',
    },
    {
      id: 'gemini',
      name: 'Gemini Vision & Reasoning API',
      assetCoverage: 'Chart screenshot extraction (ChartViews & Trade Eyes)',
      requiresKey: true,
      keyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      envVar: 'GEMINI_API_KEY',
      probeUrl: null,
      note: 'Active server-side using gemini-4-hydrogen when configured in Secrets.',
    },
  ];

  const checked = await Promise.all(
    probes.map(async (p) => {
      if (p.id === 'gemini') {
        return {
          id: p.id,
          name: p.name,
          assetCoverage: p.assetCoverage,
          requiresKey: p.requiresKey,
          keyConfigured: p.keyConfigured,
          envVar: p.envVar,
          status: p.keyConfigured ? 'configured' : 'missing_key',
          httpStatus: null as number | null,
          latencyMs: null as number | null,
          checkedAt: new Date().toISOString(),
          note: p.note,
        };
      }
      if (p.requiresKey && !p.keyConfigured) {
        return {
          id: p.id,
          name: p.name,
          assetCoverage: p.assetCoverage,
          requiresKey: p.requiresKey,
          keyConfigured: false,
          envVar: p.envVar,
          status: 'not_configured',
          httpStatus: null as number | null,
          latencyMs: null as number | null,
          checkedAt: new Date().toISOString(),
          note: p.note,
        };
      }
      const start = Date.now();
      try {
        const res = await fetch(p.probeUrl!, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeMasterAI/1.0)' },
          signal: AbortSignal.timeout(5500),
        });
        return {
          id: p.id,
          name: p.name,
          assetCoverage: p.assetCoverage,
          requiresKey: p.requiresKey,
          keyConfigured: p.keyConfigured,
          envVar: p.envVar,
          status: res.ok ? 'healthy' : 'degraded',
          httpStatus: res.status,
          latencyMs: Date.now() - start,
          checkedAt: new Date().toISOString(),
          note: p.note,
        };
      } catch (err) {
        return {
          id: p.id,
          name: p.name,
          assetCoverage: p.assetCoverage,
          requiresKey: p.requiresKey,
          keyConfigured: p.keyConfigured,
          envVar: p.envVar,
          status: 'offline',
          httpStatus: null as number | null,
          latencyMs: Date.now() - start,
          checkedAt: new Date().toISOString(),
          note: `${p.note} Error: ${(err as Error).message}`,
        };
      }
    })
  );

  return checked;
}
