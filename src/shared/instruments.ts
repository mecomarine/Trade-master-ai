import type { InstrumentSpec, Timeframe } from './types.ts';

export const TIMEFRAMES: Array<{ id: Timeframe; label: string; short: string; minutes: number; htf: Timeframe | null }> = [
  { id: '1m', label: '1 MINUTE', short: '1m', minutes: 1, htf: '15m' },
  { id: '5m', label: '5 MINUTES', short: '5m', minutes: 5, htf: '1h' },
  { id: '15m', label: '15 MINUTES', short: '15m', minutes: 15, htf: '1h' },
  { id: '30m', label: '30 MINUTES', short: '30m', minutes: 30, htf: '4h' },
  { id: '1h', label: '1 HOUR', short: '1H', minutes: 60, htf: '4h' },
  { id: '4h', label: '4 HOURS', short: '4H', minutes: 240, htf: '1d' },
  { id: '1d', label: 'DAILY', short: '1D', minutes: 1440, htf: '1w' },
  { id: '1w', label: 'WEEKLY', short: '1W', minutes: 10080, htf: null },
];

export const TIMEFRAME_MAP: Record<Timeframe, (typeof TIMEFRAMES)[number]> = Object.fromEntries(
  TIMEFRAMES.map((t) => [t.id, t])
) as Record<Timeframe, (typeof TIMEFRAMES)[number]>;

export const INSTRUMENTS: InstrumentSpec[] = [
  {
    symbol: 'XAUUSD',
    name: 'Gold / US Dollar',
    assetClass: 'metals',
    decimals: 2,
    pipSize: 0.1,
    tickSize: 0.01,
    contractSize: 100, // 100 troy oz per standard lot
    pipValuePerLotUsd: 10,
    quoteCurrency: 'USD',
    typicalSpreadPips: 2.0,
    correlationGroup: 'GOLD_USD_INVERSE',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'GC=F',
        exchangeLabel: 'COMEX Gold Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'COMEX active front-month Gold futures proxy. May differ from OTC broker spot XAUUSD CFD by futures basis/carry spread.',
        delaySeconds: 600,
      },
      twelvedata: {
        providerSymbol: 'XAU/USD',
        exchangeLabel: 'Twelve Data Spot Metals',
        isProxy: false,
        pricingNote: 'Spot XAU/USD composite reference feed.',
        delaySeconds: 60,
      },
      kraken: {
        providerSymbol: 'PAXGUSD',
        exchangeLabel: 'Kraken PAXG/USD (Tokenized Gold)',
        isProxy: true,
        pricingNote: 'PAXG crypto-exchange gold token. NOT identical to broker XAUUSD CFD.',
        delaySeconds: 15,
      },
      binance: {
        providerSymbol: 'PAXGUSDT',
        exchangeLabel: 'Binance PAXG/USDT (Tokenized Gold)',
        isProxy: true,
        pricingNote: 'PAXG/USDT exchange spot token. NOT identical to broker XAUUSD CFD.',
        delaySeconds: 5,
      },
    },
  },
  {
    symbol: 'XAGUSD',
    name: 'Silver / US Dollar',
    assetClass: 'metals',
    decimals: 3,
    pipSize: 0.01,
    tickSize: 0.001,
    contractSize: 5000,
    pipValuePerLotUsd: 50,
    quoteCurrency: 'USD',
    typicalSpreadPips: 3.0,
    correlationGroup: 'GOLD_USD_INVERSE',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'SI=F',
        exchangeLabel: 'COMEX Silver Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'COMEX Silver futures proxy; basis differs from spot XAGUSD CFD.',
        delaySeconds: 600,
      },
      twelvedata: {
        providerSymbol: 'XAG/USD',
        exchangeLabel: 'Twelve Data Spot Metals',
        isProxy: false,
        pricingNote: 'Spot XAG/USD composite feed.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'EURUSD',
    name: 'Euro / US Dollar',
    assetClass: 'forex',
    decimals: 5,
    pipSize: 0.0001,
    tickSize: 0.00001,
    contractSize: 100000,
    pipValuePerLotUsd: 10,
    quoteCurrency: 'USD',
    typicalSpreadPips: 0.8,
    correlationGroup: 'USD_INVERSE_FX',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'EURUSD=X',
        exchangeLabel: 'Interbank FX Indicative (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Indicative FX mid-rate; retail broker CFD bid/ask differs by spread and liquidity provider.',
        delaySeconds: 60,
      },
      twelvedata: {
        providerSymbol: 'EUR/USD',
        exchangeLabel: 'Twelve Data Forex',
        isProxy: false,
        pricingNote: 'Twelve Data EUR/USD composite reference.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'GBPUSD',
    name: 'British Pound / US Dollar',
    assetClass: 'forex',
    decimals: 5,
    pipSize: 0.0001,
    tickSize: 0.00001,
    contractSize: 100000,
    pipValuePerLotUsd: 10,
    quoteCurrency: 'USD',
    typicalSpreadPips: 1.2,
    correlationGroup: 'USD_INVERSE_FX',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'GBPUSD=X',
        exchangeLabel: 'Interbank FX Indicative (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Indicative FX mid-rate; check broker spread before executing.',
        delaySeconds: 60,
      },
      twelvedata: {
        providerSymbol: 'GBP/USD',
        exchangeLabel: 'Twelve Data Forex',
        isProxy: false,
        pricingNote: 'Twelve Data GBP/USD composite.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'USDJPY',
    name: 'US Dollar / Japanese Yen',
    assetClass: 'forex',
    decimals: 3,
    pipSize: 0.01,
    tickSize: 0.001,
    contractSize: 100000,
    pipValuePerLotUsd: 6.5, // dynamically refined using live price in risk calc
    quoteCurrency: 'JPY',
    typicalSpreadPips: 1.0,
    correlationGroup: 'USD_LONG_FX',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'USDJPY=X',
        exchangeLabel: 'Interbank FX Indicative (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Indicative FX mid-rate.',
        delaySeconds: 60,
      },
      twelvedata: {
        providerSymbol: 'USD/JPY',
        exchangeLabel: 'Twelve Data Forex',
        isProxy: false,
        pricingNote: 'Twelve Data USD/JPY composite.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'AUDUSD',
    name: 'Australian Dollar / US Dollar',
    assetClass: 'forex',
    decimals: 5,
    pipSize: 0.0001,
    tickSize: 0.00001,
    contractSize: 100000,
    pipValuePerLotUsd: 10,
    quoteCurrency: 'USD',
    typicalSpreadPips: 1.1,
    correlationGroup: 'USD_INVERSE_FX',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'AUDUSD=X',
        exchangeLabel: 'Interbank FX Indicative (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Indicative FX mid-rate.',
        delaySeconds: 60,
      },
      twelvedata: {
        providerSymbol: 'AUD/USD',
        exchangeLabel: 'Twelve Data Forex',
        isProxy: false,
        pricingNote: 'Twelve Data AUD/USD composite.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'USDCAD',
    name: 'US Dollar / Canadian Dollar',
    assetClass: 'forex',
    decimals: 5,
    pipSize: 0.0001,
    tickSize: 0.00001,
    contractSize: 100000,
    pipValuePerLotUsd: 7.2,
    quoteCurrency: 'CAD',
    typicalSpreadPips: 1.4,
    correlationGroup: 'USD_LONG_FX',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'USDCAD=X',
        exchangeLabel: 'Interbank FX Indicative (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Indicative FX mid-rate.',
        delaySeconds: 60,
      },
      twelvedata: {
        providerSymbol: 'USD/CAD',
        exchangeLabel: 'Twelve Data Forex',
        isProxy: false,
        pricingNote: 'Twelve Data USD/CAD composite.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'USDCHF',
    name: 'US Dollar / Swiss Franc',
    assetClass: 'forex',
    decimals: 5,
    pipSize: 0.0001,
    tickSize: 0.00001,
    contractSize: 100000,
    pipValuePerLotUsd: 11.2,
    quoteCurrency: 'CHF',
    typicalSpreadPips: 1.3,
    correlationGroup: 'USD_LONG_FX',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'USDCHF=X',
        exchangeLabel: 'Interbank FX Indicative (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Indicative FX mid-rate.',
        delaySeconds: 60,
      },
      twelvedata: {
        providerSymbol: 'USD/CHF',
        exchangeLabel: 'Twelve Data Forex',
        isProxy: false,
        pricingNote: 'Twelve Data USD/CHF composite.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'NAS100',
    name: 'Nasdaq 100 Index',
    assetClass: 'indices',
    decimals: 2,
    pipSize: 1.0,
    tickSize: 0.25,
    contractSize: 1,
    pipValuePerLotUsd: 1,
    quoteCurrency: 'USD',
    typicalSpreadPips: 1.8,
    correlationGroup: 'US_EQUITIES',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'NQ=F',
        exchangeLabel: 'CME E-mini Nasdaq 100 Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'CME NQ=F futures proxy. Differs from cash NAS100 CFD by fair-value interest/dividend basis.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'US30',
    name: 'Dow Jones Industrial 30',
    assetClass: 'indices',
    decimals: 1,
    pipSize: 1.0,
    tickSize: 1.0,
    contractSize: 1,
    pipValuePerLotUsd: 1,
    quoteCurrency: 'USD',
    typicalSpreadPips: 2.5,
    correlationGroup: 'US_EQUITIES',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'YM=F',
        exchangeLabel: 'CBOT E-mini Dow Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'CBOT YM=F futures proxy. Differs from cash US30 CFD by futures basis.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'SPX500',
    name: 'S&P 500 Index',
    assetClass: 'indices',
    decimals: 2,
    pipSize: 0.25,
    tickSize: 0.25,
    contractSize: 1,
    pipValuePerLotUsd: 0.25,
    quoteCurrency: 'USD',
    typicalSpreadPips: 0.5,
    correlationGroup: 'US_EQUITIES',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'ES=F',
        exchangeLabel: 'CME E-mini S&P 500 Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'CME ES=F futures proxy. Differs from cash SPX500 CFD by futures basis.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'BTCUSD',
    name: 'Bitcoin / US Dollar',
    assetClass: 'crypto',
    decimals: 2,
    pipSize: 1.0,
    tickSize: 0.01,
    contractSize: 1,
    pipValuePerLotUsd: 1,
    quoteCurrency: 'USD',
    typicalSpreadPips: 15.0,
    correlationGroup: 'CRYPTO_MAJORS',
    defaultProvider: 'coinbase',
    mappings: {
      coinbase: {
        providerSymbol: 'BTC-USD',
        exchangeLabel: 'Coinbase Exchange Spot USD',
        isProxy: false,
        pricingNote: 'Direct Coinbase spot USD orderbook feed. Exchange spot price differs from broker BTCUSD CFD quotes.',
        delaySeconds: 5,
      },
      binance: {
        providerSymbol: 'BTCUSDT',
        exchangeLabel: 'Binance Spot USDT',
        isProxy: true,
        pricingNote: 'Binance BTC/USDT stablecoin pair. NOT equivalent to USD spot or broker BTCUSD CFD.',
        delaySeconds: 2,
      },
      kraken: {
        providerSymbol: 'XXBTZUSD',
        exchangeLabel: 'Kraken Spot USD',
        isProxy: false,
        pricingNote: 'Kraken spot USD feed. Differs from broker CFD pricing.',
        delaySeconds: 10,
      },
      yahoo: {
        providerSymbol: 'BTC-USD',
        exchangeLabel: 'Yahoo Finance Crypto Composite',
        isProxy: false,
        pricingNote: 'Aggregated CMC/Yahoo USD index. Differs from broker CFD quotes.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'ETHUSD',
    name: 'Ethereum / US Dollar',
    assetClass: 'crypto',
    decimals: 2,
    pipSize: 0.1,
    tickSize: 0.01,
    contractSize: 1,
    pipValuePerLotUsd: 0.1,
    quoteCurrency: 'USD',
    typicalSpreadPips: 12.0,
    correlationGroup: 'CRYPTO_MAJORS',
    defaultProvider: 'coinbase',
    mappings: {
      coinbase: {
        providerSymbol: 'ETH-USD',
        exchangeLabel: 'Coinbase Exchange Spot USD',
        isProxy: false,
        pricingNote: 'Direct Coinbase spot USD feed. Exchange price differs from broker ETHUSD CFD.',
        delaySeconds: 5,
      },
      binance: {
        providerSymbol: 'ETHUSDT',
        exchangeLabel: 'Binance Spot USDT',
        isProxy: true,
        pricingNote: 'Binance ETH/USDT stablecoin pair. NOT equivalent to broker ETHUSD CFD.',
        delaySeconds: 2,
      },
      kraken: {
        providerSymbol: 'XETHZUSD',
        exchangeLabel: 'Kraken Spot USD',
        isProxy: false,
        pricingNote: 'Kraken spot USD feed.',
        delaySeconds: 10,
      },
      yahoo: {
        providerSymbol: 'ETH-USD',
        exchangeLabel: 'Yahoo Finance Crypto Composite',
        isProxy: false,
        pricingNote: 'Aggregated USD index.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'SOLUSD',
    name: 'Solana / US Dollar',
    assetClass: 'crypto',
    decimals: 2,
    pipSize: 0.01,
    tickSize: 0.01,
    contractSize: 1,
    pipValuePerLotUsd: 0.01,
    quoteCurrency: 'USD',
    typicalSpreadPips: 10.0,
    correlationGroup: 'CRYPTO_MAJORS',
    defaultProvider: 'coinbase',
    mappings: {
      coinbase: {
        providerSymbol: 'SOL-USD',
        exchangeLabel: 'Coinbase Exchange Spot USD',
        isProxy: false,
        pricingNote: 'Coinbase spot USD feed; differs from broker CFD quotes.',
        delaySeconds: 5,
      },
      binance: {
        providerSymbol: 'SOLUSDT',
        exchangeLabel: 'Binance Spot USDT',
        isProxy: true,
        pricingNote: 'Binance SOL/USDT stablecoin pair.',
        delaySeconds: 2,
      },
      yahoo: {
        providerSymbol: 'SOL-USD',
        exchangeLabel: 'Yahoo Finance Crypto Composite',
        isProxy: false,
        pricingNote: 'Aggregated USD index.',
        delaySeconds: 60,
      },
    },
  },
  {
    symbol: 'WTI',
    name: 'WTI Crude Oil',
    assetClass: 'energy',
    decimals: 2,
    pipSize: 0.01,
    tickSize: 0.01,
    contractSize: 1000,
    pipValuePerLotUsd: 10,
    quoteCurrency: 'USD',
    typicalSpreadPips: 3.0,
    correlationGroup: 'ENERGY',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'CL=F',
        exchangeLabel: 'NYMEX WTI Crude Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'NYMEX front-month futures proxy.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'DXY',
    name: 'US Dollar Index',
    assetClass: 'macro',
    decimals: 3,
    pipSize: 0.01,
    tickSize: 0.005,
    contractSize: 1000,
    pipValuePerLotUsd: 10,
    quoteCurrency: 'USD',
    typicalSpreadPips: 2.0,
    correlationGroup: 'USD_LONG_FX',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'DX-Y.NYB',
        exchangeLabel: 'ICE US Dollar Index (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Reference macro USD basket index.',
        delaySeconds: 600,
      },
    },
  },
];

export const INSTRUMENT_MAP: Record<string, InstrumentSpec> = Object.fromEntries(
  INSTRUMENTS.map((i) => [i.symbol, i])
);

export const ALL_TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

// Runtime registry hydrated by server-side dynamic provider discovery (Coinbase, Binance, Kraken, Frankfurter ECB, Yahoo, Twelve Data)
const DYNAMIC_INSTRUMENT_MAP = new Map<string, InstrumentSpec>();

export function registerDynamicInstrument(spec: InstrumentSpec): void {
  const key = spec.symbol.toUpperCase();
  if (INSTRUMENT_MAP[key]) return;
  const existing = DYNAMIC_INSTRUMENT_MAP.get(key);
  if (existing) {
    DYNAMIC_INSTRUMENT_MAP.set(key, {
      ...existing,
      mappings: { ...existing.mappings, ...spec.mappings },
    });
  } else {
    DYNAMIC_INSTRUMENT_MAP.set(key, spec);
  }
}

export function getRegisteredDynamicCount(): number {
  return DYNAMIC_INSTRUMENT_MAP.size;
}

export const KNOWN_FIAT_CODES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD',
  'ZAR', 'TRY', 'MXN', 'SGD', 'PLN', 'SEK', 'NOK', 'DKK',
  'HKD', 'CNH', 'CNY', 'CZK', 'HUF', 'ILS', 'INR', 'KRW',
  'BRL', 'THB', 'IDR', 'MYR', 'PHP', 'RON', 'ISK', 'BGN',
]);

export const EXTRA_INDEX_METAL_ENERGY_SPECS: InstrumentSpec[] = [
  {
    symbol: 'XPTUSD',
    displayPair: 'XPT/USD',
    baseCurrency: 'XPT',
    quoteCurrency: 'USD',
    name: 'Platinum / US Dollar',
    assetClass: 'metals',
    subClass: 'metals',
    decimals: 2,
    pipSize: 0.1,
    tickSize: 0.1,
    contractSize: 50,
    pipValuePerLotUsd: 5,
    typicalSpreadPips: 5.0,
    correlationGroup: 'GOLD_USD_INVERSE',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'PL=F',
        exchangeLabel: 'NYMEX Platinum Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'NYMEX front-month Platinum futures proxy; differs from spot XPTUSD CFD by futures basis.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'XPDUSD',
    displayPair: 'XPD/USD',
    baseCurrency: 'XPD',
    quoteCurrency: 'USD',
    name: 'Palladium / US Dollar',
    assetClass: 'metals',
    subClass: 'metals',
    decimals: 2,
    pipSize: 0.1,
    tickSize: 0.1,
    contractSize: 100,
    pipValuePerLotUsd: 10,
    typicalSpreadPips: 8.0,
    correlationGroup: 'GOLD_USD_INVERSE',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'PA=F',
        exchangeLabel: 'NYMEX Palladium Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'NYMEX Palladium futures proxy.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'US2000',
    displayPair: 'US2000',
    baseCurrency: 'RTY',
    quoteCurrency: 'USD',
    name: 'Russell 2000 Index',
    assetClass: 'indices',
    subClass: 'indices',
    decimals: 2,
    pipSize: 0.1,
    tickSize: 0.1,
    contractSize: 1,
    pipValuePerLotUsd: 0.1,
    typicalSpreadPips: 4.0,
    correlationGroup: 'US_EQUITIES',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'RTY=F',
        exchangeLabel: 'CME E-mini Russell 2000 Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'CME RTY=F futures proxy.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'DE40',
    displayPair: 'DE40',
    baseCurrency: 'DAX',
    quoteCurrency: 'EUR',
    name: 'DAX 40 Index (Germany)',
    assetClass: 'indices',
    subClass: 'indices',
    decimals: 1,
    pipSize: 1.0,
    tickSize: 0.5,
    contractSize: 1,
    pipValuePerLotUsd: 1.08,
    typicalSpreadPips: 2.0,
    correlationGroup: 'EU_EQUITIES',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: '^GDAXI',
        exchangeLabel: 'XETRA DAX Cash Index (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'XETRA cash index reference; delayed session feed.',
        delaySeconds: 900,
      },
    },
  },
  {
    symbol: 'UK100',
    displayPair: 'UK100',
    baseCurrency: 'FTSE',
    quoteCurrency: 'GBP',
    name: 'FTSE 100 Index (UK)',
    assetClass: 'indices',
    subClass: 'indices',
    decimals: 1,
    pipSize: 1.0,
    tickSize: 0.5,
    contractSize: 1,
    pipValuePerLotUsd: 1.26,
    typicalSpreadPips: 1.8,
    correlationGroup: 'EU_EQUITIES',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: '^FTSE',
        exchangeLabel: 'London Stock Exchange FTSE 100 (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Cash index reference; differs from extended-hours CFD quotes.',
        delaySeconds: 900,
      },
    },
  },
  {
    symbol: 'JP225',
    displayPair: 'JP225',
    baseCurrency: 'NKY',
    quoteCurrency: 'JPY',
    name: 'Nikkei 225 Index (Japan)',
    assetClass: 'indices',
    subClass: 'indices',
    decimals: 0,
    pipSize: 1.0,
    tickSize: 1.0,
    contractSize: 1,
    pipValuePerLotUsd: 0.0067,
    typicalSpreadPips: 8.0,
    correlationGroup: 'APAC_EQUITIES',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: '^N225',
        exchangeLabel: 'Tokyo Stock Exchange Nikkei 225 (Yahoo Finance)',
        isProxy: false,
        pricingNote: 'Cash index reference; session hours only.',
        delaySeconds: 900,
      },
    },
  },
  {
    symbol: 'BRENT',
    displayPair: 'BRENT',
    baseCurrency: 'BZ',
    quoteCurrency: 'USD',
    name: 'Brent Crude Oil',
    assetClass: 'energy',
    subClass: 'energy',
    decimals: 2,
    pipSize: 0.01,
    tickSize: 0.01,
    contractSize: 1000,
    pipValuePerLotUsd: 10,
    typicalSpreadPips: 3.5,
    correlationGroup: 'ENERGY',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'BZ=F',
        exchangeLabel: 'ICE Brent Crude Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'Front-month ICE Brent futures proxy.',
        delaySeconds: 600,
      },
    },
  },
  {
    symbol: 'NATGAS',
    displayPair: 'NATGAS',
    baseCurrency: 'NG',
    quoteCurrency: 'USD',
    name: 'Henry Hub Natural Gas',
    assetClass: 'energy',
    subClass: 'energy',
    decimals: 3,
    pipSize: 0.001,
    tickSize: 0.001,
    contractSize: 10000,
    pipValuePerLotUsd: 10,
    typicalSpreadPips: 5.0,
    correlationGroup: 'ENERGY',
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: 'NG=F',
        exchangeLabel: 'NYMEX Natural Gas Futures (Yahoo Finance)',
        isProxy: true,
        pricingNote: 'Front-month NYMEX futures proxy.',
        delaySeconds: 600,
      },
    },
  },
];

for (const s of EXTRA_INDEX_METAL_ENERGY_SPECS) {
  DYNAMIC_INSTRUMENT_MAP.set(s.symbol, s);
}

const MAJOR_FX_SET = new Set(['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD']);
const G10_FIAT = new Set(['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD']);

export function buildForexSpec(base: string, quote: string): InstrumentSpec {
  const b = base.toUpperCase();
  const q = quote.toUpperCase();
  const sym = `${b}${q}`;
  const isJpy = q === 'JPY';
  const isExotic = !G10_FIAT.has(b) || !G10_FIAT.has(q);
  const subClass = MAJOR_FX_SET.has(sym) ? 'major' : isExotic ? 'exotic' : 'minor';
  const decimals = isJpy ? 3 : q === 'HUF' || q === 'KRW' || q === 'IDR' ? 2 : 5;
  const pipSize = isJpy ? 0.01 : decimals === 2 ? 0.1 : 0.0001;
  const tickSize = pipSize / 10;
  const typicalSpreadPips = subClass === 'major' ? 1.1 : subClass === 'minor' ? 2.4 : 18.0;
  const corrGroup =
    q === 'USD'
      ? 'USD_INVERSE_FX'
      : b === 'USD'
      ? 'USD_LONG_FX'
      : q === 'JPY'
      ? 'JPY_CROSS_FX'
      : 'FX_CROSS';

  return {
    symbol: sym,
    displayPair: `${b}/${q}`,
    baseCurrency: b,
    quoteCurrency: q,
    name: `${b} / ${q} (${subClass[0].toUpperCase() + subClass.slice(1)} FX)`,
    assetClass: 'forex',
    subClass,
    decimals,
    pipSize,
    tickSize,
    contractSize: 100000,
    pipValuePerLotUsd: q === 'USD' ? 10 : isJpy ? 6.5 : 8.0, // refined dynamically in risk calc
    typicalSpreadPips,
    correlationGroup: corrGroup,
    tradingStatus: 'SESSION_BASED',
    availableTimeframes: ALL_TIMEFRAMES,
    defaultProvider: 'yahoo',
    mappings: {
      yahoo: {
        providerSymbol: `${sym}=X`,
        exchangeLabel: 'Interbank FX Indicative (Yahoo Finance)',
        isProxy: false,
        pricingNote: `Indicative ${b}/${q} mid-rate; retail broker bid/ask differs by spread${isExotic ? ' (exotic pairs carry wider rollover & off-hours spreads)' : ''}.`,
        delaySeconds: 60,
      },
      twelvedata: {
        providerSymbol: `${b}/${q}`,
        exchangeLabel: 'Twelve Data Forex',
        isProxy: false,
        pricingNote: `Twelve Data ${b}/${q} composite reference feed.`,
        delaySeconds: 60,
      },
    },
  };
}

export function inferCryptoDecimals(tickSize: number): { decimals: number; pipSize: number } {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return { decimals: 4, pipSize: 0.001 };
  const dec = Math.min(8, Math.max(2, Math.ceil(-Math.log10(tickSize))));
  const pipSize = tickSize >= 1 ? 1 : tickSize * 10;
  return { decimals: dec, pipSize };
}

export function buildDynamicCryptoSpec(params: {
  base: string;
  quote: string;
  providerId: 'coinbase' | 'binance' | 'kraken';
  providerSymbol: string;
  tickSize?: number;
  name?: string;
}): InstrumentSpec {
  const b = params.base.toUpperCase();
  const q = params.quote.toUpperCase();
  const sym = `${b}${q}`;
  const isUsdt = q === 'USDT' || q === 'USDC' || q === 'FDUSD';
  const tick = params.tickSize && params.tickSize > 0 ? params.tickSize : 0.0001;
  const { decimals, pipSize } = inferCryptoDecimals(tick);
  const exchangeLabel =
    params.providerId === 'binance'
      ? `Binance Spot (${b}/${q})`
      : params.providerId === 'coinbase'
      ? `Coinbase Exchange Spot (${b}/${q})`
      : `Kraken Spot (${b}/${q})`;

  const pricingNote = isUsdt
    ? `${exchangeLabel} stablecoin pair. ${b}/${q} trades at a distinct orderbook price from ${b}/USD spot and from OTC broker CFDs.`
    : `${exchangeLabel} direct fiat spot orderbook. Differs from ${b}/USDT stablecoin pairs and broker CFD quotes.`;

  return {
    symbol: sym,
    displayPair: `${b}/${q}`,
    baseCurrency: b,
    quoteCurrency: q,
    name: params.name ?? `${b} / ${q}`,
    assetClass: 'crypto',
    subClass: q === 'USDT' ? 'spot_usdt' : q === 'USD' ? 'spot_usd' : `spot_${q.toLowerCase()}`,
    decimals,
    pipSize,
    tickSize: tick,
    contractSize: 1,
    pipValuePerLotUsd: pipSize,
    typicalSpreadPips: 5.0,
    correlationGroup: ['BTC', 'ETH', 'SOL', 'BNB'].includes(b) ? 'CRYPTO_MAJORS' : 'CRYPTO_ALTS',
    tradingStatus: 'ACTIVE',
    availableTimeframes: ALL_TIMEFRAMES,
    discoveredFrom: params.providerId,
    defaultProvider: params.providerId,
    mappings: {
      [params.providerId]: {
        providerSymbol: params.providerSymbol,
        exchangeLabel,
        isProxy: false,
        pricingNote,
        delaySeconds: params.providerId === 'binance' ? 2 : params.providerId === 'coinbase' ? 5 : 10,
      },
      ...(q === 'USD'
        ? {
            yahoo: {
              providerSymbol: `${b}-USD`,
              exchangeLabel: 'Yahoo Finance Crypto Composite',
              isProxy: false,
              pricingNote: `Aggregated ${b}-USD composite reference.`,
              delaySeconds: 60,
            },
          }
        : {}),
    },
  };
}

// Keep BTCUSDT, ETHUSDT, SOLUSDT, BNBUSDT, XRPUSDT etc. registered as DISTINCT pairs from *USD pairs!
const SEED_DISTINCT_PAIRS: InstrumentSpec[] = [
  buildDynamicCryptoSpec({ base: 'BTC', quote: 'USDT', providerId: 'binance', providerSymbol: 'BTCUSDT', tickSize: 0.01, name: 'Bitcoin / Tether (USDT)' }),
  buildDynamicCryptoSpec({ base: 'ETH', quote: 'USDT', providerId: 'binance', providerSymbol: 'ETHUSDT', tickSize: 0.01, name: 'Ethereum / Tether (USDT)' }),
  buildDynamicCryptoSpec({ base: 'SOL', quote: 'USDT', providerId: 'binance', providerSymbol: 'SOLUSDT', tickSize: 0.01, name: 'Solana / Tether (USDT)' }),
  buildDynamicCryptoSpec({ base: 'BNB', quote: 'USDT', providerId: 'binance', providerSymbol: 'BNBUSDT', tickSize: 0.01, name: 'BNB / Tether (USDT)' }),
  buildDynamicCryptoSpec({ base: 'XRP', quote: 'USD', providerId: 'coinbase', providerSymbol: 'XRP-USD', tickSize: 0.0001, name: 'XRP / US Dollar' }),
  buildDynamicCryptoSpec({ base: 'XRP', quote: 'USDT', providerId: 'binance', providerSymbol: 'XRPUSDT', tickSize: 0.0001, name: 'XRP / Tether (USDT)' }),
  buildDynamicCryptoSpec({ base: 'ADA', quote: 'USD', providerId: 'coinbase', providerSymbol: 'ADA-USD', tickSize: 0.0001, name: 'Cardano / US Dollar' }),
  buildDynamicCryptoSpec({ base: 'ADA', quote: 'USDT', providerId: 'binance', providerSymbol: 'ADAUSDT', tickSize: 0.0001, name: 'Cardano / Tether (USDT)' }),
  buildDynamicCryptoSpec({ base: 'DOGE', quote: 'USD', providerId: 'coinbase', providerSymbol: 'DOGE-USD', tickSize: 0.00001, name: 'Dogecoin / US Dollar' }),
  buildDynamicCryptoSpec({ base: 'DOGE', quote: 'USDT', providerId: 'binance', providerSymbol: 'DOGEUSDT', tickSize: 0.00001, name: 'Dogecoin / Tether (USDT)' }),
  buildDynamicCryptoSpec({ base: 'LTC', quote: 'USD', providerId: 'coinbase', providerSymbol: 'LTC-USD', tickSize: 0.01, name: 'Litecoin / US Dollar' }),
  buildDynamicCryptoSpec({ base: 'LINK', quote: 'USD', providerId: 'coinbase', providerSymbol: 'LINK-USD', tickSize: 0.001, name: 'Chainlink / US Dollar' }),
  buildDynamicCryptoSpec({ base: 'AVAX', quote: 'USD', providerId: 'coinbase', providerSymbol: 'AVAX-USD', tickSize: 0.01, name: 'Avalanche / US Dollar' }),
  buildDynamicCryptoSpec({ base: 'DOT', quote: 'USD', providerId: 'coinbase', providerSymbol: 'DOT-USD', tickSize: 0.001, name: 'Polkadot / US Dollar' }),
  buildDynamicCryptoSpec({ base: 'TRX', quote: 'USDT', providerId: 'binance', providerSymbol: 'TRXUSDT', tickSize: 0.00001, name: 'TRON / Tether (USDT)' }),
];
for (const s of SEED_DISTINCT_PAIRS) {
  DYNAMIC_INSTRUMENT_MAP.set(s.symbol, s);
}

// Strict safe symbol resolver — accepts curated, dynamically discovered, valid 6-char ISO FX pairs, or valid crypto spot pairs.
const SAFE_SYMBOL_RE = /^[A-Z0-9]{2,14}$/;

export function resolveInstrumentSpec(raw: string | null | undefined): InstrumentSpec | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[/\-_\s]/g, '');
  if (!SAFE_SYMBOL_RE.test(cleaned)) return null;

  if (INSTRUMENT_MAP[cleaned]) return INSTRUMENT_MAP[cleaned];
  if (DYNAMIC_INSTRUMENT_MAP.has(cleaned)) return DYNAMIC_INSTRUMENT_MAP.get(cleaned)!;

  // Check valid 6-letter Forex pair (e.g. NZDUSD, EURGBP, GBPJPY, USDZAR, USDTRY, USDMXN, USDSGD, USDPLN, USDSEK, USDNOK...)
  if (cleaned.length === 6) {
    const base = cleaned.slice(0, 3);
    const quote = cleaned.slice(3, 6);
    if (base !== quote && KNOWN_FIAT_CODES.has(base) && KNOWN_FIAT_CODES.has(quote)) {
      const fx = buildForexSpec(base, quote);
      DYNAMIC_INSTRUMENT_MAP.set(cleaned, fx);
      return fx;
    }
  }

  // Distinct USDT / USDC crypto pairs on Binance (NEVER aliased to *USD!)
  if (cleaned.endsWith('USDT') && cleaned.length >= 6 && cleaned.length <= 12) {
    const base = cleaned.slice(0, -4);
    if (/^[A-Z0-9]{2,8}$/.test(base) && !KNOWN_FIAT_CODES.has(base)) {
      return buildDynamicCryptoSpec({
        base,
        quote: 'USDT',
        providerId: 'binance',
        providerSymbol: cleaned,
      });
    }
  }
  if (cleaned.endsWith('USDC') && cleaned.length >= 6 && cleaned.length <= 12) {
    const base = cleaned.slice(0, -4);
    if (/^[A-Z0-9]{2,8}$/.test(base) && !KNOWN_FIAT_CODES.has(base)) {
      return buildDynamicCryptoSpec({
        base,
        quote: 'USDC',
        providerId: 'binance',
        providerSymbol: cleaned,
      });
    }
  }
  // Direct USD crypto pair (e.g. UNIUSD, AAVEUSD, SUIUSD)
  if (cleaned.endsWith('USD') && cleaned.length >= 5 && cleaned.length <= 11) {
    const base = cleaned.slice(0, -3);
    if (/^[A-Z0-9]{2,8}$/.test(base) && !KNOWN_FIAT_CODES.has(base) && !base.startsWith('XA') && !base.startsWith('XP')) {
      return buildDynamicCryptoSpec({
        base,
        quote: 'USD',
        providerId: 'coinbase',
        providerSymbol: `${base}-USD`,
      });
    }
  }

  return null;
}

export const ALLOWED_SYMBOLS = new Set(INSTRUMENTS.map((i) => i.symbol));

export function normalizeSymbolGuess(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Note: preserve BTCUSDT distinct from BTCUSD, ETHUSDT distinct from ETHUSD!
  const direct = resolveInstrumentSpec(cleaned);
  if (direct) return direct.symbol;

  // Strip trailing Yahoo '=X' suffix normalized to 'X' for 6-char FX pairs (e.g. GBPJPYX -> GBPJPY)
  if (cleaned.length === 7 && cleaned.endsWith('X')) {
    const stripped = cleaned.slice(0, 6);
    const fx = resolveInstrumentSpec(stripped);
    if (fx) return fx.symbol;
  }

  const aliases: Record<string, string> = {
    GOLD: 'XAUUSD',
    GCF: 'XAUUSD',
    XAU: 'XAUUSD',
    SILVER: 'XAGUSD',
    SIF: 'XAGUSD',
    XAG: 'XAGUSD',
    PLATINUM: 'XPTUSD',
    PLF: 'XPTUSD',
    PALLADIUM: 'XPDUSD',
    PAF: 'XPDUSD',
    NQF: 'NAS100',
    NDX: 'NAS100',
    USTEC: 'NAS100',
    US100: 'NAS100',
    NASDAQ: 'NAS100',
    YMF: 'US30',
    DJI: 'US30',
    DJ30: 'US30',
    DOW: 'US30',
    ESF: 'SPX500',
    SPX: 'SPX500',
    US500: 'SPX500',
    RTYF: 'US2000',
    RUSSELL: 'US2000',
    DAX: 'DE40',
    DAX40: 'DE40',
    GER40: 'DE40',
    GDAXI: 'DE40',
    FTSE: 'UK100',
    FTSE100: 'UK100',
    NIKKEI: 'JP225',
    N225: 'JP225',
    XBTUSD: 'BTCUSD',
    XXBTZUSD: 'BTCUSD',
    BITCOIN: 'BTCUSD',
    XETHZUSD: 'ETHUSD',
    ETHEREUM: 'ETHUSD',
    SOLANA: 'SOLUSD',
    USOIL: 'WTI',
    CLF: 'WTI',
    CRUDE: 'WTI',
    UKOIL: 'BRENT',
    BZF: 'BRENT',
    NGF: 'NATGAS',
    DXYNYB: 'DXY',
  };
  return aliases[cleaned] ?? null;
}

export function formatDisplayPair(symbol: string): string {
  const spec = resolveInstrumentSpec(symbol);
  if (spec?.displayPair) return spec.displayPair;
  if (symbol.endsWith('USDT') && symbol.length > 4) return `${symbol.slice(0, -4)}/USDT`;
  if (symbol.endsWith('USDC') && symbol.length > 4) return `${symbol.slice(0, -4)}/USDC`;
  if (symbol.length === 6 && KNOWN_FIAT_CODES.has(symbol.slice(0, 3)) && KNOWN_FIAT_CODES.has(symbol.slice(3))) {
    return `${symbol.slice(0, 3)}/${symbol.slice(3)}`;
  }
  if (symbol.endsWith('USD') && symbol.length > 3 && !symbol.startsWith('US')) {
    return `${symbol.slice(0, -3)}/USD`;
  }
  return symbol;
}

export function formatPrice(price: number | null | undefined, symbol: string): string {
  if (price === null || price === undefined || Number.isNaN(price)) return '—';
  const spec = resolveInstrumentSpec(symbol);
  let dec = spec ? spec.decimals : 2;
  // Adaptive safeguard for low-priced discovered crypto tokens
  const abs = Math.abs(price);
  if (abs > 0 && abs < 0.001) dec = Math.max(dec, 6);
  else if (abs > 0 && abs < 0.1) dec = Math.max(dec, 5);
  else if (abs > 0 && abs < 2 && spec?.assetClass === 'crypto') dec = Math.max(dec, 4);
  return price.toLocaleString('en-US', {
    minimumFractionDigits: Math.min(8, dec),
    maximumFractionDigits: Math.min(8, dec),
  });
}

export const CORRELATION_PAIRS: Array<{ a: string; b: string; rho: number; note: string }> = [
  { a: 'XAUUSD', b: 'XAGUSD', rho: 0.86, note: 'Strong positive precious-metals correlation' },
  { a: 'XAUUSD', b: 'XPTUSD', rho: 0.72, note: 'Positive precious-metals complex correlation' },
  { a: 'EURUSD', b: 'GBPUSD', rho: 0.81, note: 'Strong positive USD-inverse FX correlation' },
  { a: 'EURUSD', b: 'USDCHF', rho: -0.89, note: 'Strong inverse EUR/CHF-USD correlation' },
  { a: 'EURUSD', b: 'DXY', rho: -0.95, note: 'EUR carries 57.6% weight in DXY' },
  { a: 'XAUUSD', b: 'DXY', rho: -0.68, note: 'Inverse USD / real-yield gold relationship' },
  { a: 'EURUSD', b: 'AUDUSD', rho: 0.69, note: 'Positive USD-inverse correlation' },
  { a: 'AUDUSD', b: 'NZDUSD', rho: 0.88, note: 'Very strong Antipodean commodity-FX correlation' },
  { a: 'EURJPY', b: 'GBPJPY', rho: 0.85, note: 'High JPY-carry cross correlation' },
  { a: 'AUDJPY', b: 'NZDJPY', rho: 0.90, note: 'Very strong commodity/JPY cross correlation' },
  { a: 'USDJPY', b: 'DXY', rho: 0.64, note: 'Positive USD yield correlation' },
  { a: 'USDCAD', b: 'WTI', rho: -0.65, note: 'Inverse CAD-oil correlation' },
  { a: 'WTI', b: 'BRENT', rho: 0.96, note: 'Near-identical crude oil benchmark overlap' },
  { a: 'USDSEK', b: 'USDNOK', rho: 0.87, note: 'High Nordic USD cross correlation' },
  { a: 'NAS100', b: 'SPX500', rho: 0.94, note: 'Very high US equity index overlap' },
  { a: 'US30', b: 'SPX500', rho: 0.91, note: 'Very high US equity index overlap' },
  { a: 'NAS100', b: 'US30', rho: 0.82, note: 'High US equity beta overlap' },
  { a: 'DE40', b: 'SPX500', rho: 0.78, note: 'Global equity risk-on correlation' },
  { a: 'BTCUSD', b: 'BTCUSDT', rho: 0.99, note: 'Same underlying BTC (differs only by USDT peg & exchange spread)' },
  { a: 'ETHUSD', b: 'ETHUSDT', rho: 0.99, note: 'Same underlying ETH (differs only by USDT peg & exchange spread)' },
  { a: 'BTCUSD', b: 'ETHUSD', rho: 0.87, note: 'High major crypto beta overlap' },
  { a: 'BTCUSD', b: 'SOLUSD', rho: 0.78, note: 'High crypto market correlation' },
  { a: 'ETHUSD', b: 'SOLUSD', rho: 0.81, note: 'High L1 crypto correlation' },
];
