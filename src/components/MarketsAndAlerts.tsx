import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Bell, Globe, Loader2, Plus, RefreshCw, Search, Star, Trash2 } from 'lucide-react';
import { formatPrice, TIMEFRAMES } from '../shared/instruments.ts';
import type { DiscoveredInstrument } from '../shared/types.ts';
import { useAuth } from '../lib/authContext.tsx';
import { InstrumentPicker } from './InstrumentPicker.tsx';

export interface QuoteItem {
  symbol: string;
  name: string;
  assetClass: string;
  decimals: number;
  available: boolean;
  price: number | null;
  changeAbs: number | null;
  changePct: number | null;
  sessionHigh: number | null;
  sessionLow: number | null;
  provider: string | null;
  mappedSymbol: string | null;
  isProxy: boolean;
  dataDelaySeconds: number | null;
  lastCandleTime: string | null;
  pricingDisclaimer: string;
  sparkline: number[];
}

interface ProviderStatus {
  providerId: string;
  providerName: string;
  status: string;
  discoveredCount: number;
  latencyMs: number;
  note: string;
}

interface BasisResponse {
  base: string;
  fetchedAt: string;
  quotes: Array<{ exchange: string; pair: string; quote: string; price: number; bid: number; ask: number }>;
  usdtVsUsdAbs: number | null;
  usdtVsUsdBps: number | null;
  note: string;
}

function MiniSparkline({ data, positive }: { data: number[]; positive: boolean }) {
  if (data.length < 2) return <span className="text-[#475569]">—</span>;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const rng = max - min || 1;
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * 72;
      const y = 20 - ((v - min) / rng) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width="72" height="22" viewBox="0 0 72 22" className="inline-block">
      <polyline
        fill="none"
        stroke={positive ? '#10B981' : '#EF4444'}
        strokeWidth="1.4"
        points={pts}
      />
    </svg>
  );
}

export function MarketsWatchlistView({
  quotes,
  loading,
  onRefresh,
  onAnalyzeSymbol,
  initialOnlyWatchlist = false,
}: {
  quotes: QuoteItem[];
  loading: boolean;
  onRefresh: () => void;
  onAnalyzeSymbol: (symbol: string) => void;
  initialOnlyWatchlist?: boolean;
}) {
  const { firebaseUser, signInWithGoogle, authFetch } = useAuth();
  const [mode, setMode] = useState<'quotes' | 'catalogue'>(initialOnlyWatchlist ? 'quotes' : 'catalogue');
  const [search, setSearch] = useState('');
  const [assetClass, setAssetClass] = useState<string>('all');
  const [subClass, setSubClass] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [quoteFilter, setQuoteFilter] = useState<string>('ALL');
  const [onlyWatchlist, setOnlyWatchlist] = useState(initialOnlyWatchlist);
  const [pinned, setPinned] = useState<Set<string>>(new Set(['XAUUSD', 'EURUSD', 'NAS100', 'BTCUSD', 'BTCUSDT']));

  // Dynamic Discovery Catalogue state
  const [catLoading, setCatLoading] = useState(false);
  const [catItems, setCatItems] = useState<DiscoveredInstrument[]>([]);
  const [catTotal, setCatTotal] = useState(0);
  const [catFiltered, setCatFiltered] = useState(0);
  const [catOffset, setCatOffset] = useState(0);
  const [providerStatuses, setProviderStatuses] = useState<ProviderStatus[]>([]);
  const [countsByClass, setCountsByClass] = useState<Record<string, number>>({});

  // Cross-pair USD vs USDT live basis comparison
  const [basisBase, setBasisBase] = useState<'BTC' | 'ETH' | 'SOL' | 'XRP'>('BTC');
  const [basis, setBasis] = useState<BasisResponse | null>(null);
  const [basisLoading, setBasisLoading] = useState(false);

  useEffect(() => {
    setOnlyWatchlist(initialOnlyWatchlist);
    if (initialOnlyWatchlist) setMode('quotes');
  }, [initialOnlyWatchlist]);

  useEffect(() => {
    if (!firebaseUser) return;
    void (async () => {
      try {
        const res = await authFetch('/api/watchlist');
        if (res.ok) {
          const d = await res.json();
          const syms = (d.items ?? []).map((x: { symbol: string }) => x.symbol);
          if (syms.length) setPinned(new Set(syms));
        }
      } catch {
        // ignore
      }
    })();
  }, [firebaseUser, authFetch]);

  const loadCatalogue = useCallback(
    async (forceRefresh = false, offsetVal = 0) => {
      setCatLoading(true);
      try {
        const params = new URLSearchParams({
          limit: '60',
          offset: String(offsetVal),
          assetClass,
          subClass,
          provider: providerFilter,
          quote: quoteFilter,
        });
        if (search.trim()) params.set('search', search.trim());
        if (forceRefresh) params.set('refresh', 'true');
        const res = await fetch(`/api/market/discover?${params.toString()}`);
        if (res.ok) {
          const d = await res.json();
          setCatItems(d.instruments ?? []);
          setCatTotal(d.totalCount ?? 0);
          setCatFiltered(d.filteredCount ?? 0);
          setProviderStatuses(d.providerStatuses ?? []);
          setCountsByClass(d.countsByClass ?? {});
        }
      } finally {
        setCatLoading(false);
      }
    },
    [assetClass, subClass, providerFilter, quoteFilter, search]
  );

  useEffect(() => {
    if (mode !== 'catalogue') return;
    setCatOffset(0);
    const t = setTimeout(() => void loadCatalogue(false, 0), 150);
    return () => clearTimeout(t);
  }, [mode, loadCatalogue]);

  const loadBasis = useCallback(async (base: string) => {
    setBasisLoading(true);
    try {
      const res = await fetch(`/api/market/basis?base=${encodeURIComponent(base)}`);
      if (res.ok) setBasis(await res.json());
    } finally {
      setBasisLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBasis(basisBase);
  }, [basisBase, loadBasis]);

  const togglePin = async (sym: string) => {
    const next = new Set(pinned);
    const removing = next.has(sym);
    if (removing) next.delete(sym);
    else next.add(sym);
    setPinned(next);

    if (firebaseUser) {
      if (removing) {
        await authFetch(`/api/watchlist/${encodeURIComponent(sym)}`, { method: 'DELETE' });
      } else {
        await authFetch('/api/watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: sym, preferredTimeframe: '15m', preferredProvider: 'auto', notes: '' }),
        });
      }
    }
  };

  const filteredQuotes = quotes.filter((q) => {
    if (onlyWatchlist && !pinned.has(q.symbol)) return false;
    if (assetClass !== 'all' && q.assetClass !== assetClass) return false;
    if (search.trim()) {
      const s = search.trim().toLowerCase();
      return q.symbol.toLowerCase().includes(s) || q.name.toLowerCase().includes(s);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC] flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#D4A843]" />
            {onlyWatchlist ? 'Watchlist' : 'Universal Multi-Market Discovery & Live Quotes'}
          </h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            {catTotal > 0 ? `${catTotal.toLocaleString()} dynamically discovered instruments across live providers · ` : ''}
            Forex majors/minors/exotics · Crypto USD vs USDT strictly separated · Metals, Indices &amp; Energy
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!firebaseUser && (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-3 py-1.5 text-xs text-[#D4A843] bg-[#161C27] border border-[#2A3548] rounded cursor-pointer whitespace-nowrap"
            >
              Sign in to sync watchlist
            </button>
          )}
          <button
            type="button"
            onClick={() => (mode === 'catalogue' ? void loadCatalogue(true, 0) : onRefresh())}
            disabled={mode === 'catalogue' ? catLoading : loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#CBD5E1] bg-[#161C27] hover:bg-[#1F2937] border border-[#263143] rounded cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${(mode === 'catalogue' ? catLoading : loading) ? 'animate-spin' : ''}`}
            />
            {mode === 'catalogue' ? 'Re-Discover Providers' : 'Refresh Quotes'}
          </button>
        </div>
      </div>

      {/* Mode Switch */}
      {!initialOnlyWatchlist && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#11161F] border border-[#212A38] rounded-lg text-xs">
            <button
              type="button"
              onClick={() => {
                setOnlyWatchlist(false);
                setMode('catalogue');
              }}
              className={`px-3.5 py-1.5 rounded font-medium cursor-pointer whitespace-nowrap ${
                mode === 'catalogue' ? 'bg-[#1D2635] text-[#D4A843]' : 'text-[#8B98AB] hover:text-[#F1F5F9]'
              }`}
            >
              Universal Discovered Catalogue {catTotal > 0 ? `(${catTotal.toLocaleString()})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setMode('quotes')}
              className={`px-3.5 py-1.5 rounded font-medium cursor-pointer whitespace-nowrap ${
                mode === 'quotes' ? 'bg-[#1D2635] text-[#D4A843]' : 'text-[#8B98AB] hover:text-[#F1F5F9]'
              }`}
            >
              Core Live Quotes ({quotes.length})
            </button>
          </div>
          {providerStatuses.length > 0 && mode === 'catalogue' && (
            <div className="flex flex-wrap items-center gap-3 text-[11px] num text-[#8B98AB]">
              {providerStatuses.map((ps) => (
                <span key={ps.providerId}>
                  <span className={ps.status === 'ok' ? 'text-[#10B981]' : 'text-[#F59E0B]'}>
                    {ps.providerName}
                  </span>{' '}
                  ({ps.discoveredCount})
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Live Cross-Exchange USD vs USDT Basis Widget */}
      {!onlyWatchlist && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9]">
              <ArrowLeftRight className="w-4 h-4 text-[#D4A843]" />
              <span>Live Cross-Pair Quote Basis Check (USD ≠ USDT)</span>
            </div>
            <div className="flex items-center gap-1 text-[11px]">
              {(['BTC', 'ETH', 'SOL', 'XRP'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBasisBase(b)}
                  className={`px-2.5 py-1 rounded num cursor-pointer ${
                    basisBase === b
                      ? 'bg-[#1D2635] text-[#D4A843] font-semibold'
                      : 'text-[#7A889B] hover:text-[#CBD5E1]'
                  }`}
                >
                  {b}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void loadBasis(basisBase)}
                disabled={basisLoading}
                className="ml-2 text-[#8B98AB] hover:text-white cursor-pointer"
                aria-label="Refresh basis"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${basisLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {basis && basis.quotes.length > 0 ? (
            <div key="basis-loaded" className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs num">
                {basis.quotes.map((q) => (
                  <div
                    key={`${q.exchange}-${q.pair}`}
                    className="bg-[#0B0F15] border border-[#1E2736] rounded px-3.5 py-2.5 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-sans text-[11px] text-[#8B98AB]">{q.exchange}</div>
                      <div className="font-semibold text-[#F8FAFC]">{q.pair}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-[#F1F5F9]">
                        {q.price.toLocaleString(undefined, {
                          minimumFractionDigits: basisBase === 'BTC' || basisBase === 'ETH' ? 2 : 4,
                          maximumFractionDigits: basisBase === 'BTC' || basisBase === 'ETH' ? 2 : 4,
                        })}
                      </div>
                      <div className="text-[10px] text-[#64748B]">{q.quote}</div>
                    </div>
                  </div>
                ))}
                <div className="bg-[#0B0F15] border border-[#2C374B] rounded px-3.5 py-2.5 flex items-center justify-between">
                  <div>
                    <div className="font-sans text-[11px] text-[#8B98AB]">USDT − USD Spread</div>
                    <div className="text-[10px] text-[#64748B]">Binance vs Coinbase</div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-[#D4A843]">
                      {basis.usdtVsUsdAbs !== null
                        ? `${basis.usdtVsUsdAbs >= 0 ? '+' : ''}${basis.usdtVsUsdAbs}`
                        : 'N/A'}
                    </div>
                    <div className="text-[10px] text-[#94A3B8]">
                      {basis.usdtVsUsdBps !== null ? `${basis.usdtVsUsdBps} bps` : '—'}
                    </div>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-[#7A889B]">{basis.note}</p>
            </div>
          ) : (
            <div key="basis-empty" className="text-xs text-[#64748B]">
              <span>
                {basisLoading ? 'Fetching live exchange tickers...' : 'Basis tickers temporarily unavailable.'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 text-xs">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search symbol, pair, or name..."
            className="bg-[#11161F] border border-[#212A38] rounded pl-8 pr-3 py-1.5 text-[#E6ECF5] placeholder:text-[#556377] w-60"
          />
        </div>
        <div className="flex items-center gap-0.5 p-0.5 bg-[#11161F] border border-[#212A38] rounded overflow-x-auto">
          {['all', 'forex', 'crypto', 'metals', 'indices', 'energy', 'macro'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setAssetClass(c);
                setSubClass('all');
              }}
              className={`px-2.5 py-1 rounded capitalize cursor-pointer whitespace-nowrap ${
                assetClass === c ? 'bg-[#1D2533] text-[#F8FAFC]' : 'text-[#7A889B] hover:text-[#CBD5E1]'
              }`}
            >
              {c}
              {mode === 'catalogue' && c !== 'all' && countsByClass[c] ? (
                <span className="num text-[10px] text-[#64748B] ml-1">{countsByClass[c]}</span>
              ) : null}
            </button>
          ))}
        </div>

        {mode === 'catalogue' && (
          <div key="catalogue-filters" className="flex flex-wrap items-center gap-2.5">
            <select
              value={subClass}
              onChange={(e) => setSubClass(e.target.value)}
              className="bg-[#11161F] border border-[#212A38] rounded px-2.5 py-1.5 text-[#CBD5E1]"
            >
              <option value="all">Sub-class: All</option>
              <option value="major">FX Major</option>
              <option value="minor">FX Minor</option>
              <option value="exotic">FX Exotic</option>
              <option value="spot_usd">Crypto USD</option>
              <option value="spot_usdt">Crypto USDT</option>
              <option value="spot_eur">Crypto EUR</option>
              <option value="metals">Metals</option>
              <option value="indices">Indices</option>
              <option value="energy">Energy</option>
            </select>
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="bg-[#11161F] border border-[#212A38] rounded px-2.5 py-1.5 text-[#CBD5E1]"
            >
              <option value="all">Provider: All</option>
              <option value="yahoo">Yahoo Finance</option>
              <option value="coinbase">Coinbase Exchange</option>
              <option value="binance">Binance Spot</option>
              <option value="kraken">Kraken Spot</option>
              <option value="twelvedata">Twelve Data</option>
            </select>
            <select
              value={quoteFilter}
              onChange={(e) => setQuoteFilter(e.target.value)}
              className="bg-[#11161F] border border-[#212A38] rounded px-2.5 py-1.5 text-[#CBD5E1]"
            >
              <option value="ALL">Quote: All</option>
              <option value="USD">USD</option>
              <option value="USDT">USDT</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
              <option value="JPY">JPY</option>
              <option value="ZAR">ZAR</option>
              <option value="TRY">TRY</option>
              <option value="MXN">MXN</option>
            </select>
          </div>
        )}

        {mode === 'quotes' && (
          <button
            type="button"
            onClick={() => setOnlyWatchlist((v) => !v)}
            className={`px-3 py-1.5 rounded border cursor-pointer whitespace-nowrap ${
              onlyWatchlist
                ? 'bg-[#1D2533] border-[#D4A843]/50 text-[#D4A843]'
                : 'bg-[#11161F] border-[#212A38] text-[#8B98AB]'
            }`}
          >
            Watchlist ({pinned.size})
          </button>
        )}
      </div>

      {/* UNIVERSAL DISCOVERED CATALOGUE TABLE */}
      {mode === 'catalogue' ? (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#1E2736] flex items-center justify-between text-[11px] text-[#7A889B] num">
            <span>
              Showing {catItems.length} of {catFiltered.toLocaleString()} matching instruments (total discovered:{' '}
              {catTotal.toLocaleString()})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={catOffset === 0 || catLoading}
                onClick={() => {
                  const next = Math.max(0, catOffset - 60);
                  setCatOffset(next);
                  void loadCatalogue(false, next);
                }}
                className="px-2 py-1 bg-[#0B0F15] border border-[#242F42] rounded disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={catOffset + 60 >= catFiltered || catLoading}
                onClick={() => {
                  const next = catOffset + 60;
                  setCatOffset(next);
                  void loadCatalogue(false, next);
                }}
                className="px-2 py-1 bg-[#0B0F15] border border-[#242F42] rounded disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>

          {catLoading && catItems.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#7A889B] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#D4A843]" />
              Querying live ECB Frankfurter, Coinbase, Binance &amp; Kraken product registries...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#7A889B] border-b border-[#1E2736]">
                    <th className="w-9 px-2.5 py-2.5"></th>
                    <th className="text-left px-3 py-2.5 font-medium">Pair / Name</th>
                    <th className="text-left px-3 py-2.5 font-medium">Class</th>
                    <th className="text-left px-3 py-2.5 font-medium">Base / Quote</th>
                    <th className="text-left px-3 py-2.5 font-medium">Provider / Exchange</th>
                    <th className="text-left px-3 py-2.5 font-medium">Status / Freshness</th>
                    <th className="text-right px-3 py-2.5 font-medium">Min Tick / Lot</th>
                    <th className="text-left px-3 py-2.5 font-medium">Timeframes</th>
                    <th className="text-right px-3 py-2.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230]">
                  {catItems.map((item, idx) => {
                    const isPinned = pinned.has(item.symbol);
                    return (
                      <tr key={`${item.symbol}-${item.quoteCurrency}-${item.providerId}-${idx}`} className="hover:bg-[#151B26]">
                        <td className="px-2.5 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => void togglePin(item.symbol)}
                            className="cursor-pointer text-[#64748B] hover:text-[#D4A843]"
                            aria-label={`Pin ${item.symbol}`}
                          >
                            <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-[#D4A843] text-[#D4A843]' : ''}`} />
                          </button>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold num text-[#F8FAFC]">
                            {item.displayPair}
                            {item.quoteCurrency === 'USDT' && (
                              <span className="ml-1.5 text-[10px] text-[#D4A843]">USDT</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#7A889B] max-w-[230px] truncate">{item.name}</div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-[#94A3B8] whitespace-nowrap capitalize">
                          {item.assetClass} · {item.subClass.replace(/_/g, ' ')}
                        </td>
                        <td className="px-3 py-2.5 num text-[11px] text-[#CBD5E1] whitespace-nowrap">
                          {item.baseCurrency} / {item.quoteCurrency}
                        </td>
                        <td className="px-3 py-2.5 text-[11px] whitespace-nowrap">
                          <div className="text-[#CBD5E1]">{item.exchangeOrBroker}</div>
                          <div className="num text-[10px] text-[#64748B]">
                            {item.providerSymbol}
                            {item.isProxy ? ' · Proxy' : ''}
                            {item.alternateProviders.length > 0
                              ? ` · +${item.alternateProviders.length} venue(s)`
                              : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] whitespace-nowrap">
                          <div className="text-[#10B981] num text-[10px]">{item.tradingStatus}</div>
                          <div className="text-[#7A889B] text-[10px]">{item.dataFreshness}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right num text-[11px] text-[#94A3B8] whitespace-nowrap">
                          <div>{item.minPriceIncrement}</div>
                          <div className="text-[10px] text-[#64748B]">Lot: {item.contractSize.toLocaleString()}</div>
                        </td>
                        <td className="px-3 py-2.5 num text-[10px] text-[#7A889B] whitespace-nowrap">
                          {item.availableTimeframes.length} TFs (1m–1w)
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onAnalyzeSymbol(item.symbol)}
                            className="text-[#D4A843] hover:underline font-medium cursor-pointer"
                          >
                            Analyze
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* CORE LIVE QUOTES TABLE */
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#7A889B] border-b border-[#1E2736]">
                  <th className="w-10 px-3 py-2.5"></th>
                  <th className="text-left px-3 py-2.5 font-medium">Instrument</th>
                  <th className="text-right px-3 py-2.5 font-medium">Last Price</th>
                  <th className="text-right px-3 py-2.5 font-medium">24b Change</th>
                  <th className="text-right px-3 py-2.5 font-medium">Range (L – H)</th>
                  <th className="text-center px-3 py-2.5 font-medium">Trend</th>
                  <th className="text-left px-3 py-2.5 font-medium">Provider / Mapping</th>
                  <th className="text-right px-3 py-2.5 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2230]">
                {filteredQuotes.map((q) => {
                  const pos = (q.changePct ?? 0) >= 0;
                  const isPinned = pinned.has(q.symbol);
                  return (
                    <tr key={q.symbol} className="hover:bg-[#151B26] transition-colors">
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => void togglePin(q.symbol)}
                          aria-label={`Toggle ${q.symbol} watchlist`}
                          className="cursor-pointer text-[#64748B] hover:text-[#D4A843]"
                        >
                          <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-[#D4A843] text-[#D4A843]' : ''}`} />
                        </button>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-[#F1F5F9] num">{q.symbol}</div>
                        <div className="text-[11px] text-[#7A889B]">
                          {q.name} · {q.assetClass}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right num font-medium text-[#F1F5F9]">
                        {q.available ? formatPrice(q.price, q.symbol) : 'Unavailable'}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right num whitespace-nowrap ${
                          !q.available ? 'text-[#EF4444]' : pos ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                      >
                        {q.available && q.changePct !== null
                          ? `${pos ? '+' : ''}${q.changePct.toFixed(2)}%`
                          : 'Feed error'}
                      </td>
                      <td className="px-3 py-2.5 text-right num text-[11px] text-[#8B98AB] whitespace-nowrap">
                        {q.available
                          ? `${formatPrice(q.sessionLow, q.symbol)} – ${formatPrice(q.sessionHigh, q.symbol)}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {q.available ? <MiniSparkline data={q.sparkline} positive={pos} /> : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#8B98AB] whitespace-nowrap">
                        {q.available ? (
                          <span key="prov-avail">
                            <span className="text-[#CBD5E1]">{q.provider}</span>
                            <span>{' · '}</span>
                            <span className="num">{q.mappedSymbol}</span>
                            {q.isProxy && <span className="text-[#D97706]"> · Proxy</span>}
                            {q.dataDelaySeconds ? <span>{` · ~${Math.round(q.dataDelaySeconds / 60)}m`}</span> : null}
                          </span>
                        ) : (
                          <span key="prov-unavail" className="text-[#FCA5A5]">Data unavailable</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onAnalyzeSymbol(q.symbol)}
                          className="text-[#D4A843] hover:underline font-medium cursor-pointer"
                        >
                          Analyze
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {onlyWatchlist && Array.from(pinned).filter((s) => !quotes.some((q) => q.symbol === s)).length > 0 && (
            <div className="px-4 py-3 border-t border-[#1E2736] bg-[#0D121A] text-xs flex flex-wrap items-center gap-2">
              <span className="text-[#7A889B]">Additional pinned discovered symbols:</span>
              {Array.from(pinned)
                .filter((s) => !quotes.some((q) => q.symbol === s))
                .map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onAnalyzeSymbol(s)}
                    className="px-2.5 py-1 bg-[#161E2B] border border-[#283448] rounded num text-[#D4A843] hover:bg-[#1E293B] cursor-pointer"
                  >
                    {s} →
                  </button>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface NotifRule {
  id: number;
  symbol: string;
  timeframe: string;
  minConsensus: string;
  channelInApp: boolean;
  channelEmail: boolean;
  channelTelegram: boolean;
  enabled: boolean;
}

interface NotifLog {
  id: number;
  symbol: string;
  timeframe: string;
  channel: string;
  verdict: string;
  message: string;
  deliveryStatus: string;
  createdAt: string;
}

export function NotificationsView() {
  const { firebaseUser, signInWithGoogle, authFetch } = useAuth();
  const [rules, setRules] = useState<NotifRule[]>([]);
  const [logs, setLogs] = useState<NotifLog[]>([]);
  const [channels, setChannels] = useState({ inApp: true, telegramConfigured: false, emailConfigured: false });
  const [symbol, setSymbol] = useState('XAUUSD');
  const [timeframe, setTimeframe] = useState('15m');
  const [minConsensus, setMinConsensus] = useState('BUY_OR_SELL');
  const [chEmail, setChEmail] = useState(false);
  const [chTg, setChTg] = useState(false);

  const load = useCallback(async () => {
    if (!firebaseUser) return;
    const r = await authFetch('/api/notifications');
    if (r.ok) {
      const d = await r.json();
      setRules(d.rules ?? []);
      setLogs(d.logs ?? []);
      if (d.channels) setChannels(d.channels);
    }
  }, [firebaseUser, authFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/notifications/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol,
        timeframe,
        minConsensus,
        channelInApp: true,
        channelEmail: chEmail,
        channelTelegram: chTg,
      }),
    });
    if (res.ok) void load();
  };

  const handleDelete = async (id: number) => {
    await authFetch(`/api/notifications/rules/${id}`, { method: 'DELETE' });
    void load();
  };

  if (!firebaseUser) {
    return (
      <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-12 text-center space-y-3">
        <Bell className="w-7 h-7 text-[#7A889B] mx-auto" />
        <h2 className="text-base font-semibold text-[#F8FAFC]">Sign in to configure consensus alerts</h2>
        <p className="text-xs text-[#8B98AB] max-w-md mx-auto">
          Notification rules and delivery audit logs (in-app, Email, and Telegram) are stored per authenticated account.
        </p>
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          className="px-4 py-2 text-xs font-semibold bg-[#D4A843] text-[#0A0D12] rounded cursor-pointer"
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC]">Alerts &amp; Delivery Channels</h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            In-App: Active · Telegram: {channels.telegramConfigured ? 'Configured' : 'Not configured in Secrets'} · Email (Resend):{' '}
            {channels.emailConfigured ? 'Configured' : 'Not configured in Secrets'}
          </p>
        </div>
      </div>

      <form onSubmit={handleCreate} className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 flex flex-wrap items-end gap-3 text-xs">
        <div className="w-52">
          <label className="block text-[#8B98AB] mb-1">Instrument</label>
          <InstrumentPicker value={symbol} onChange={(s) => setSymbol(s)} allowAll compact />
        </div>
        <div>
          <label className="block text-[#8B98AB] mb-1">Timeframe</label>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 text-[#E6ECF5]"
          >
            <option value="ALL">All Timeframes</option>
            {TIMEFRAMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.short}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[#8B98AB] mb-1">Minimum Consensus</label>
          <select
            value={minConsensus}
            onChange={(e) => setMinConsensus(e.target.value)}
            className="bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 text-[#E6ECF5]"
          >
            <option value="STRONG_ONLY">Strong Buy / Sell Bias only</option>
            <option value="BUY_OR_SELL">Buy / Sell &amp; Strong Bias</option>
            <option value="RETEST_INCLUDED">Include Retest signals</option>
          </select>
        </div>
        <label className="flex items-center gap-1.5 text-[#CBD5E1] py-2 cursor-pointer">
          <input type="checkbox" checked={chEmail} onChange={(e) => setChEmail(e.target.checked)} />
          Email
        </label>
        <label className="flex items-center gap-1.5 text-[#CBD5E1] py-2 cursor-pointer">
          <input type="checkbox" checked={chTg} onChange={(e) => setChTg(e.target.checked)} />
          Telegram
        </label>
        <button
          type="submit"
          className="inline-flex items-center gap-1 px-4 py-2 bg-[#D4A843] text-[#0A0D12] font-semibold rounded cursor-pointer ml-auto"
        >
          <Plus className="w-3.5 h-3.5" /> Add Rule
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
            Active Rules ({rules.length})
          </div>
          {rules.length === 0 ? (
            <div className="p-6 text-xs text-[#7A889B]">No alert rules configured yet.</div>
          ) : (
            <div className="divide-y divide-[#1A2230] text-xs">
              {rules.map((r) => (
                <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="num text-[#E6ECF5] font-medium">
                      {r.symbol} · {r.timeframe} · {r.minConsensus.replace(/_/g, ' ')}
                    </div>
                    <div className="text-[11px] text-[#7A889B]">
                      Channels: In-App{r.channelEmail ? ' · Email' : ''}{r.channelTelegram ? ' · Telegram' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(r.id)}
                    className="text-[#7A889B] hover:text-[#EF4444] cursor-pointer"
                    aria-label="Delete rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
            Delivery Log ({logs.length})
          </div>
          {logs.length === 0 ? (
            <div className="p-6 text-xs text-[#7A889B]">
              Alerts fire automatically whenever a Consensus run matches an active rule above.
            </div>
          ) : (
            <div className="divide-y divide-[#1A2230] text-xs max-h-[340px] overflow-y-auto">
              {logs.map((l) => (
                <div key={l.id} className="px-5 py-3 space-y-1">
                  <div className="flex justify-between num text-[11px]">
                    <span className="text-[#D4A843]">
                      {l.symbol} · {l.verdict} · {l.channel}
                    </span>
                    <span className="text-[#7A889B]">{l.deliveryStatus}</span>
                  </div>
                  <p className="text-[#CBD5E1] text-[11px] leading-relaxed">{l.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
