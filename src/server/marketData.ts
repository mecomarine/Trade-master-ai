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
  if (tf === '1m') return 4_000;
  if (tf === '5m' || tf === '15m') return 6_000;
  if (tf === '30m' || tf === '1h') return 10_000;
  return 15_000;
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

const SECRET_ENV_KEYS = [
  'TWELVEDATA_API_KEY',
  'ALPHAVANTAGE_API_KEY',
  'POLYGON_API_KEY',
  'GEMINI_API_KEY',
  'TELEGRAM_BOT_TOKEN',
  'RESEND_API_KEY',
] as const;

export function redactSecrets(input: string): string {
  let out = input
    .replace(/([?&](?:apikey|apiKey|api_key|token|key)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]+/gi, '$1[REDACTED]');
  for (const envName of SECRET_ENV_KEYS) {
    const val = process.env[envName]?.trim();
    if (val && val.length >= 6) {
      out = out.split(val).join('[REDACTED]');
    }
  }
  return out;
}

async function fetchProviderJson<T>(
  url: string,
  init: RequestInit | undefined,
  providerName: string,
  timeoutMs = 9000
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new Error(
      redactSecrets(
        isTimeout
          ? `${providerName} request timed out after ${timeoutMs}ms`
          : `${providerName} network error: ${rawMsg}`
      )
    );
  }

  if (res.status === 429) {
    const retryAfter = res.headers.get('retry-after');
    throw new Error(
      `${providerName} rate limit exceeded (HTTP 429${retryAfter ? `, retry after ${retryAfter}s` : ''})`
    );
  }

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(redactSecrets(`${providerName} HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 140)}` : ''}`));
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error(`${providerName} returned invalid JSON response`);
  }
}

type FinalizeMetaInput = Omit<
  MarketDataMeta,
  | 'fetchedAt'
  | 'providerTimestamp'
  | 'localTimestamp'
  | 'lastCandleTime'
  | 'dataAgeSeconds'
  | 'connectionStatus'
  | 'freshnessStatus'
  | 'candleCount'
  | 'hasRealVolume'
  | 'bid'
  | 'ask'
  | 'spread'
> & {
  bid?: number | null;
  ask?: number | null;
  providerTimestamp?: string | null;
};

function finalizeResponse(candles: Candle[], metaBase: FinalizeMetaInput): MarketDataResponse {
  const nowSec = Math.floor(Date.now() / 1000);
  const cleaned = candles
    .filter(
      (c) =>
        Number.isFinite(c.time) &&
        c.time > 0 &&
        c.time <= nowSec + 86400 &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.open > 0 &&
        c.high > 0 &&
        c.low > 0 &&
        c.close > 0 &&
        c.high >= c.low &&
        c.high >= Math.max(c.open, c.close) * 0.999 &&
        c.low <= Math.min(c.open, c.close) * 1.001
    )
    .map((c) => ({
      time: Math.trunc(c.time),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0,
    }))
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
  const ageSec = nowSec - last.time;
  const isIntraday = metaBase.timeframe !== '1d' && metaBase.timeframe !== '1w';
  const is24x7Crypto =
    metaBase.providerId === 'coinbase' ||
    metaBase.providerId === 'binance' ||
    metaBase.providerId === 'kraken';

  if (isIntraday && ageSec > 14 * 86400) {
    throw new Error(
      `Upstream provider returned severely stale intraday candles (latest bar is ${Math.floor(ageSec / 86400)} days old).`
    );
  }
  if (isIntraday && is24x7Crypto && ageSec > 48 * 3600) {
    throw new Error(
      `24/7 crypto exchange feed returned stale intraday candles (latest bar is ${Math.round(ageSec / 3600)} hours old).`
    );
  }

  const localIso = new Date().toISOString();
  const lastCandleIso = new Date(last.time * 1000).toISOString();
  const providerIso = metaBase.providerTimestamp ?? lastCandleIso;
  const dataAgeSeconds = Math.max(0, ageSec);

  const validBid = typeof metaBase.bid === 'number' && Number.isFinite(metaBase.bid) && metaBase.bid > 0 ? metaBase.bid : null;
  const validAsk = typeof metaBase.ask === 'number' && Number.isFinite(metaBase.ask) && metaBase.ask > 0 ? metaBase.ask : null;
  const validSpread =
    validBid !== null && validAsk !== null && validAsk >= validBid
      ? Number((validAsk - validBid).toFixed(6))
      : null;

  let freshnessStatus: MarketDataMeta['freshnessStatus'] = 'FRESH';
  const dow = new Date().getUTCDay();
  const hour = new Date().getUTCHours();
  const traditionalWeekend = !is24x7Crypto && (dow === 6 || (dow === 0 && hour < 22));
  if (isIntraday && ((is24x7Crypto && dataAgeSeconds > 3600) || (!is24x7Crypto && !traditionalWeekend && dataAgeSeconds > 7200))) {
    freshnessStatus = 'STALE';
  } else if (metaBase.isProxy || metaBase.dataDelaySeconds >= 300 || dataAgeSeconds > 900) {
    freshnessStatus = 'DELAYED';
  }

  let pricingDisclaimer = metaBase.pricingDisclaimer;
  if (isIntraday && ((is24x7Crypto && ageSec > 6 * 3600) || (!is24x7Crypto && ageSec > 80 * 3600))) {
    pricingDisclaimer = `${pricingDisclaimer} [Stale feed advisory: latest closed bar is ${Math.round(ageSec / 3600)}h old.]`;
  }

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
      symbol: metaBase.symbol,
      timeframe: metaBase.timeframe,
      provider: metaBase.provider,
      providerId: metaBase.providerId,
      mappedSymbol: metaBase.mappedSymbol,
      exchangeName: metaBase.exchangeName,
      timezone: metaBase.timezone,
      currency: metaBase.currency,
      bid: validBid,
      ask: validAsk,
      spread: validSpread,
      fetchedAt: localIso,
      providerTimestamp: providerIso,
      localTimestamp: localIso,
      lastCandleTime: lastCandleIso,
      dataDelaySeconds: metaBase.dataDelaySeconds,
      dataAgeSeconds,
      connectionStatus: freshnessStatus === 'DELAYED' ? 'DELAYED' : 'CONNECTED',
      freshnessStatus,
      isProxy: metaBase.isProxy,
      pricingDisclaimer,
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

  const json = await fetchProviderJson<{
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
  }>(
    url,
    { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeMasterAI/1.0)' } },
    'Yahoo Finance',
    9000
  );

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
    const rows = await fetchProviderJson<Array<[number, number, number, number, number, number]>>(
      url,
      { headers: { 'User-Agent': 'TradeMasterAI/1.0' } },
      'Coinbase Exchange',
      8000
    );
    if (!Array.isArray(rows)) throw new Error('Coinbase Exchange returned malformed candle array');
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
  let cbBid: number | null = null;
  let cbAsk: number | null = null;
  let cbTime: string | null = null;
  try {
    const ticker = await fetchProviderJson<{ bid?: string; ask?: string; time?: string }>(
      `https://api.exchange.coinbase.com/products/${encodeURIComponent(mapping.providerSymbol)}/ticker`,
      { headers: { 'User-Agent': 'TradeMasterAI/1.0' } },
      'Coinbase Ticker',
      3500
    );
    cbBid = Number(ticker.bid) || null;
    cbAsk = Number(ticker.ask) || null;
    cbTime = ticker.time ?? null;
  } catch {
    // Non-fatal: keep bid/ask null if ticker endpoint unavailable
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
    bid: cbBid,
    ask: cbAsk,
    providerTimestamp: cbTime,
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

  const rows = await fetchProviderJson<Array<Array<string | number>>>(
    url,
    { headers: { 'User-Agent': 'TradeMasterAI/1.0' } },
    'Binance Spot',
    8000
  );
  if (!Array.isArray(rows)) throw new Error('Binance Spot returned malformed kline array');
  const candles: Candle[] = rows.map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));

  let bnBid: number | null = null;
  let bnAsk: number | null = null;
  try {
    const bbo = await fetchProviderJson<{ bidPrice?: string; askPrice?: string }>(
      `https://api.binance.com/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(mapping.providerSymbol)}`,
      { headers: { 'User-Agent': 'TradeMasterAI/1.0' } },
      'Binance BookTicker',
      3500
    );
    bnBid = Number(bbo.bidPrice) || null;
    bnAsk = Number(bbo.askPrice) || null;
  } catch {
    // Keep null if bookTicker unavailable
  }

  return finalizeResponse(candles, {
    symbol,
    timeframe,
    provider: 'Binance Spot',
    providerId: 'binance',
    mappedSymbol: mapping.providerSymbol,
    exchangeName: mapping.exchangeLabel,
    timezone: 'UTC',
    currency: spec.quoteCurrency,
    bid: bnBid,
    ask: bnAsk,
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
  const json = await fetchProviderJson<{
    error?: string[];
    result?: Record<string, Array<Array<string | number>> | number>;
  }>(url, undefined, 'Kraken Spot', 8000);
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

  let krBid: number | null = null;
  let krAsk: number | null = null;
  try {
    const tJson = await fetchProviderJson<{
      error?: string[];
      result?: Record<string, { b?: string[]; a?: string[] }>;
    }>(
      `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(mapping.providerSymbol)}`,
      undefined,
      'Kraken Ticker',
      3500
    );
    const tKey = Object.keys(tJson.result ?? {})[0];
    if (tKey && tJson.result?.[tKey]) {
      krBid = Number(tJson.result[tKey].b?.[0]) || null;
      krAsk = Number(tJson.result[tKey].a?.[0]) || null;
    }
  } catch {
    // Keep null if ticker unavailable
  }

  return finalizeResponse(candles, {
    symbol,
    timeframe,
    provider: 'Kraken Spot',
    providerId: 'kraken',
    mappedSymbol: mapping.providerSymbol,
    exchangeName: 'Kraken Exchange USD',
    timezone: 'UTC',
    currency: 'USD',
    bid: krBid,
    ask: krAsk,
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
  const json = await fetchProviderJson<{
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
  }>(url, undefined, 'Twelve Data', 9000);
  if (json.status === 'error' || !json.values?.length) {
    throw new Error(redactSecrets(`Twelve Data error: ${json.message ?? 'empty response'}`));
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
        redactSecrets(
          `Explicit provider "${preferredProvider}" failed for ${upper} (${timeframe}): ${(err as Error).message}. No synthetic substitute generated.`
        ),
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
      errors.push(redactSecrets(`${pid}: ${(err as Error).message}`));
    }
  }

  throw new MarketDataUnavailableError(
    redactSecrets(
      `All configured market-data providers failed for ${upper} (${timeframe}). Details: ${errors.join(' | ')}`
    ),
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
      assetCoverage: 'Spot XAU/USD, XAG/USD, FX majors & crosses',
      requiresKey: true,
      keyConfigured: Boolean(process.env.TWELVEDATA_API_KEY?.trim()),
      envVar: 'TWELVEDATA_API_KEY',
      probeUrl: process.env.TWELVEDATA_API_KEY?.trim()
        ? `https://api.twelvedata.com/price?symbol=XAU/USD&apikey=${encodeURIComponent(
            process.env.TWELVEDATA_API_KEY.trim()
          )}`
        : null,
      note: 'Primary Spot XAU/USD & FX provider when API key is configured in server Secrets.',
    },
    {
      id: 'alphavantage',
      name: 'Alpha Vantage FX & Precious Metals',
      assetCoverage: 'Spot FX & XAU/USD reference exchange rate',
      requiresKey: true,
      keyConfigured: Boolean(process.env.ALPHAVANTAGE_API_KEY?.trim()),
      envVar: 'ALPHAVANTAGE_API_KEY',
      probeUrl: process.env.ALPHAVANTAGE_API_KEY?.trim()
        ? `https://www.alphavantage.co/query?function=CURRENCY_EXCHANGE_RATE&from_currency=XAU&to_currency=USD&apikey=${encodeURIComponent(
            process.env.ALPHAVANTAGE_API_KEY.trim()
          )}`
        : null,
      note: 'Configured macro/FX cross-check probe.',
    },
    {
      id: 'polygon',
      name: 'Polygon.io Market Data',
      assetCoverage: 'Institutional FX, Metals & Indices aggregates',
      requiresKey: true,
      keyConfigured: Boolean(process.env.POLYGON_API_KEY?.trim()),
      envVar: 'POLYGON_API_KEY',
      probeUrl: process.env.POLYGON_API_KEY?.trim()
        ? `https://api.polygon.io/v2/aggs/ticker/C:EURUSD/prev?adjusted=true&apiKey=${encodeURIComponent(
            process.env.POLYGON_API_KEY.trim()
          )}`
        : null,
      note: 'Optional institutional market data probe.',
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
          note: redactSecrets(`${p.note} Error: ${(err as Error).message}`),
        };
      }
    })
  );

  return checked;
}
