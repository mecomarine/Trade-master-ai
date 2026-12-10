import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Database,
  FlaskConical,
  Globe,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Play,
  Settings,
  Shield,
  Star,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatDisplayPair, formatPrice, resolveInstrumentSpec, TIMEFRAMES } from './shared/instruments.ts';
import {
  engineDirectionToResearchLabel,
  type ConsensusAnalysis,
  type EngineId,
  type MarketDataResponse,
  type ProviderId,
  type QuantSnapshot,
  type StructuredSignal,
  type Timeframe,
} from './shared/types.ts';
import { useAuth } from './lib/authContext.tsx';
import { CandlestickChart } from './components/CandlestickChart.tsx';
import { directionTone, SignalCard } from './components/SignalCard.tsx';
import { EngineWorkspace, type ActiveEngineTab } from './components/EngineWorkspace.tsx';
import { ChartVisionWorkspace } from './components/ChartVisionWorkspace.tsx';
import { BacktestingWorkspace } from './components/BacktestingWorkspace.tsx';
import { RiskDeskWorkspace } from './components/RiskDeskWorkspace.tsx';
import { PerformanceAnalyticsView, SignalHistoryView } from './components/SignalHistoryAndPerf.tsx';
import { MarketsWatchlistView, NotificationsView, type QuoteItem } from './components/MarketsAndAlerts.tsx';
import { SettingsAndDocsView } from './components/SettingsAndDocs.tsx';
import { InstrumentPicker } from './components/InstrumentPicker.tsx';
import { MultiTimeframeWorkspace } from './components/MultiTimeframeWorkspace.tsx';
import { StrategyKnowledgeWorkspace } from './components/StrategyKnowledgeWorkspace.tsx';
import { PaperTradingWorkspace } from './components/PaperTradingWorkspace.tsx';

type NavView =
  | 'overview'
  | 'engines'
  | 'mtf'
  | 'vision'
  | 'knowledge'
  | 'markets'
  | 'watchlist'
  | 'signals'
  | 'paper'
  | 'performance'
  | 'backtest'
  | 'risk'
  | 'alerts'
  | 'settings';

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: NavView; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    heading: 'Intelligence',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'engines', label: 'Seven Engines', icon: Cpu },
      { id: 'mtf', label: 'Multi-Timeframe', icon: Layers },
      { id: 'vision', label: 'Chart Vision', icon: Camera },
      { id: 'knowledge', label: 'Strategy Academy', icon: BookOpen },
    ],
  },
  {
    heading: 'Markets',
    items: [
      { id: 'markets', label: 'Market Overview', icon: Globe },
      { id: 'watchlist', label: 'Watchlist', icon: Star },
    ],
  },
  {
    heading: 'Validation & Risk',
    items: [
      { id: 'paper', label: 'Paper Trading', icon: TrendingUp },
      { id: 'signals', label: 'Signal History', icon: Database },
      { id: 'performance', label: 'Performance', icon: BarChart3 },
      { id: 'backtest', label: 'Backtesting', icon: FlaskConical },
      { id: 'risk', label: 'Risk Desk', icon: Shield },
    ],
  },
  {
    heading: 'Platform',
    items: [
      { id: 'alerts', label: 'Alerts', icon: Bell },
      { id: 'settings', label: 'Settings & API', icon: Settings },
    ],
  },
];

export default function App() {
  const { firebaseUser, profile, signInWithGoogle, logout, authFetch } = useAuth();
  const [nav, setNav] = useState<NavView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [symbol, setSymbol] = useState('XAUUSD');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [provider, setProvider] = useState<ProviderId>('auto');

  const [market, setMarket] = useState<MarketDataResponse | null>(null);
  const [quant, setQuant] = useState<QuantSnapshot | null>(null);
  const [consensus, setConsensus] = useState<ConsensusAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [runNotice, setRunNotice] = useState<{
    type: 'success' | 'error';
    title: string;
    detail: string;
  } | null>(null);

  const [quotes, setQuotes] = useState<QuoteItem[]>([]);
  const [quotesLoading, setQuotesLoading] = useState(false);

  const [activeEngineTab, setActiveEngineTab] = useState<ActiveEngineTab>('consensus');
  const [visionTarget, setVisionTarget] = useState<EngineId | 'all_six'>('all_six');
  const [backtestEngine, setBacktestEngine] = useState<EngineId>('signals_trading');
  const [riskSignal, setRiskSignal] = useState<StructuredSignal | null>(null);
  const analysisSeqRef = useRef(0);

  const clearCachedSignals = useCallback(() => {
    setConsensus(null);
    setQuant(null);
    setMarket(null);
    setRiskSignal(null);
    setRunNotice(null);
    setDataError(null);
  }, []);

  const runLiveAnalysis = useCallback(
    async (
      sym: string,
      tf: Timeframe,
      prov: ProviderId,
      persist = true,
      showToast = false
    ) => {
      const reqSeq = ++analysisSeqRef.current;
      setAnalyzing(true);
      setDataError(null);
      if (showToast) setRunNotice(null);
      try {
        const res = await authFetch('/api/analysis/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: sym, timeframe: tf, provider: prov, persist }),
        });
        const rawText = await res.text();
        if (reqSeq !== analysisSeqRef.current) return;
        let data: {
          error?: string;
          market?: MarketDataResponse;
          quant?: QuantSnapshot;
          consensus?: ConsensusAnalysis;
        } | null = null;
        try {
          data = rawText ? JSON.parse(rawText) : null;
        } catch {
          data = null;
        }
        if (!res.ok || !data?.market || !data?.quant || !data?.consensus) {
          const msg =
            data?.error ||
            (res.ok
              ? 'Backend returned incomplete market or quantitative analysis data.'
              : `Request failed (HTTP ${res.status}). Market data unavailable — signal generation blocked.`);
          setDataError(msg);
          if (showToast) {
            setRunNotice({ type: 'error', title: 'Run & Record Signal Blocked', detail: msg });
          }
          setMarket(null);
          setQuant(null);
          setConsensus(null);
          return;
        }
        setMarket(data.market);
        setQuant(data.quant);
        setConsensus(data.consensus);
        if (showToast) {
          const savedCount = data.consensus.savedSignalIds?.length ?? 0;
          const decision = data.consensus.signal.tradeDecision ?? data.consensus.verdict;
          const paperMsg = data.consensus.paperExecution?.executed
            ? ` · Opened simulated paper trade #${data.consensus.paperExecution.tradeId}`
            : data.consensus.paperExecution
            ? ` · Paper: ${data.consensus.paperExecution.reason}`
            : '';
          const statusSuffix = data.consensus.riskGuardrailBlocked
            ? ` · Risk guardrail active: ${data.consensus.riskGuardrailReason ?? 'Entry limit reached'}`
            : data.consensus.duplicateSkipped
            ? ` · Duplicate bar skipped (${savedCount} existing ledger rows)${paperMsg}`
            : savedCount > 0
            ? ` · Recorded ${savedCount} signal rows to ledger${paperMsg}`
            : paperMsg;
          setRunNotice({
            type: data.consensus.riskGuardrailBlocked ? 'error' : 'success',
            title: `${formatDisplayPair(sym)} (${tf.toUpperCase()}) · ${decision}`,
            detail: `${data.market.candles.length} real OHLC bars via ${data.market.meta.provider} (${data.market.meta.mappedSymbol})${statusSuffix}`,
          });
        }
      } catch (err) {
        if (reqSeq !== analysisSeqRef.current) return;
        const msg = `Network error running live market analysis: ${(err as Error).message}`;
        setDataError(msg);
        if (showToast) {
          setRunNotice({ type: 'error', title: 'Run & Record Signal Failed', detail: msg });
        }
      } finally {
        if (reqSeq === analysisSeqRef.current) {
          setAnalyzing(false);
        }
      }
    },
    [authFetch]
  );

  const loadQuotes = useCallback(async () => {
    setQuotesLoading(true);
    try {
      const res = await fetch('/api/market/overview');
      if (res.ok) {
        const d = await res.json();
        setQuotes(d.quotes ?? []);
      }
    } finally {
      setQuotesLoading(false);
    }
  }, []);

  // Initial load of real XAUUSD 15m data + live multi-asset overview
  useEffect(() => {
    void runLiveAnalysis('XAUUSD', '15m', 'auto', true, false);
    void loadQuotes();
  }, []);

  const handleSymbolChange = (nextSym: string) => {
    clearCachedSignals();
    setSymbol(nextSym);
    setProvider('auto');
    void runLiveAnalysis(nextSym, timeframe, 'auto', true, false);
  };

  const handleTimeframeChange = (nextTf: Timeframe) => {
    clearCachedSignals();
    setTimeframe(nextTf);
    void runLiveAnalysis(symbol, nextTf, provider, true, false);
  };

  const handleProviderChange = (nextProv: ProviderId) => {
    clearCachedSignals();
    setProvider(nextProv);
    void runLiveAnalysis(symbol, timeframe, nextProv, true, false);
  };

  const handleSendToRiskDesk = (sig: StructuredSignal) => {
    setRiskSignal(sig);
    setNav('risk');
  };

  const spec = resolveInstrumentSpec(symbol);
  const availableProviders = spec
    ? (Object.keys(spec.mappings) as Array<Exclude<ProviderId, 'auto'>>)
    : [];

  const activeNavLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === nav)?.label ?? 'Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0D1118] border-r border-[#1E2736]">
      <div className="px-5 h-14 flex items-center justify-between border-b border-[#1E2736] shrink-0">
        <button
          type="button"
          onClick={() => {
            setNav('overview');
            setMobileMenuOpen(false);
          }}
          className="font-display font-bold text-sm tracking-tight text-[#F8FAFC] whitespace-nowrap cursor-pointer"
        >
          TRADEMASTER <span className="text-[#D4A843]">AI</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden text-[#8B98AB] hover:text-white cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.heading} className="space-y-0.5">
            <div className="px-3 pb-1.5 text-[11px] font-medium text-[#64748B]">
              {group.heading}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setNav(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#18202D] text-[#F8FAFC]'
                      : 'text-[#8B98AB] hover:text-[#E2E8F0] hover:bg-[#131924]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#D4A843]' : 'text-[#64748B]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-[#1E2736] text-[11px] text-[#7A889B] space-y-2 shrink-0">
        {firebaseUser ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <div className="min-w-0">
              <div className="text-[#E6ECF5] truncate font-medium">
                {profile?.displayName ?? firebaseUser.email}
              </div>
              <div className="text-[10px] text-[#7A889B] truncate">
                {profile?.role ?? 'analyst'} · {profile?.tradingMode === 'paper_trading' ? 'Paper mode' : 'Analysis only'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="text-[#7A889B] hover:text-[#EF4444] shrink-0 cursor-pointer"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full py-2 px-3 bg-[#151C28] hover:bg-[#1E2838] text-[#E6ECF5] border border-[#263143] rounded text-xs font-medium transition-colors cursor-pointer"
          >
            Sign in with Google
          </button>
        )}
        <div className="px-2 text-[10px] text-[#5C6A7E]">
          Analysis-only terminal · Not financial advice
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen flex bg-[#0A0D12] text-[#E6ECF5] overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[236px] shrink-0 h-full">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[248px] h-full">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Dismiss menu"
            className="flex-1 bg-black/60 cursor-pointer"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Clean 3-zone Top Bar (SaaS Dashboard breadcrumb contract) */}
        <header className="h-14 px-4 lg:px-6 border-b border-[#1E2736] bg-[#0D1118] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden text-[#94A3B8] hover:text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#7A889B] truncate">
              <span className="hidden sm:inline whitespace-nowrap">Terminal</span>
              <span className="hidden sm:inline">/</span>
              <span className="text-[#F1F5F9] font-medium whitespace-nowrap">{activeNavLabel}</span>
              {(nav === 'overview' || nav === 'engines') && (
                <span key="crumb-instrument" className="inline-flex items-center gap-2">
                  <span>/</span>
                  <span className="num text-[#D4A843] font-medium whitespace-nowrap">
                    {formatDisplayPair(symbol)} · {timeframe.toUpperCase()}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void runLiveAnalysis(symbol, timeframe, provider, true, true)}
              disabled={analyzing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#D4A843] hover:bg-[#E1B95A] disabled:opacity-50 text-[#0A0D12] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {analyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{analyzing ? 'Analyzing...' : 'Run & Record Signal'}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 overflow-y-auto px-4 lg:px-6 py-5">
          <div className="max-w-[1440px] mx-auto space-y-6">
            {/* Shared Instrument/Timeframe Toolbar on Overview & Engines */}
            {(nav === 'overview' || nav === 'engines') && (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#11161F] border border-[#212A38] rounded-lg px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <InstrumentPicker value={symbol} onChange={handleSymbolChange} />

                  <div className="flex items-center gap-0.5 p-0.5 bg-[#0B0F15] border border-[#1E2736] rounded overflow-x-auto">
                    {TIMEFRAMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleTimeframeChange(t.id)}
                        className={`px-2 py-1 text-[11px] num font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          timeframe === t.id
                            ? 'bg-[#1D2533] text-[#D4A843]'
                            : 'text-[#7A889B] hover:text-[#CBD5E1]'
                        }`}
                      >
                        {t.short}
                      </button>
                    ))}
                  </div>

                  <select
                    value={provider}
                    onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
                    aria-label="Select data provider"
                    className="bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 text-xs text-[#CBD5E1]"
                  >
                    <option value="auto">Provider: Auto (Verified)</option>
                    {availableProviders.map((p) => (
                      <option key={p} value={p}>
                        {p === 'yahoo'
                          ? 'Yahoo Finance'
                          : p === 'coinbase'
                          ? 'Coinbase Spot USD'
                          : p === 'binance'
                          ? 'Binance Spot USDT'
                          : p === 'kraken'
                          ? 'Kraken Spot USD'
                          : 'Twelve Data'}
                      </option>
                    ))}
                  </select>
                </div>

                {market && (
                  <div key="toolbar-market-quote" className="flex flex-wrap items-center gap-3 text-xs num">
                    <span className="text-base font-semibold text-[#F8FAFC]">
                      {formatPrice(market.currentPrice, symbol)}
                    </span>
                    <span className={market.changePct >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                      {`${market.changePct >= 0 ? '+' : ''}${market.changePct.toFixed(2)}%`}
                    </span>
                    {market.meta.bid !== null && market.meta.ask !== null && (
                      <span className="text-[11px] text-[#94A3B8]">
                        {`Bid ${formatPrice(market.meta.bid, symbol)} / Ask ${formatPrice(market.meta.ask, symbol)}${
                          market.meta.spread !== null ? ` · Spr ${market.meta.spread}` : ''
                        }`}
                      </span>
                    )}
                    <span className="text-[11px] font-sans text-[#7A889B]">
                      {`${market.meta.provider} · ${market.meta.mappedSymbol}${
                        market.meta.isProxy ? ' (Futures Proxy — not Spot)' : ' · Spot/Direct'
                      } · ${market.meta.freshnessStatus} (${market.meta.dataAgeSeconds}s)`}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Run & Record Signal Feedback Banner */}
            {runNotice && (
              <div
                key="run-notice-banner"
                className={`px-4 py-3 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                  runNotice.type === 'success'
                    ? 'bg-[#0F1C18] border-[#10B981]/40 text-[#A7F3D0]'
                    : 'bg-[#1C1215] border-[#EF4444]/40 text-[#FCA5A5]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {runNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#10B981]" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                  )}
                  <div>
                    <div className="font-semibold text-[#F8FAFC]">{runNotice.title}</div>
                    <div className="mt-0.5 opacity-90">{runNotice.detail}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRunNotice(null)}
                  className="text-[#94A3B8] hover:text-white cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Explicit Data Unavailable Warning (blocks signal generation) */}
            {dataError && (nav === 'overview' || nav === 'engines') && (
              <div
                key="data-error-banner"
                className="p-4 bg-[#1C1215] border border-[#EF4444]/40 rounded-lg text-xs text-[#FCA5A5] flex flex-wrap items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                  <div className="space-y-1">
                    <div className="font-semibold text-[#FECACA]">
                      Data Unavailable — Live Signal Generation Blocked
                    </div>
                    <p>{dataError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void runLiveAnalysis(symbol, timeframe, provider, false)}
                  disabled={analyzing}
                  className="px-3 py-1.5 rounded bg-[#27161A] hover:bg-[#3A1E24] border border-[#EF4444]/40 text-[#FECACA] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{analyzing ? 'Retrying...' : 'Retry Feed'}</span>
                </button>
              </div>
            )}

            {/* VIEW: OVERVIEW (MAIN DASHBOARD) */}
            {nav === 'overview' && (
              <div key="view-overview" className="space-y-6">
                {/* Primary Split: Interactive Chart + TradeMaster Consensus Panel */}
                <div key="overview-split" className="grid grid-cols-1 xl:grid-cols-[1.75fr_1fr] gap-6 items-stretch">
                  <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden flex flex-col">
                    {market ? (
                      <div key="chart-loaded" className="flex flex-col flex-1">
                        <CandlestickChart
                          symbol={symbol}
                          candles={market.candles}
                          quant={quant}
                          activeSignal={consensus?.signal ?? null}
                          height={430}
                        />
                        <div className="px-4 py-2.5 border-t border-[#1E2736] text-[11px] text-[#7A889B] flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {`${market.meta.exchangeName} · TZ: ${market.meta.timezone} · Delay ~${Math.round(
                              market.meta.dataDelaySeconds / 60
                            )} min · ${market.meta.candleCount} OHLC bars`}
                          </span>
                          <span className="num text-[#94A3B8]">
                            {`Quant: ${quant?.engineRuntime ?? 'typescript-native'}`}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div key="chart-empty" className="h-[470px] flex items-center justify-center text-xs text-[#7A889B]">
                        <span>
                          {analyzing
                            ? 'Loading verified live OHLC candles & running TypeScript quantitative math...'
                            : 'Select an instrument or provider to load live candles.'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* TradeMaster Consensus (Engine 7) Focal Summary */}
                  <div className="bg-[#11161F] border border-[#212A38] rounded-lg flex flex-col justify-between overflow-hidden">
                    {consensus ? (
                      <div key="consensus-loaded" className="flex flex-col justify-between flex-1">
                        <div className="p-5 space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-[11px] text-[#7A889B]">
                                Engine 07 · TradeMaster Consensus
                              </div>
                              <div
                                className={`text-xl font-display font-bold tracking-tight mt-1 ${directionTone(
                                  consensus.signal.tradeDecision ?? consensus.verdict
                                )}`}
                              >
                                {consensus.signal.tradeDecision ?? consensus.verdict}
                              </div>
                              {consensus.signal.tradeDecision && (
                                <div className="text-[11px] num text-[#8B98AB] mt-0.5">
                                  {`Verdict: ${consensus.verdict} · State: ${
                                    consensus.signal.signalState ?? 'WAITING FOR CONFIRMATION'
                                  }`}
                                </div>
                              )}
                            </div>
                            <div className="text-right num">
                              <div className="text-[11px] text-[#7A889B] font-sans">Net Score</div>
                              <div className="text-base font-semibold text-[#F1F5F9]">
                                {`${
                                  consensus.signal.signalStrengthScore > 0
                                    ? `+${consensus.signal.signalStrengthScore}`
                                    : consensus.signal.signalStrengthScore
                                }/100`}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-4 border-y border-[#1E2736] py-3 text-center num">
                            <div>
                              <div className="text-[10px] text-[#7A889B] font-sans">BUY</div>
                              <div className="text-sm font-semibold text-[#10B981]">
                                {consensus.agreement.buyCount}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-[#7A889B] font-sans">SELL</div>
                              <div className="text-sm font-semibold text-[#EF4444]">
                                {consensus.agreement.sellCount}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-[#7A889B] font-sans">WAIT</div>
                              <div className="text-sm font-semibold text-[#D97706]">
                                {consensus.agreement.waitCount}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-[#7A889B] font-sans">Eff. N</div>
                              <div className="text-sm font-semibold text-[#D4A843]">
                                {consensus.agreement.effectiveIndependentEngines.toFixed(2)}
                              </div>
                            </div>
                          </div>

                          <div className="divide-y divide-[#1A2230] text-xs num">
                            <div className="py-2 flex justify-between">
                              <span className="text-[#7A889B] font-sans">Signal Type</span>
                              <span className="text-[#E6ECF5]">{consensus.signal.signalType}</span>
                            </div>
                            <div className="py-2 flex justify-between">
                              <span className="text-[#7A889B] font-sans">Entry Price</span>
                              <span className="text-[#D4A843]">
                                {formatPrice(consensus.signal.entryPrice, symbol)}
                              </span>
                            </div>
                            <div className="py-2 flex justify-between">
                              <span className="text-[#7A889B] font-sans">Stop Loss</span>
                              <span className="text-[#EF4444]">
                                {formatPrice(consensus.signal.stopLoss, symbol)}
                              </span>
                            </div>
                            <div className="py-2 flex justify-between">
                              <span className="text-[#7A889B] font-sans">TP1 / TP2 / TP3</span>
                              <span className="text-[#10B981] text-[11px]">
                                {consensus.signal.direction === 'WAIT'
                                  ? '—'
                                  : `${formatPrice(consensus.signal.takeProfit1, symbol)} · ${formatPrice(
                                      consensus.signal.takeProfit2,
                                      symbol
                                    )} · ${formatPrice(consensus.signal.takeProfit3, symbol)}`}
                              </span>
                            </div>
                            <div className="py-2 flex justify-between">
                              <span className="text-[#7A889B] font-sans">Calibrated Prob.</span>
                              <span className="text-[#94A3B8]">
                                {consensus.signal.directionalProbability !== null
                                  ? `${consensus.signal.directionalProbability}% (n=${consensus.signal.probabilityCalibration.sampleSize})`
                                  : 'Uncalibrated'}
                              </span>
                            </div>
                            <div className="py-2 flex justify-between gap-2">
                              <span className="text-[#7A889B] font-sans shrink-0">Market Regime</span>
                              <span className="text-[#CBD5E1] text-[11px] text-right">
                                {(quant?.detailedRegime ?? consensus.signal.marketRegime).replace(/_/g, ' ')}
                              </span>
                            </div>
                          </div>

                          {consensus.dataFreshness.warning && (
                            <p className="text-[11px] text-[#FCD34D] leading-relaxed">
                              {consensus.dataFreshness.warning}
                            </p>
                          )}

                          {consensus.savedSignalIds && consensus.savedSignalIds.length > 0 && (
                            <p className="text-[11px] text-[#10B981]">
                              {`Recorded ${consensus.savedSignalIds.length} immutable signal rows to PostgreSQL audit ledger.`}
                            </p>
                          )}

                          {consensus.paperExecution && (
                            <p
                              className={`text-[11px] ${
                                consensus.paperExecution.executed ? 'text-[#D4A843]' : 'text-[#8B98AB]'
                              }`}
                            >
                              {`Paper Engine: ${consensus.paperExecution.reason}`}
                            </p>
                          )}
                        </div>

                        <div className="px-5 py-3.5 border-t border-[#1E2736] bg-[#0F141C] flex items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveEngineTab('consensus');
                              setNav('engines');
                            }}
                            className="text-[#D4A843] hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Correlation Matrix &amp; Audit</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                          {consensus.signal.direction !== 'WAIT' && (
                            <button
                              type="button"
                              onClick={() => handleSendToRiskDesk(consensus.signal)}
                              className="text-[#CBD5E1] hover:text-white cursor-pointer"
                            >
                              Size Position
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div key="consensus-empty" className="p-8 text-xs text-[#7A889B] flex items-center justify-center h-full">
                        <span>
                          {analyzing
                            ? 'Evaluating 6 independent engines...'
                            : 'Consensus withheld until live market data is available.'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Full-width Quantitative Snapshot Strip (in-process TypeScript indicators) */}
                {quant && (
                  <div key="overview-quant" className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden text-xs">
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-x divide-y lg:divide-y-0 divide-[#1C2432]">
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">RSI (14)</div>
                        <div className="num font-semibold text-[#F1F5F9] mt-0.5">{quant.rsi14 ?? '—'}</div>
                      </div>
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">ADX (14)</div>
                        <div className="num font-semibold text-[#F1F5F9] mt-0.5">{quant.adx14.adx ?? '—'}</div>
                      </div>
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">ATR (14)</div>
                        <div className="num font-semibold text-[#F1F5F9] mt-0.5">
                          {quant.atr14 ? formatPrice(quant.atr14, symbol) : '—'}
                        </div>
                      </div>
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">ATR Rank</div>
                        <div className="num font-semibold text-[#F1F5F9] mt-0.5">
                          P{quant.atrPercentile ?? '—'} · {quant.volatility.state}
                        </div>
                      </div>
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">Stoch %K/%D</div>
                        <div className="num font-semibold text-[#F1F5F9] mt-0.5">
                          {quant.stochastic.k ?? '—'}/{quant.stochastic.d ?? '—'}
                        </div>
                      </div>
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">BB %B</div>
                        <div className="num font-semibold text-[#F1F5F9] mt-0.5">
                          {quant.bollinger.percentB !== null ? `${(quant.bollinger.percentB * 100).toFixed(0)}%` : '—'}
                          {quant.bollinger.squeeze ? ' SQZ' : ''}
                        </div>
                      </div>
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">VWAP</div>
                        <div className="num font-semibold text-[#F1F5F9] mt-0.5">
                          {quant.vwap.valid && quant.vwap.value ? formatPrice(quant.vwap.value, symbol) : 'No vol'}
                        </div>
                      </div>
                      <div className="px-3.5 py-3">
                        <div className="text-[11px] text-[#7A889B]">SMC Event</div>
                        <div className="num font-semibold text-[#D4A843] mt-0.5 truncate">
                          {quant.smc.lastEvent.replace(/_/g, ' ')}
                        </div>
                      </div>
                    </div>
                    {(quant.detailedRegime || quant.keyLevels) && (
                      <div className="px-3.5 py-2 border-t border-[#1C2432] bg-[#0E131B] flex flex-wrap items-center justify-between gap-3 text-[11px] num text-[#94A3B8]">
                        <span>
                          <span className="font-sans text-[#64748B]">Regime:</span>{' '}
                          <span className="text-[#CBD5E1]">
                            {(quant.detailedRegime ?? quant.regime).replace(/_/g, ' ')}
                          </span>
                        </span>
                        {quant.keyLevels && (
                          <div className="flex flex-wrap items-center gap-3">
                            {quant.keyLevels.pdh !== null && (
                              <span>PDH {formatPrice(quant.keyLevels.pdh, symbol)}</span>
                            )}
                            {quant.keyLevels.pdl !== null && (
                              <span>PDL {formatPrice(quant.keyLevels.pdl, symbol)}</span>
                            )}
                            {quant.keyLevels.pwh !== null && (
                              <span>PWH {formatPrice(quant.keyLevels.pwh, symbol)}</span>
                            )}
                            {quant.keyLevels.pwl !== null && (
                              <span>PWL {formatPrice(quant.keyLevels.pwl, symbol)}</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Six Independent Engine Cards */}
                {consensus && (
                  <section key="overview-engines" className="space-y-3">
                    <div className="px-4 py-3 rounded-lg border border-[#D4A843]/40 bg-[#17140E] text-xs text-[#FDE68A]">
                      Individual engine opinions are research only. Follow only the central TradeMaster Consensus verdict.
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold text-[#F8FAFC]">
                          Six Independent Analytical Engines (Research Only)
                        </h2>
                        <p className="text-xs text-[#7A889B]">
                          Click any engine to inspect its full quantitative breakdown, factor scores, and dedicated workspace
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setVisionTarget('all_six');
                          setNav('vision');
                        }}
                        className="text-xs text-[#D4A843] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Upload chart to all 6 →
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {consensus.engines.map((eng, idx) => {
                        const researchLabel = engineDirectionToResearchLabel(eng.direction);
                        return (
                          <button
                            key={eng.engineId}
                            type="button"
                            onClick={() => {
                              setActiveEngineTab(eng.engineId as EngineId);
                              setNav('engines');
                            }}
                            className="text-left bg-[#11161F] hover:bg-[#151C28] border border-[#212A38] hover:border-[#324056] rounded-lg p-4 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11px] text-[#7A889B]">
                                <span>0{idx + 1}. Engine</span>
                                <span className="num">
                                  {`Score ${eng.signalStrengthScore > 0 ? `+${eng.signalStrengthScore}` : eng.signalStrengthScore}`}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="text-sm font-semibold text-[#F1F5F9] truncate">
                                  {eng.engineName.replace(' Engine', '')}
                                </h3>
                                <span className={`text-[10px] font-bold num shrink-0 ${directionTone(researchLabel)}`}>
                                  {researchLabel}
                                </span>
                              </div>
                              <p className="text-xs text-[#8B98AB] line-clamp-2 leading-relaxed">
                                {eng.reasonForSignal}
                              </p>
                            </div>

                            <div className="pt-3 border-t border-[#1A2230] flex items-center justify-between text-[11px] num text-[#94A3B8]">
                              <span>
                                {eng.direction === 'WAIT'
                                  ? 'No active entry'
                                  : `E ${formatPrice(eng.entryPrice, symbol)} · SL ${formatPrice(eng.stopLoss, symbol)} (hypothetical)`}
                              </span>
                              <span className="text-[#CBD5E1]">
                                {eng.directionalProbability !== null
                                  ? `${eng.directionalProbability}% OOS`
                                  : 'Uncal.'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Quick Multi-Asset Live Strip */}
                {quotes.length > 0 && (
                  <section key="overview-quotes" className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                        <Activity className="w-4 h-4 text-[#D4A843]" />
                        <span>Key Instruments Snapshot</span>
                      </h2>
                      <button
                        type="button"
                        onClick={() => setNav('markets')}
                        className="text-xs text-[#D4A843] hover:underline cursor-pointer"
                      >
                        {`View all ${quotes.length} instruments →`}
                      </button>
                    </div>
                    <div className="bg-[#11161F] border border-[#212A38] rounded-lg grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-[#1C2432]">
                      {quotes
                        .filter((q) => ['XAUUSD', 'XAGUSD', 'EURUSD', 'GBPUSD', 'NAS100', 'BTCUSD'].includes(q.symbol))
                        .map((q) => (
                          <button
                            key={q.symbol}
                            type="button"
                            onClick={() => handleSymbolChange(q.symbol)}
                            className={`text-left px-4 py-3 hover:bg-[#161D2A] transition-colors cursor-pointer ${
                              symbol === q.symbol ? 'bg-[#161D2A]' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold num text-[#F1F5F9]">{q.symbol}</span>
                              <span
                                className={`num text-[11px] ${
                                  !q.available
                                    ? 'text-[#EF4444]'
                                    : (q.changePct ?? 0) >= 0
                                    ? 'text-[#10B981]'
                                    : 'text-[#EF4444]'
                                }`}
                              >
                                {q.available && q.changePct !== null
                                  ? `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%`
                                  : 'N/A'}
                              </span>
                            </div>
                            <div className="num text-sm font-medium text-[#E2E8F0] mt-1">
                              {q.available ? formatPrice(q.price, q.symbol) : 'Unavailable'}
                            </div>
                            <div className="text-[10px] text-[#64748B] truncate mt-0.5">
                              {`${q.provider ?? 'Offline'}${q.isProxy ? ' · Proxy' : ''}`}
                            </div>
                          </button>
                        ))}
                    </div>
                  </section>
                )}

                {/* Full Structured Signal Output */}
                {consensus && (
                  <SignalCard
                    key="overview-signal-card"
                    signal={consensus.signal}
                    verdictLabel={consensus.verdict}
                    onSendToRiskDesk={handleSendToRiskDesk}
                  />
                )}
              </div>
            )}

            {/* VIEW: SEVEN ENGINE WORKSPACES */}
            {nav === 'engines' && (
              <EngineWorkspace
                key="view-engines"
                activeTab={activeEngineTab}
                onSelectTab={setActiveEngineTab}
                market={market}
                quant={quant}
                consensus={consensus}
                onSendToRiskDesk={handleSendToRiskDesk}
                onOpenVision={(target) => {
                  setVisionTarget(target);
                  setNav('vision');
                }}
                onOpenBacktest={(eid) => {
                  setBacktestEngine(eid);
                  setNav('backtest');
                }}
              />
            )}

            {/* VIEW: MULTI-TIMEFRAME HIERARCHY */}
            {nav === 'mtf' && (
              <MultiTimeframeWorkspace
                key="view-mtf"
                initialSymbol={symbol}
                onOpenOnChart={(sym, tf) => {
                  clearCachedSignals();
                  setSymbol(sym);
                  setTimeframe(tf);
                  setProvider('auto');
                  setNav('overview');
                  void runLiveAnalysis(sym, tf, 'auto', false);
                }}
              />
            )}

            {/* VIEW: CHART SCREENSHOT VISION */}
            {nav === 'vision' && (
              <ChartVisionWorkspace
                key="view-vision"
                initialTarget={visionTarget}
                onSendToRiskDesk={handleSendToRiskDesk}
              />
            )}

            {/* VIEW: STRATEGY KNOWLEDGE & ACADEMY */}
            {nav === 'knowledge' && (
              <StrategyKnowledgeWorkspace key="view-knowledge" activeSymbol={symbol} quant={quant} />
            )}

            {/* VIEW: MARKETS / WATCHLIST */}
            {(nav === 'markets' || nav === 'watchlist') && (
              <MarketsWatchlistView
                key={`view-${nav}`}
                quotes={quotes}
                loading={quotesLoading}
                onRefresh={() => void loadQuotes()}
                initialOnlyWatchlist={nav === 'watchlist'}
                onAnalyzeSymbol={(sym) => {
                  clearCachedSignals();
                  setSymbol(sym);
                  setProvider('auto');
                  setNav('overview');
                  void runLiveAnalysis(sym, timeframe, 'auto', false);
                }}
              />
            )}

            {/* VIEW: PAPER TRADING & ACCURACY ENGINE */}
            {nav === 'paper' && <PaperTradingWorkspace key="view-paper" />}

            {/* VIEW: IMMUTABLE SIGNAL HISTORY */}
            {nav === 'signals' && (
              <SignalHistoryView key="view-signals" onSendToRiskDesk={handleSendToRiskDesk} />
            )}

            {/* VIEW: PERFORMANCE ANALYTICS */}
            {nav === 'performance' && <PerformanceAnalyticsView key="view-performance" />}

            {/* VIEW: WALK-FORWARD BACKTESTING */}
            {nav === 'backtest' && (
              <BacktestingWorkspace key="view-backtest" initialSymbol={symbol} initialEngine={backtestEngine} />
            )}

            {/* VIEW: RISK MANAGEMENT DESK */}
            {nav === 'risk' && (
              <RiskDeskWorkspace
                key="view-risk"
                prefillSignal={riskSignal}
                currentSymbol={symbol}
                currentPrice={market?.currentPrice ?? null}
              />
            )}

            {/* VIEW: NOTIFICATIONS */}
            {nav === 'alerts' && <NotificationsView key="view-alerts" />}

            {/* VIEW: SETTINGS, API HEALTH, SUBSCRIPTIONS, TESTS & DOCS */}
            {nav === 'settings' && <SettingsAndDocsView key="view-settings" />}
          </div>
        </main>
      </div>
    </div>
  );
}
