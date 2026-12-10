import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Globe, Loader2, Search, X } from 'lucide-react';
import { formatDisplayPair, INSTRUMENTS, resolveInstrumentSpec } from '../shared/instruments.ts';
import type { DiscoveredInstrument } from '../shared/types.ts';

interface Props {
  value: string;
  onChange: (symbol: string, picked?: DiscoveredInstrument) => void;
  allowAll?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  compact?: boolean;
  ariaLabel?: string;
}

const ASSET_TABS = [
  { id: 'all', label: 'All' },
  { id: 'forex', label: 'Forex' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'metals', label: 'Metals' },
  { id: 'indices', label: 'Indices' },
  { id: 'energy', label: 'Energy' },
  { id: 'macro', label: 'Macro' },
];

export function InstrumentPicker({
  value,
  onChange,
  allowAll = false,
  allowEmpty = false,
  emptyLabel = 'Auto-detect from screenshot',
  compact = false,
  ariaLabel = 'Select instrument',
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [assetClass, setAssetClass] = useState('all');
  const [quote, setQuote] = useState('ALL');
  const [items, setItems] = useState<DiscoveredInstrument[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [filteredCount, setFilteredCount] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          limit: '80',
          assetClass,
          quote,
        });
        if (search.trim()) params.set('search', search.trim());
        const res = await fetch(`/api/market/discover?${params.toString()}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          setItems(data.instruments ?? []);
          setTotalCount(typeof data.totalCount === 'number' ? data.totalCount : null);
          setFilteredCount(typeof data.filteredCount === 'number' ? data.filteredCount : 0);
        }
      } catch {
        // Fallback to local curated list if aborted/network glitch
      } finally {
        setLoading(false);
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, search, assetClass, quote]);

  const currentSpec = value && value !== 'ALL' ? resolveInstrumentSpec(value) : null;
  const buttonLabel =
    !value && allowEmpty
      ? emptyLabel
      : value === 'ALL' && allowAll
      ? 'All Instruments'
      : `${formatDisplayPair(value)}${!compact && currentSpec ? ` — ${currentSpec.name}` : ''}`;

  const cleanTyped = search.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const canUseDirect = cleanTyped.length >= 4 && cleanTyped.length <= 14 && resolveInstrumentSpec(cleanTyped) !== null;

  return (
    <span className="inline-block">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={ariaLabel}
        className={`inline-flex items-center justify-between gap-2 bg-[#0B0F15] hover:bg-[#131A24] border border-[#263143] rounded px-3 ${
          compact ? 'py-2 text-xs w-full' : 'py-1.5 text-xs max-w-[280px]'
        } text-[#F8FAFC] transition-colors cursor-pointer`}
      >
        <span className="truncate num font-semibold">{buttonLabel}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[#7A889B] shrink-0" />
      </button>

      {open && (
        <div
          key="instrument-picker-modal"
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-12 sm:pt-20 px-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-[#0E131B] border border-[#273346] rounded-lg overflow-hidden shadow-2xl flex flex-col max-h-[78vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#1E2736] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                <Globe className="w-4 h-4 text-[#D4A843]" />
                <span>Universal Instrument Selector</span>
                {totalCount !== null && (
                  <span className="num text-[11px] font-normal text-[#7A889B]">
                    · {totalCount.toLocaleString()} discovered live
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-[#7A889B] hover:text-white cursor-pointer"
                aria-label="Close selector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#1E2736] space-y-2.5 bg-[#0B0F15]">
              <div className="relative">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={inputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search EUR/USD, GBP/JPY, USD/ZAR, BTC/USD, BTC/USDT, XAUUSD, NAS100..."
                  className="w-full bg-[#11161F] border border-[#263143] rounded pl-9 pr-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#5B687C] focus:outline-none focus:border-[#D4A843]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-0.5 overflow-x-auto bg-[#11161F] border border-[#1E2736] rounded p-0.5">
                  {ASSET_TABS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAssetClass(t.id)}
                      className={`px-2 py-1 rounded whitespace-nowrap cursor-pointer ${
                        assetClass === t.id
                          ? 'bg-[#1D2635] text-[#D4A843] font-medium'
                          : 'text-[#8B98AB] hover:text-[#E2E8F0]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <select
                  value={quote}
                  onChange={(e) => setQuote(e.target.value)}
                  aria-label="Filter quote currency"
                  className="bg-[#11161F] border border-[#263143] rounded px-2 py-1 text-[11px] text-[#CBD5E1]"
                >
                  <option value="ALL">Quote: All</option>
                  <option value="USD">USD</option>
                  <option value="USDT">USDT (distinct)</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="JPY">JPY</option>
                  <option value="CHF">CHF</option>
                  <option value="ZAR">ZAR</option>
                  <option value="TRY">TRY</option>
                  <option value="MXN">MXN</option>
                </select>
              </div>
              <p className="text-[10px] text-[#7A889B]">
                Note: Exchange trading pairs are strictly separated by quote currency (e.g. BTC/USD ≠ BTC/USDT).
              </p>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#18202D] text-xs">
              {allowEmpty && (
                <button
                  key="allow-empty-option"
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-[#151C28] text-[#D4A843] cursor-pointer"
                >
                  {emptyLabel}
                </button>
              )}
              {allowAll && (
                <button
                  key="allow-all-option"
                  type="button"
                  onClick={() => {
                    onChange('ALL');
                    setOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-[#151C28] text-[#D4A843] cursor-pointer"
                >
                  ALL — All Instruments
                </button>
              )}

              {loading && items.length === 0 ? (
                <div key="picker-loading" className="p-8 flex items-center justify-center gap-2 text-[#7A889B]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Discovering live exchange &amp; FX pairs...</span>
                </div>
              ) : items.length === 0 ? (
                <div key="picker-empty" className="p-6 text-center space-y-2 text-[#8B98AB]">
                  <p>No cached catalogue match for &ldquo;{search}&rdquo;.</p>
                  {canUseDirect && (
                    <button
                      type="button"
                      onClick={() => {
                        onChange(cleanTyped);
                        setOpen(false);
                      }}
                      className="px-3 py-1.5 bg-[#1B2433] border border-[#D4A843]/50 text-[#D4A843] rounded text-xs num cursor-pointer"
                    >
                      Resolve &amp; load {formatDisplayPair(cleanTyped)} directly
                    </button>
                  )}
                </div>
              ) : (
                <div key="picker-items-list" className="divide-y divide-[#18202D]">
                  {items.map((item, idx) => {
                    const isSelected = item.symbol === value;
                    return (
                      <button
                        key={`${item.symbol}-${item.quoteCurrency}-${item.providerId}-${idx}`}
                        type="button"
                        onClick={() => {
                          onChange(item.symbol, item);
                          setOpen(false);
                        }}
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#192231]' : 'hover:bg-[#141B27]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="num font-semibold text-[#F8FAFC]">{item.displayPair}</span>
                            <span className="text-[10px] num text-[#94A3B8] uppercase">
                              {item.assetClass} · {item.subClass.replace(/_/g, ' ')}
                            </span>
                            {item.quoteCurrency === 'USDT' && (
                              <span className="text-[10px] num text-[#D4A843]">USDT</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#7A889B] truncate">{item.name}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] text-[#CBD5E1]">{item.exchangeOrBroker}</div>
                          <div className="text-[10px] num text-[#64748B]">
                            <span>{item.providerSymbol}</span>
                            {item.alternateProviders.length > 0 && (
                              <span>{` (+${item.alternateProviders.length} alt)`}</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                  {filteredCount > items.length && (
                    <div className="px-4 py-2 text-[11px] text-[#64748B] text-center bg-[#0B0F15]">
                      Showing {items.length} of {filteredCount.toLocaleString()} matching instruments — refine search to narrow further.
                    </div>
                  )}
                </div>
              )}

              {/* Quick core fallback if catalogue empty on cold start */}
              {!loading && items.length === 0 && !search && (
                <div key="picker-fallback-list" className="divide-y divide-[#18202D]">
                  {INSTRUMENTS.map((i) => (
                    <button
                      key={`fallback-${i.symbol}`}
                      type="button"
                      onClick={() => {
                        onChange(i.symbol);
                        setOpen(false);
                      }}
                      className="w-full text-left px-4 py-2.5 hover:bg-[#141B27] flex justify-between cursor-pointer"
                    >
                      <span className="num font-semibold text-[#F1F5F9]">{i.symbol}</span>
                      <span className="text-[#8B98AB]">{i.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </span>
  );
}
