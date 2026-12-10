import {
  ALL_TIMEFRAMES,
  buildDynamicCryptoSpec,
  buildForexSpec,
  EXTRA_INDEX_METAL_ENERGY_SPECS,
  formatDisplayPair,
  INSTRUMENTS,
  registerDynamicInstrument,
} from '../shared/instruments.ts';
import type { DiscoveredInstrument, InstrumentSpec, ProviderId } from '../shared/types.ts';

export interface ProviderDiscoveryStatus {
  providerId: Exclude<ProviderId, 'auto'> | 'frankfurter';
  providerName: string;
  status: 'ok' | 'degraded' | 'skipped';
  discoveredCount: number;
  latencyMs: number;
  note: string;
}

export interface DiscoveryCatalogueResponse {
  discoveredAt: string;
  cached: boolean;
  totalCount: number;
  countsByClass: Record<string, number>;
  countsByProvider: Record<string, number>;
  providerStatuses: ProviderDiscoveryStatus[];
  instruments: DiscoveredInstrument[];
}

const TTL_MS = 15 * 60_000; // 15-minute live discovery cache
let cachedCatalogue: DiscoveryCatalogueResponse | null = null;
let cacheExpiresAt = 0;

// Popular priority FX pairs always surfaced first within Forex (supplemented dynamically by all ECB Frankfurter crosses!)
const PRIORITY_FX_PAIRS: Array<[string, string]> = [
  // Majors
  ['EUR', 'USD'], ['GBP', 'USD'], ['USD', 'JPY'], ['USD', 'CHF'],
  ['AUD', 'USD'], ['USD', 'CAD'], ['NZD', 'USD'],
  // Minors / Crosses
  ['EUR', 'GBP'], ['EUR', 'JPY'], ['EUR', 'AUD'], ['EUR', 'CAD'],
  ['EUR', 'CHF'], ['EUR', 'NZD'],
  ['GBP', 'JPY'], ['GBP', 'AUD'], ['GBP', 'CAD'], ['GBP', 'CHF'], ['GBP', 'NZD'],
  ['AUD', 'JPY'], ['AUD', 'CAD'], ['AUD', 'CHF'], ['AUD', 'NZD'],
  ['NZD', 'JPY'], ['NZD', 'CAD'], ['NZD', 'CHF'],
  ['CAD', 'JPY'], ['CAD', 'CHF'], ['CHF', 'JPY'],
  // Exotics
  ['USD', 'ZAR'], ['USD', 'TRY'], ['USD', 'MXN'], ['USD', 'SGD'],
  ['USD', 'PLN'], ['USD', 'SEK'], ['USD', 'NOK'], ['USD', 'DKK'],
  ['USD', 'HKD'], ['USD', 'CNH'], ['USD', 'CZK'], ['USD', 'HUF'],
  ['USD', 'INR'], ['USD', 'BRL'], ['USD', 'THB'], ['USD', 'ILS'],
  ['EUR', 'TRY'], ['EUR', 'ZAR'], ['EUR', 'PLN'], ['EUR', 'SEK'], ['EUR', 'NOK'], ['EUR', 'MXN'],
  ['GBP', 'ZAR'], ['GBP', 'SGD'], ['GBP', 'PLN'], ['GBP', 'SEK'], ['GBP', 'NOK'],
];

const POPULAR_CRYPTO_PRIORITY = new Map<string, number>(
  ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'LTC', 'LINK', 'AVAX', 'DOT', 'TRX', 'MATIC', 'POL', 'UNI', 'ATOM', 'NEAR', 'SUI', 'TON', 'APT', 'ARB', 'OP', 'SHIB', 'BCH', 'XLM', 'ICP', 'AAVE', 'FIL', 'INJ', 'RENDER', 'FET', 'HBAR', 'ALGO', 'VET', 'PEPE'].map(
    (b, i) => [b, i]
  )
);

function freshnessLabel(delaySec: number): string {
  if (delaySec <= 10) return 'Real-time spot (~2–10s)';
  if (delaySec <= 60) return 'Near real-time (~1m)';
  if (delaySec <= 600) return `Delayed ~${Math.round(delaySec / 60)}m`;
  return `Session / delayed ~${Math.round(delaySec / 60)}m`;
}

function specToDiscovered(spec: InstrumentSpec, providerOverride?: Exclude<ProviderId, 'auto'>): DiscoveredInstrument {
  const pid = providerOverride ?? spec.defaultProvider;
  const mapping = spec.mappings[pid] ?? Object.values(spec.mappings)[0]!;
  const alt = (Object.entries(spec.mappings) as Array<
    [Exclude<ProviderId, 'auto'>, NonNullable<InstrumentSpec['mappings'][Exclude<ProviderId, 'auto'>]>]
  >)
    .filter(([k]) => k !== pid)
    .map(([k, m]) => ({
      providerId: k,
      providerSymbol: m.providerSymbol,
      exchangeLabel: m.exchangeLabel,
      quoteCurrency: k === 'binance' && m.providerSymbol.endsWith('USDT') ? 'USDT' : spec.quoteCurrency,
      isProxy: m.isProxy,
    }));

  const provLabel =
    pid === 'yahoo'
      ? 'Yahoo Finance'
      : pid === 'coinbase'
      ? 'Coinbase Exchange'
      : pid === 'binance'
      ? 'Binance Spot'
      : pid === 'kraken'
      ? 'Kraken Spot'
      : pid === 'twelvedata'
      ? 'Twelve Data'
      : 'Frankfurter ECB';

  const base =
    spec.baseCurrency ??
    (spec.symbol.length === 6 && spec.assetClass === 'forex'
      ? spec.symbol.slice(0, 3)
      : spec.symbol.endsWith('USDT')
      ? spec.symbol.slice(0, -4)
      : spec.symbol.endsWith('USD') && spec.symbol.length > 3 && spec.assetClass !== 'indices'
      ? spec.symbol.slice(0, -3)
      : spec.symbol);

  return {
    symbol: spec.symbol,
    displayPair: spec.displayPair ?? formatDisplayPair(spec.symbol),
    name: spec.name,
    assetClass: spec.assetClass,
    subClass:
      spec.subClass ??
      (spec.assetClass === 'forex'
        ? 'major'
        : spec.assetClass === 'crypto'
        ? spec.quoteCurrency === 'USDT'
          ? 'spot_usdt'
          : 'spot_usd'
        : spec.assetClass),
    baseCurrency: base,
    quoteCurrency: spec.quoteCurrency,
    provider: provLabel,
    providerId: pid,
    providerSymbol: mapping.providerSymbol,
    exchangeOrBroker: mapping.exchangeLabel,
    availableTimeframes: spec.availableTimeframes ?? ALL_TIMEFRAMES,
    tradingStatus: spec.tradingStatus ?? (spec.assetClass === 'crypto' ? 'ACTIVE' : 'SESSION_BASED'),
    dataFreshness: freshnessLabel(mapping.delaySeconds),
    delaySeconds: mapping.delaySeconds,
    minPriceIncrement: spec.tickSize,
    pipSize: spec.pipSize,
    decimals: spec.decimals,
    contractSize: spec.contractSize,
    typicalSpreadPips: spec.typicalSpreadPips,
    isProxy: mapping.isProxy,
    pricingNote: mapping.pricingNote,
    alternateProviders: alt,
  };
}

function normalizeKrakenAsset(code: string): string {
  const map: Record<string, string> = {
    XXBT: 'BTC', XBT: 'BTC', XETH: 'ETH', XLTC: 'LTC', XXRP: 'XRP', XXLM: 'XLM',
    XXDG: 'DOGE', XDG: 'DOGE', ZUSD: 'USD', ZEUR: 'EUR', ZGBP: 'GBP', ZJPY: 'JPY',
    ZCAD: 'CAD', ZAUD: 'AUD', ZCHF: 'CHF',
  };
  return map[code] ?? code.replace(/^[XZ](?=[A-Z]{3}$)/, '');
}

async function discoverCoinbase(): Promise<{ status: ProviderDiscoveryStatus; specs: InstrumentSpec[] }> {
  const start = Date.now();
  try {
    const res = await fetch('https://api.exchange.coinbase.com/products', {
      headers: { 'User-Agent': 'TradeMasterAI/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as Array<{
      id: string;
      base_currency: string;
      quote_currency: string;
      quote_increment: string;
      status: string;
      trading_disabled?: boolean;
      display_name?: string;
    }>;

    const specs: InstrumentSpec[] = [];
    for (const r of rows) {
      if (r.status !== 'online' || r.trading_disabled) continue;
      if (!['USD', 'EUR', 'GBP', 'USDT', 'USDC'].includes(r.quote_currency)) continue;
      if (!/^[A-Z0-9]{2,8}$/.test(r.base_currency)) continue;
      // Exclude stablecoin-to-fiat duplicate noise unless USDC/USDT explicitly USD
      const tick = Number(r.quote_increment) || 0.01;
      const spec = buildDynamicCryptoSpec({
        base: r.base_currency,
        quote: r.quote_currency,
        providerId: 'coinbase',
        providerSymbol: r.id,
        tickSize: tick,
        name: `${r.base_currency} / ${r.quote_currency} (Coinbase Spot)`,
      });
      specs.push(spec);
    }

    return {
      status: {
        providerId: 'coinbase',
        providerName: 'Coinbase Exchange',
        status: 'ok',
        discoveredCount: specs.length,
        latencyMs: Date.now() - start,
        note: `Discovered ${specs.length} active spot products (USD/EUR/GBP/USDT/USDC).`,
      },
      specs,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'coinbase',
        providerName: 'Coinbase Exchange',
        status: 'degraded',
        discoveredCount: 0,
        latencyMs: Date.now() - start,
        note: `Discovery failed: ${(err as Error).message}`,
      },
      specs: [],
    };
  }
}

async function discoverBinance(): Promise<{ status: ProviderDiscoveryStatus; specs: InstrumentSpec[] }> {
  const start = Date.now();
  try {
    const res = await fetch('https://api.binance.com/api/v3/exchangeInfo?permissions=SPOT', {
      headers: { 'User-Agent': 'TradeMasterAI/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      symbols?: Array<{
        symbol: string;
        status: string;
        baseAsset: string;
        quoteAsset: string;
        filters?: Array<{ filterType: string; tickSize?: string }>;
      }>;
    };

    const specs: InstrumentSpec[] = [];
    for (const s of json.symbols ?? []) {
      if (s.status !== 'TRADING') continue;
      if (!['USDT', 'USDC', 'EUR', 'BTC'].includes(s.quoteAsset)) continue;
      if (!/^[A-Z0-9]{2,8}$/.test(s.baseAsset)) continue;
      // Keep USDT & USDC comprehensive; keep EUR/BTC focused on major bases to avoid overwhelming table size
      if ((s.quoteAsset === 'BTC' || s.quoteAsset === 'EUR') && !POPULAR_CRYPTO_PRIORITY.has(s.baseAsset)) {
        continue;
      }
      const pf = s.filters?.find((f) => f.filterType === 'PRICE_FILTER');
      const tick = pf?.tickSize ? Number(pf.tickSize) : 0.0001;
      const spec = buildDynamicCryptoSpec({
        base: s.baseAsset,
        quote: s.quoteAsset,
        providerId: 'binance',
        providerSymbol: s.symbol,
        tickSize: tick,
        name: `${s.baseAsset} / ${s.quoteAsset} (Binance Spot)`,
      });
      specs.push(spec);
    }

    return {
      status: {
        providerId: 'binance',
        providerName: 'Binance Spot',
        status: 'ok',
        discoveredCount: specs.length,
        latencyMs: Date.now() - start,
        note: `Discovered ${specs.length} active spot trading pairs (distinct from USD spot prices).`,
      },
      specs,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'binance',
        providerName: 'Binance Spot',
        status: 'degraded',
        discoveredCount: 0,
        latencyMs: Date.now() - start,
        note: `Discovery failed: ${(err as Error).message}`,
      },
      specs: [],
    };
  }
}

async function discoverKraken(): Promise<{ status: ProviderDiscoveryStatus; specs: InstrumentSpec[] }> {
  const start = Date.now();
  try {
    const res = await fetch('https://api.kraken.com/0/public/AssetPairs', {
      headers: { 'User-Agent': 'TradeMasterAI/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      result?: Record<
        string,
        {
          altname: string;
          wsname?: string;
          base: string;
          quote: string;
          pair_decimals: number;
          status?: string;
        }
      >;
    };

    const specs: InstrumentSpec[] = [];
    for (const [pairKey, info] of Object.entries(json.result ?? {})) {
      if (info.status && info.status !== 'online') continue;
      if (pairKey.endsWith('.d')) continue; // dark pool
      const base = normalizeKrakenAsset(info.base);
      const quote = normalizeKrakenAsset(info.quote);
      if (!['USD', 'EUR', 'USDT'].includes(quote)) continue;
      if (!/^[A-Z0-9]{2,8}$/.test(base)) continue;
      const tick = 10 ** -(info.pair_decimals ?? 4);
      const spec = buildDynamicCryptoSpec({
        base,
        quote,
        providerId: 'kraken',
        providerSymbol: pairKey,
        tickSize: tick,
        name: `${base} / ${quote} (Kraken Spot)`,
      });
      specs.push(spec);
    }

    return {
      status: {
        providerId: 'kraken',
        providerName: 'Kraken Spot',
        status: 'ok',
        discoveredCount: specs.length,
        latencyMs: Date.now() - start,
        note: `Discovered ${specs.length} active spot AssetPairs.`,
      },
      specs,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'kraken',
        providerName: 'Kraken Spot',
        status: 'degraded',
        discoveredCount: 0,
        latencyMs: Date.now() - start,
        note: `Discovery failed: ${(err as Error).message}`,
      },
      specs: [],
    };
  }
}

async function discoverForexFromECB(): Promise<{ status: ProviderDiscoveryStatus; specs: InstrumentSpec[] }> {
  const start = Date.now();
  const seen = new Set<string>();
  const specs: InstrumentSpec[] = [];

  const addPair = (b: string, q: string) => {
    if (b === q) return;
    const key = `${b}${q}`;
    if (seen.has(key)) return;
    seen.add(key);
    specs.push(buildForexSpec(b, q));
  };

  for (const [b, q] of PRIORITY_FX_PAIRS) addPair(b, q);

  try {
    const res = await fetch('https://api.frankfurter.app/currencies', {
      headers: { 'User-Agent': 'TradeMasterAI/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const currencies = (await res.json()) as Record<string, string>;
    const codes = Object.keys(currencies).filter((c) => /^[A-Z]{3}$/.test(c));
    // Dynamically generate USD-anchored, EUR-anchored, GBP-anchored, and JPY-anchored crosses from official ECB currency roster
    for (const c of codes) {
      if (['EUR', 'GBP', 'AUD', 'NZD'].includes(c)) addPair(c, 'USD');
      else if (c !== 'USD') addPair('USD', c);
      if (c !== 'EUR') addPair('EUR', c);
      if (c !== 'GBP' && ['JPY', 'CHF', 'AUD', 'CAD', 'NZD', 'ZAR', 'TRY', 'MXN', 'SGD', 'PLN', 'SEK', 'NOK', 'HKD', 'DKK'].includes(c)) {
        addPair('GBP', c);
      }
      if (c !== 'JPY' && ['AUD', 'NZD', 'CAD', 'CHF', 'SGD', 'ZAR', 'NOK', 'SEK', 'MXN', 'TRY'].includes(c)) {
        addPair(c, 'JPY');
      }
    }

    return {
      status: {
        providerId: 'frankfurter',
        providerName: 'ECB Frankfurter + Yahoo FX',
        status: 'ok',
        discoveredCount: specs.length,
        latencyMs: Date.now() - start,
        note: `Synthesized ${specs.length} major, minor & exotic FX pairs from ${codes.length} live ECB reference currencies.`,
      },
      specs,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'frankfurter',
        providerName: 'ECB Frankfurter + Yahoo FX',
        status: 'degraded',
        discoveredCount: specs.length,
        latencyMs: Date.now() - start,
        note: `ECB currency list degraded (${(err as Error).message}); loaded ${specs.length} core FX pairs.`,
      },
      specs,
    };
  }
}

export async function discoverAllInstruments(forceRefresh = false): Promise<DiscoveryCatalogueResponse> {
  if (!forceRefresh && cachedCatalogue && Date.now() < cacheExpiresAt) {
    return { ...cachedCatalogue, cached: true };
  }

  const [fxRes, cbRes, bnRes, krRes] = await Promise.all([
    discoverForexFromECB(),
    discoverCoinbase(),
    discoverBinance(),
    discoverKraken(),
  ]);

  // Map keyed strictly by canonical symbol (so BTCUSD and BTCUSDT remain SEPARATE entries!)
  const bySymbol = new Map<string, DiscoveredInstrument>();

  // 1. Seed curated core instruments (Metals, Majors, Indices, Crypto USD, Energy, Macro)
  for (const s of [...INSTRUMENTS, ...EXTRA_INDEX_METAL_ENERGY_SPECS]) {
    registerDynamicInstrument(s);
    bySymbol.set(s.symbol, specToDiscovered(s));
  }

  // 2. Merge Forex majors, minors & exotics
  for (const s of fxRes.specs) {
    registerDynamicInstrument(s);
    if (!bySymbol.has(s.symbol)) {
      bySymbol.set(s.symbol, specToDiscovered(s));
    }
  }

  // 3. Merge Coinbase, Binance, Kraken — merging ONLY alternate exchanges sharing the EXACT same base + quote!
  //    e.g., BTCUSD keeps Coinbase + Kraken as alternates; BTCUSDT stays strictly distinct on Binance!
  const mergeCrypto = (list: InstrumentSpec[]) => {
    for (const s of list) {
      // Skip fiat pairs Kraken might return (e.g. EURUSD) so FX stays classified as forex
      if (bySymbol.has(s.symbol) && bySymbol.get(s.symbol)!.assetClass === 'forex') continue;

      const existing = bySymbol.get(s.symbol);
      const pid = s.defaultProvider;
      const m = s.mappings[pid];
      if (!existing) {
        registerDynamicInstrument(s);
        bySymbol.set(s.symbol, specToDiscovered(s, pid));
      } else if (m && existing.providerId !== pid && !existing.alternateProviders.some((a) => a.providerId === pid)) {
        registerDynamicInstrument(s);
        existing.alternateProviders.push({
          providerId: pid,
          providerSymbol: m.providerSymbol,
          exchangeLabel: m.exchangeLabel,
          quoteCurrency: s.quoteCurrency,
          isProxy: m.isProxy,
        });
      }
    }
  };

  mergeCrypto(cbRes.specs);
  mergeCrypto(bnRes.specs);
  mergeCrypto(krRes.specs);

  const yahooRefCount = [...INSTRUMENTS, ...EXTRA_INDEX_METAL_ENERGY_SPECS].filter((x) => x.mappings.yahoo).length;
  const providerStatuses: ProviderDiscoveryStatus[] = [
    fxRes.status,
    cbRes.status,
    bnRes.status,
    krRes.status,
    {
      providerId: 'yahoo',
      providerName: 'Yahoo Finance Metals/Indices/Energy',
      status: 'ok',
      discoveredCount: yahooRefCount,
      latencyMs: 0,
      note: `${yahooRefCount} licensed reference futures/index mappings (XAUUSD, XAGUSD, XPTUSD, XPDUSD, NAS100, US30, SPX500, US2000, DE40, UK100, JP225, WTI, BRENT, NATGAS, DXY).`,
    },
    {
      providerId: 'twelvedata',
      providerName: 'Twelve Data',
      status: process.env.TWELVEDATA_API_KEY?.trim() ? 'ok' : 'skipped',
      discoveredCount: process.env.TWELVEDATA_API_KEY?.trim() ? fxRes.specs.length + 2 : 0,
      latencyMs: 0,
      note: process.env.TWELVEDATA_API_KEY?.trim()
        ? 'Server key configured — priority spot FX & metals upgrade active.'
        : 'Optional server key not configured; using public exchange/indicative feeds.',
    },
  ];

  // Deterministic institutional sort: Metals -> Major FX -> Indices -> Energy/Macro -> Priority Crypto -> Minor/Exotic FX -> Remaining Crypto
  const rankItem = (d: DiscoveredInstrument): number => {
    if (d.symbol === 'XAUUSD') return 0;
    if (d.symbol === 'XAGUSD') return 1;
    if (d.assetClass === 'metals') return 2;
    if (d.assetClass === 'forex' && d.subClass === 'major') return 10;
    if (d.assetClass === 'indices') return 20;
    if (d.assetClass === 'energy' || d.assetClass === 'macro') return 30;
    if (d.assetClass === 'crypto' && POPULAR_CRYPTO_PRIORITY.has(d.baseCurrency)) {
      const qRank = d.quoteCurrency === 'USD' ? 0 : d.quoteCurrency === 'USDT' ? 0.2 : 0.6;
      return 40 + (POPULAR_CRYPTO_PRIORITY.get(d.baseCurrency)! * 1 + qRank);
    }
    if (d.assetClass === 'forex' && d.subClass === 'minor') return 200;
    if (d.assetClass === 'forex' && d.subClass === 'exotic') return 300;
    if (d.assetClass === 'crypto' && d.quoteCurrency === 'USD') return 400;
    if (d.assetClass === 'crypto' && d.quoteCurrency === 'USDT') return 500;
    return 600;
  };

  const all = Array.from(bySymbol.values()).sort((a, b) => {
    const ra = rankItem(a);
    const rb = rankItem(b);
    if (ra !== rb) return ra - rb;
    return a.symbol.localeCompare(b.symbol);
  });

  const countsByClass: Record<string, number> = {};
  const countsByProvider: Record<string, number> = {};
  for (const item of all) {
    countsByClass[item.assetClass] = (countsByClass[item.assetClass] ?? 0) + 1;
    countsByProvider[item.providerId] = (countsByProvider[item.providerId] ?? 0) + 1;
  }

  cachedCatalogue = {
    discoveredAt: new Date().toISOString(),
    cached: false,
    totalCount: all.length,
    countsByClass,
    countsByProvider,
    providerStatuses,
    instruments: all,
  };
  cacheExpiresAt = Date.now() + TTL_MS;

  return cachedCatalogue;
}

// Live demonstration that BTC/USD and BTC/USDT are NOT identical prices!
export async function fetchCrossPairBasis(base = 'BTC') {
  const b = base.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'DOGE'].includes(b)) {
    throw new Error('Basis comparison supports BTC, ETH, SOL, XRP, ADA, DOGE.');
  }
  const krakenMap: Record<string, string> = {
    BTC: 'XXBTZUSD', ETH: 'XETHZUSD', SOL: 'SOLUSD', XRP: 'XXRPZUSD', ADA: 'ADAUSD', DOGE: 'XDGUSD',
  };

  const [cb, bn, kr] = await Promise.all([
    fetch(`https://api.exchange.coinbase.com/products/${b}-USD/ticker`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { price?: string; bid?: string; ask?: string } | null) =>
        d?.price ? { exchange: 'Coinbase Exchange', pair: `${b}/USD`, quote: 'USD', price: Number(d.price), bid: Number(d.bid ?? d.price), ask: Number(d.ask ?? d.price) } : null
      )
      .catch(() => null),
    fetch(`https://api.binance.com/api/v3/ticker/bookTicker?symbol=${b}USDT`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { bidPrice?: string; askPrice?: string } | null) =>
        d?.bidPrice && d?.askPrice
          ? { exchange: 'Binance Spot', pair: `${b}/USDT`, quote: 'USDT', price: (Number(d.bidPrice) + Number(d.askPrice)) / 2, bid: Number(d.bidPrice), ask: Number(d.askPrice) }
          : null
      )
      .catch(() => null),
    fetch(`https://api.kraken.com/0/public/Ticker?pair=${krakenMap[b]}`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { result?: Record<string, { c?: string[]; b?: string[]; a?: string[] }> } | null) => {
        const first = j?.result ? Object.values(j.result)[0] : null;
        return first?.c?.[0]
          ? { exchange: 'Kraken Spot', pair: `${b}/USD`, quote: 'USD', price: Number(first.c[0]), bid: Number(first.b?.[0] ?? first.c[0]), ask: Number(first.a?.[0] ?? first.c[0]) }
          : null;
      })
      .catch(() => null),
  ]);

  const quotes = [cb, bn, kr].filter((x): x is NonNullable<typeof x> => x !== null);
  let usdtVsUsdAbs: number | null = null;
  let usdtVsUsdBps: number | null = null;
  if (cb && bn && cb.price > 0) {
    usdtVsUsdAbs = Number((bn.price - cb.price).toFixed(b === 'BTC' || b === 'ETH' ? 2 : 5));
    usdtVsUsdBps = Number((((bn.price - cb.price) / cb.price) * 10000).toFixed(2));
  }

  return {
    base: b,
    fetchedAt: new Date().toISOString(),
    quotes,
    usdtVsUsdAbs,
    usdtVsUsdBps,
    note:
      usdtVsUsdAbs !== null
        ? `Live spread: ${b}/USDT (Binance) differs from ${b}/USD (Coinbase) by ${usdtVsUsdAbs >= 0 ? '+' : ''}${usdtVsUsdAbs} (${usdtVsUsdBps} bps). Never assume USD and USDT pairs or broker CFDs have identical prices.`
        : 'Partial exchange ticker availability; always verify quote currency before execution.',
  };
}
