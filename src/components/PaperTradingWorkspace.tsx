import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import { formatDisplayPair, formatPrice, resolveInstrumentSpec } from '../shared/instruments.ts';
import type {
  PaperAccuracyAnalyticsDTO,
  PaperAccuracyBreakdownRow,
  PaperEngineConfigDTO,
  PaperEngineLogDTO,
  PaperPositionSizingMode,
  PaperTradeDTO,
  Timeframe,
} from '../shared/types.ts';
import { useAuth } from '../lib/authContext.tsx';
import { InstrumentPicker } from './InstrumentPicker.tsx';

type PaperTab = 'monitor' | 'journal' | 'analytics' | 'admin';
type BreakdownDim = 'strategy' | 'instrument' | 'timeframe' | 'engine';

interface NoTradeSignalRow {
  id: number;
  symbol: string;
  timeframe: string;
  engineId: string;
  strategyId: string;
  direction: string;
  tradeDecision: string;
  signalStatus: string;
  outcome: string;
  rejectionReason: string | null;
  signalTimestamp: string;
}

function formatDuration(seconds: number | null, openedAtIso?: string): string {
  let sec = seconds;
  if (sec === null && openedAtIso) {
    sec = Math.max(0, Math.round((Date.now() - new Date(openedAtIso).getTime()) / 1000));
  }
  if (sec === null) return '—';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

function statusBadgeTone(status: string): string {
  if (status === 'CLOSED_WIN') return 'text-[#10B981] bg-[#0F241D] border-[#10B981]/30';
  if (status === 'CLOSED_LOSS') return 'text-[#EF4444] bg-[#261418] border-[#EF4444]/30';
  if (status === 'CLOSED_AMBIGUOUS') return 'text-[#F59E0B] bg-[#241B0F] border-[#F59E0B]/40';
  if (status === 'OPEN') return 'text-[#D4A843] bg-[#211B10] border-[#D4A843]/40';
  if (status === 'REJECTED' || status === 'EXPIRED') return 'text-[#94A3B8] bg-[#161E2B] border-[#334155]';
  return 'text-[#CBD5E1] bg-[#161E2B] border-[#334155]';
}

function pnlTone(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'text-[#94A3B8]';
  if (val > 0) return 'text-[#10B981]';
  if (val < 0) return 'text-[#EF4444]';
  return 'text-[#94A3B8]';
}

function formatDistanceToLevel(
  currentPrice: number,
  targetPrice: number,
  symbol: string
): string {
  const spec = resolveInstrumentSpec(symbol);
  const diff = Math.abs(targetPrice - currentPrice);
  const pct = currentPrice > 0 ? (diff / currentPrice) * 100 : 0;
  if (spec && spec.pipSize > 0) {
    const pips = diff / spec.pipSize;
    return `${pips.toFixed(1)}p (${pct.toFixed(2)}%)`;
  }
  return `${diff.toFixed(4)} (${pct.toFixed(2)}%)`;
}

export function PaperTradingWorkspace() {
  const { profile, authFetch } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [tab, setTab] = useState<PaperTab>('monitor');
  const [config, setConfig] = useState<PaperEngineConfigDTO | null>(null);
  const [analytics, setAnalytics] = useState<PaperAccuracyAnalyticsDTO | null>(null);
  const [catalogSymbols, setCatalogSymbols] = useState<string[]>([]);
  const [trades, setTrades] = useState<PaperTradeDTO[]>([]);
  const [noTradeSignals, setNoTradeSignals] = useState<NoTradeSignalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Journal filters
  const [symbolFilter, setSymbolFilter] = useState('ALL');
  const [tfFilter, setTfFilter] = useState('ALL');
  const [strategyFilter, setStrategyFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Analytics dimension tab
  const [dimTab, setDimTab] = useState<BreakdownDim>('strategy');

  // Admin state (only populated when isAdmin === true)
  const [adminLogs, setAdminLogs] = useState<PaperEngineLogDTO[]>([]);
  const [adminDraft, setAdminDraft] = useState<{
    enabled: boolean;
    virtualStartingCapital: number;
    positionSizingMode: PaperPositionSizingMode;
    riskPerTradePct: number;
    fixedLotSize: number;
    fixedUsdRisk: number;
    maxSimultaneousTrades: number;
    supportedInstruments: string[];
    monitoredTimeframes: Timeframe[];
  } | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '250' });
      if (symbolFilter !== 'ALL') qs.set('symbol', symbolFilter);
      if (tfFilter !== 'ALL') qs.set('timeframe', tfFilter);
      if (strategyFilter !== 'ALL') qs.set('strategyId', strategyFilter);
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const [statusRes, tradesRes, noTradeRes] = await Promise.all([
        fetch('/api/paper/status'),
        fetch(`/api/paper/trades?${qs.toString()}`),
        fetch('/api/signals?onlyNoTrade=true&engineId=consensus&limit=60'),
      ]);

      if (statusRes.ok) {
        const sData = await statusRes.json();
        setConfig(sData.config ?? null);
        setAnalytics(sData.analytics ?? null);
        setCatalogSymbols(sData.supportedCatalogSymbols ?? []);
        if (sData.config) {
          setAdminDraft((prev) =>
            prev ?? {
              enabled: sData.config.enabled,
              virtualStartingCapital: sData.config.virtualStartingCapital,
              positionSizingMode: sData.config.positionSizingMode,
              riskPerTradePct: sData.config.riskPerTradePct,
              fixedLotSize: sData.config.fixedLotSize,
              fixedUsdRisk: sData.config.fixedUsdRisk,
              maxSimultaneousTrades: sData.config.maxSimultaneousTrades,
              supportedInstruments: sData.config.supportedInstruments,
              monitoredTimeframes: sData.config.monitoredTimeframes,
            }
          );
        }
      }
      if (tradesRes.ok) {
        const tData = await tradesRes.json();
        setTrades(tData.trades ?? []);
      }
      if (noTradeRes.ok) {
        const nData = await noTradeRes.json();
        setNoTradeSignals(nData.signals ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [symbolFilter, tfFilter, strategyFilter, statusFilter, dateFrom, dateTo]);

  const loadAdminOverview = useCallback(async () => {
    if (!isAdmin) return;
    const res = await authFetch('/api/admin/paper/overview');
    if (res.ok) {
      const d = await res.json();
      setAdminLogs(d.logs ?? []);
      if (d.config) {
        setConfig(d.config);
        setAdminDraft({
          enabled: d.config.enabled,
          virtualStartingCapital: d.config.virtualStartingCapital,
          positionSizingMode: d.config.positionSizingMode,
          riskPerTradePct: d.config.riskPerTradePct,
          fixedLotSize: d.config.fixedLotSize,
          fixedUsdRisk: d.config.fixedUsdRisk,
          maxSimultaneousTrades: d.config.maxSimultaneousTrades,
          supportedInstruments: d.config.supportedInstruments,
          monitoredTimeframes: d.config.monitoredTimeframes,
        });
      }
    }
  }, [isAdmin, authFetch]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (tab === 'admin' && isAdmin) {
      void loadAdminOverview();
    }
  }, [tab, isAdmin, loadAdminOverview]);

  // Automatic 25s live monitor refresh while monitor tab is active and not paused
  useEffect(() => {
    if (tab !== 'monitor' || !config?.enabled || config?.pausedByUser) return;
    const timer = setInterval(() => {
      void fetch('/api/paper/refresh', { method: 'POST' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.config) setConfig(d.config);
          if (d?.analytics) setAnalytics(d.analytics);
          void loadWorkspace();
        })
        .catch(() => undefined);
    }, 25_000);
    return () => clearInterval(timer);
  }, [tab, config?.enabled, config?.pausedByUser, loadWorkspace]);

  const handleTogglePause = async () => {
    if (!config) return;
    setBusyAction('toggle');
    setNotice(null);
    try {
      const res = await authFetch('/api/paper/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pausedByUser: !config.pausedByUser }),
      });
      const d = await res.json();
      if (res.ok && d.config) {
        setConfig(d.config);
        setNotice({
          type: 'success',
          text: d.config.pausedByUser
            ? 'Automated paper trading monitor paused.'
            : 'Automated paper trading monitor started.',
        });
      } else {
        setNotice({ type: 'error', text: d.error || 'Could not update monitor state.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleTestInstrument = async (sym: string) => {
    if (!config) return;
    const exists = config.supportedInstruments.includes(sym);
    const next = exists
      ? config.supportedInstruments.filter((s) => s !== sym)
      : [...config.supportedInstruments, sym];
    if (next.length === 0) return;
    setBusyAction('controls');
    try {
      const res = await authFetch('/api/paper/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supportedInstruments: next }),
      });
      const d = await res.json();
      if (res.ok && d.config) setConfig(d.config);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleTestTimeframe = async (tf: Timeframe) => {
    if (!config) return;
    const exists = config.monitoredTimeframes.includes(tf);
    const next = exists
      ? config.monitoredTimeframes.filter((t) => t !== tf)
      : [...config.monitoredTimeframes, tf];
    if (next.length === 0) return;
    setBusyAction('controls');
    try {
      const res = await authFetch('/api/paper/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monitoredTimeframes: next }),
      });
      const d = await res.json();
      if (res.ok && d.config) setConfig(d.config);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshPrices = async () => {
    setBusyAction('refresh');
    setNotice(null);
    try {
      const res = await authFetch('/api/paper/refresh', { method: 'POST' });
      const d = await res.json();
      if (res.ok) {
        if (d.config) setConfig(d.config);
        if (d.analytics) setAnalytics(d.analytics);
        await loadWorkspace();
        setNotice({
          type: d.feedErrors?.length ? 'error' : 'success',
          text: d.feedErrors?.length
            ? `Refreshed ${d.openChecked} open trade(s) with feed warnings: ${d.feedErrors[0].error}`
            : `Checked ${d.openChecked} open trade(s): ${d.updatedCount} updated, ${d.closedCount} closed at TP/SL.`,
        });
      } else {
        setNotice({ type: 'error', text: d.error || 'Price refresh failed.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanNow = async () => {
    setBusyAction('scan');
    setNotice(null);
    try {
      const res = await authFetch('/api/paper/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const d = await res.json();
      if (res.ok) {
        if (d.config) setConfig(d.config);
        if (d.analytics) setAnalytics(d.analytics);
        await loadWorkspace();
        setNotice({
          type: 'success',
          text: `Scanned ${d.scannedPairs} pair/TF feeds: ${d.signalsRecorded} signal rows saved, ${d.tradesOpened} simulated paper trades opened, ${d.tradesClosed} closed.`,
        });
      } else {
        setNotice({ type: 'error', text: d.error || 'Market scan failed.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualClose = async (tradeId: number) => {
    setBusyAction(`close-${tradeId}`);
    setNotice(null);
    try {
      const res = await authFetch(`/api/paper/trades/${tradeId}/close`, { method: 'POST' });
      const d = await res.json();
      if (res.ok) {
        if (d.analytics) setAnalytics(d.analytics);
        await loadWorkspace();
        setNotice({
          type: 'success',
          text: `Paper trade #${tradeId} manually closed at ${d.trade?.exitPrice} (P&L $${d.trade?.realizedPnlUsd ?? 0}).`,
        });
      } else {
        setNotice({ type: 'error', text: d.error || 'Manual close failed.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveAdminConfig = async () => {
    if (!isAdmin || !adminDraft) return;
    setBusyAction('admin-save');
    setNotice(null);
    try {
      const res = await authFetch('/api/admin/paper/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(adminDraft),
      });
      const d = await res.json();
      if (res.ok && d.config) {
        setConfig(d.config);
        await loadAdminOverview();
        setNotice({ type: 'success', text: 'Admin paper engine configuration saved and audited.' });
      } else {
        setNotice({ type: 'error', text: d.error || 'Failed to save admin config.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleAdminExportCsv = async () => {
    if (!isAdmin) return;
    setBusyAction('admin-csv');
    try {
      const res = await authFetch('/api/admin/paper/export.csv');
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setNotice({ type: 'error', text: d.error || 'Admin CSV export failed.' });
        return;
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'trademaster-admin-paper-report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setBusyAction(null);
    }
  };

  const openTrades = trades.filter((t) => t.status === 'OPEN');

  const exportCsvUrl = (() => {
    const qs = new URLSearchParams();
    if (symbolFilter !== 'ALL') qs.set('symbol', symbolFilter);
    if (tfFilter !== 'ALL') qs.set('timeframe', tfFilter);
    if (strategyFilter !== 'ALL') qs.set('strategyId', strategyFilter);
    if (statusFilter !== 'ALL') qs.set('status', statusFilter);
    if (dateFrom) qs.set('dateFrom', dateFrom);
    if (dateTo) qs.set('dateTo', dateTo);
    const q = qs.toString();
    return q ? `/api/paper/export.csv?${q}` : '/api/paper/export.csv';
  })();

  const availableStrategies = Array.from(
    new Map(trades.map((t) => [t.strategyId, t.strategyName || t.strategyId])).entries()
  );

  const activeBreakdownRows: PaperAccuracyBreakdownRow[] = !analytics
    ? []
    : dimTab === 'strategy'
    ? analytics.byStrategy
    : dimTab === 'instrument'
    ? analytics.byInstrument
    : dimTab === 'timeframe'
    ? analytics.byTimeframe
    : analytics.byEngine;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold text-[#F8FAFC]">
              Automated Paper Trading &amp; Accuracy Engine
            </h2>
            <span className="px-2 py-0.5 text-[10px] font-semibold num rounded border border-[#10B981]/30 bg-[#0F241D] text-[#10B981]">
              PAPER SIMULATION ONLY · NO REAL ORDERS
            </span>
          </div>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            Automatic virtual execution from verified consensus signals · Live TP/SL &amp; ambiguous-candle tracking · Persistent PostgreSQL accuracy ledger
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleTogglePause()}
            disabled={!config || busyAction !== null}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border cursor-pointer ${
              config && !config.pausedByUser && config.enabled
                ? 'bg-[#1D2533] border-[#D4A843]/40 text-[#D4A843]'
                : 'bg-[#18202D] border-[#2C384D] text-[#10B981]'
            }`}
          >
            {config?.pausedByUser ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{config?.pausedByUser ? 'Start Monitor' : 'Pause Monitor'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRefreshPrices()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#18202D] hover:bg-[#232F42] text-[#E6ECF5] border border-[#2C384D] rounded cursor-pointer"
          >
            {busyAction === 'refresh' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Refresh Live Prices</span>
          </button>
          <button
            type="button"
            onClick={() => void handleScanNow()}
            disabled={busyAction !== null || !config?.enabled}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#D4A843] hover:bg-[#E1B95A] disabled:opacity-50 text-[#0A0D12] rounded cursor-pointer"
          >
            {busyAction === 'scan' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Activity className="w-3.5 h-3.5" />
            )}
            <span>Scan Markets Now</span>
          </button>
        </div>
      </div>

      {/* Explicit Feed Disconnection / Engine Status Warning */}
      {config && (config.lastFeedStatus === 'DISCONNECTED' || config.lastFeedStatus === 'DEGRADED' || !config.enabled) && (
        <div className="p-3.5 bg-[#1C1215] border border-[#EF4444]/40 rounded-lg text-xs text-[#FCA5A5] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
          <div>
            <div className="font-semibold text-[#FECACA]">
              {!config.enabled
                ? 'Paper Trading Engine Disabled by Administrator'
                : `Live Price Feed ${config.lastFeedStatus} — Prices Never Fabricated`}
            </div>
            <div className="mt-0.5">
              {!config.enabled
                ? 'Automated simulated position opening is disabled globally until re-enabled in the Admin Control Centre.'
                : config.lastFeedError ?? 'Live provider could not be reached. Open simulated positions retain last verified prices until reconnection.'}
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-[#0F1C18] border-[#10B981]/40 text-[#A7F3D0]'
              : 'bg-[#1C1215] border-[#EF4444]/40 text-[#FCA5A5]'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Top KPI Strip */}
      {analytics && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-x divide-y lg:divide-y-0 divide-[#1C2432]">
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Virtual Equity</div>
            <div className="text-sm font-semibold num text-[#F8FAFC] mt-0.5">
              {`$${analytics.virtualEquityUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Net Simulated P&amp;L</div>
            <div className={`text-sm font-semibold num mt-0.5 ${pnlTone(analytics.netSimulatedPnlUsd)}`}>
              {`${analytics.netSimulatedPnlUsd >= 0 ? '+' : ''}$${analytics.netSimulatedPnlUsd.toFixed(2)}`}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Unrealized P&amp;L</div>
            <div className={`text-sm font-semibold num mt-0.5 ${pnlTone(analytics.unrealizedPnlUsd)}`}>
              {`${analytics.unrealizedPnlUsd >= 0 ? '+' : ''}$${analytics.unrealizedPnlUsd.toFixed(2)}`}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Completed (W / L / Amb)</div>
            <div className="text-sm font-semibold num text-[#E6ECF5] mt-0.5">
              {`${analytics.completedTrades} (${analytics.wins}/${analytics.losses}/${analytics.ambiguousCount})`}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Win Rate (Closed)</div>
            <div className="text-sm font-semibold num text-[#D4A843] mt-0.5">
              {analytics.winRate !== null ? `${analytics.winRate}%` : 'Pending'}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Profit Factor</div>
            <div className="text-sm font-semibold num text-[#F8FAFC] mt-0.5">
              {analytics.profitFactor !== null
                ? analytics.profitFactor.toFixed(2)
                : analytics.grossProfitUsd > 0 && analytics.grossLossUsd === 0
                ? '∞ (0 losses)'
                : '—'}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Open Paper Trades</div>
            <div className="text-sm font-semibold num text-[#E6ECF5] mt-0.5">
              {`${analytics.openTrades} / ${config?.maxSimultaneousTrades ?? 5}`}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="text-[11px] text-[#7A889B]">Live Feed Status</div>
            <div
              className={`text-sm font-semibold num mt-0.5 ${
                config?.lastFeedStatus === 'CONNECTED'
                  ? 'text-[#10B981]'
                  : config?.lastFeedStatus === 'DISCONNECTED'
                  ? 'text-[#EF4444]'
                  : 'text-[#D4A843]'
              }`}
            >
              {config?.lastFeedStatus ?? 'IDLE'}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#11161F] border border-[#212A38] rounded-lg overflow-x-auto text-xs">
        <button
          type="button"
          onClick={() => setTab('monitor')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'monitor' ? 'bg-[#1D2533] text-[#F8FAFC]' : 'text-[#8B98AB] hover:text-[#CBD5E1]'
          }`}
        >
          <Activity className="w-3.5 h-3.5 text-[#D4A843]" />
          <span>{`Live Monitor & Controls (${openTrades.length})`}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('journal')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'journal' ? 'bg-[#1D2533] text-[#F8FAFC]' : 'text-[#8B98AB] hover:text-[#CBD5E1]'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#D4A843]" />
          <span>{`Performance Journal (${trades.length})`}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('analytics')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'analytics' ? 'bg-[#1D2533] text-[#F8FAFC]' : 'text-[#8B98AB] hover:text-[#CBD5E1]'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5 text-[#D4A843]" />
          <span>Accuracy &amp; Strategy Comparison</span>
        </button>
        {isAdmin && (
          <button
            key="tab-admin-paper"
            type="button"
            onClick={() => setTab('admin')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'admin' ? 'bg-[#1D2533] text-[#D4A843]' : 'text-[#8B98AB] hover:text-[#CBD5E1]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-[#D4A843]" />
            <span>Admin Control Centre</span>
          </button>
        )}
      </div>

      {/* TAB 1: LIVE PAPER MONITOR & TEST CONTROLS */}
      {tab === 'monitor' && (
        <div key="paper-tab-monitor" className="space-y-6">
          {/* Test Controls Card */}
          {config && (
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">Test &amp; Monitor Scope Controls</h3>
                  <p className="text-[11px] text-[#7A889B]">
                    Select supported instruments and timeframes for automated market scans and live price tracking · Last tick:{' '}
                    {config.lastTickAt ? config.lastTickAt.replace('T', ' ').slice(0, 19) + ' UTC' : 'Not yet run'}
                  </p>
                </div>
                <a
                  href={exportCsvUrl}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#18202D] hover:bg-[#232F42] text-[#CBD5E1] border border-[#2C384D] rounded"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </a>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] text-[#8B98AB] font-medium">Monitored Instruments (click to include/exclude):</div>
                <div className="flex flex-wrap gap-1.5">
                  {(catalogSymbols.length ? catalogSymbols.slice(0, 16) : config.supportedInstruments).map((sym) => {
                    const active = config.supportedInstruments.includes(sym);
                    return (
                      <button
                        key={sym}
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleToggleTestInstrument(sym)}
                        className={`px-2.5 py-1 rounded border num text-[11px] cursor-pointer ${
                          active
                            ? 'bg-[#1D2533] border-[#D4A843]/60 text-[#D4A843] font-semibold'
                            : 'bg-[#0B0F15] border-[#1E2736] text-[#7A889B] hover:text-[#CBD5E1]'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] text-[#8B98AB] font-medium">Monitored Timeframes:</div>
                <div className="flex flex-wrap gap-1.5">
                  {(['5m', '15m', '30m', '1h', '4h', '1d'] as Timeframe[]).map((tf) => {
                    const active = config.monitoredTimeframes.includes(tf);
                    return (
                      <button
                        key={tf}
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleToggleTestTimeframe(tf)}
                        className={`px-2.5 py-1 rounded border num text-[11px] cursor-pointer ${
                          active
                            ? 'bg-[#1D2533] border-[#10B981]/50 text-[#10B981] font-semibold'
                            : 'bg-[#0B0F15] border-[#1E2736] text-[#7A889B] hover:text-[#CBD5E1]'
                        }`}
                      >
                        {tf.toUpperCase()}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Open Positions Table */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2736] flex items-center justify-between">
              <div className="text-xs font-semibold text-[#F8FAFC]">
                {`Live Open Simulated Positions (${openTrades.length})`}
              </div>
              <span className="text-[11px] text-[#7A889B]">
                Tracks real OHLC + live prices · Ambiguous bars never counted as wins
              </span>
            </div>

            {loading ? (
              <div className="p-10 text-center text-xs text-[#7A889B]">Loading live paper positions...</div>
            ) : openTrades.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm text-[#E6ECF5]">No open simulated paper trades</p>
                <p className="text-xs text-[#7A889B] max-w-lg mx-auto">
                  Valid actionable consensus BUY or SELL signals automatically open simulated trades when generated via Overview or Scan Markets Now. WAIT / NO TRADE signals never open positions.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-3 py-2.5 font-medium">ID</th>
                      <th className="text-left px-3 py-2.5 font-medium">Instrument / TF</th>
                      <th className="text-left px-3 py-2.5 font-medium">Direction</th>
                      <th className="text-right px-3 py-2.5 font-medium">Entry (Sim)</th>
                      <th className="text-right px-3 py-2.5 font-medium">Live Price</th>
                      <th className="text-right px-3 py-2.5 font-medium">SL / TP1</th>
                      <th className="text-right px-3 py-2.5 font-medium">Dist. to SL / TP</th>
                      <th className="text-right px-3 py-2.5 font-medium">Unrealized P&amp;L</th>
                      <th className="text-right px-3 py-2.5 font-medium">Duration</th>
                      <th className="text-right px-3 py-2.5 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230] num">
                    {openTrades.map((t) => (
                      <tr key={t.id} className="hover:bg-[#151B26]">
                        <td className="px-3 py-2.5 text-[#64748B]">#{t.id}</td>
                        <td className="px-3 py-2.5 font-sans">
                          <div className="text-[#F1F5F9] font-medium">
                            {`${formatDisplayPair(t.symbol)} · ${t.timeframe.toUpperCase()}`}
                          </div>
                          <div className="text-[10px] text-[#7A889B]">{t.strategyName}</div>
                        </td>
                        <td
                          className={`px-3 py-2.5 font-semibold ${
                            t.direction === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'
                          }`}
                        >
                          {`${t.direction} (${t.lotSize} lot)`}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#E2E8F0]">
                          {formatPrice(t.entryPrice, t.symbol)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#F8FAFC] font-medium">
                          {formatPrice(t.currentPrice, t.symbol)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[11px] whitespace-nowrap">
                          <span className="text-[#EF4444]">{formatPrice(t.stopLoss, t.symbol)}</span>
                          <span className="text-[#475569]"> / </span>
                          <span className="text-[#10B981]">{formatPrice(t.takeProfit, t.symbol)}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right text-[11px] whitespace-nowrap text-[#94A3B8]">
                          <span>{`SL ${formatDistanceToLevel(t.currentPrice, t.stopLoss, t.symbol)}`}</span>
                          <br />
                          <span>{`TP ${formatDistanceToLevel(t.currentPrice, t.takeProfit, t.symbol)}`}</span>
                        </td>
                        <td className={`px-3 py-2.5 text-right font-semibold ${pnlTone(t.unrealizedPnlUsd)}`}>
                          {`${t.unrealizedPnlUsd >= 0 ? '+' : ''}$${t.unrealizedPnlUsd.toFixed(2)}`}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#94A3B8]">
                          {formatDuration(null, t.openedAt)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleManualClose(t.id)}
                            className="px-2.5 py-1 text-[11px] font-sans bg-[#1D2533] hover:bg-[#2A3548] text-[#CBD5E1] rounded cursor-pointer"
                          >
                            Close Sim
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PERMANENT SIGNAL & PAPER TRADE JOURNAL */}
      {tab === 'journal' && (
        <div key="paper-tab-journal" className="space-y-6">
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-4 flex flex-wrap items-center gap-3 text-xs">
            <div className="w-44">
              <InstrumentPicker value={symbolFilter} onChange={setSymbolFilter} allowAll compact />
            </div>
            <select
              value={tfFilter}
              onChange={(e) => setTfFilter(e.target.value)}
              className="bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 text-[#E6ECF5]"
            >
              <option value="ALL">All Timeframes</option>
              {['1m', '5m', '15m', '30m', '1h', '4h', '1d'].map((tf) => (
                <option key={tf} value={tf}>
                  {tf.toUpperCase()}
                </option>
              ))}
            </select>
            <select
              value={strategyFilter}
              onChange={(e) => setStrategyFilter(e.target.value)}
              className="bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 text-[#E6ECF5]"
            >
              <option value="ALL">All Strategies</option>
              {availableStrategies.map(([sid, sname]) => (
                <option key={sid} value={sid}>
                  {sname}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 text-[#E6ECF5]"
            >
              <option value="ALL">All Statuses</option>
              <option value="OPEN">OPEN</option>
              <option value="CLOSED_WIN">WIN (TP Hit)</option>
              <option value="CLOSED_LOSS">LOSS (SL Hit)</option>
              <option value="CLOSED_AMBIGUOUS">AMBIGUOUS (Both Touched)</option>
              <option value="CLOSED_MANUAL">MANUAL CLOSE</option>
              <option value="REJECTED">REJECTED</option>
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Date from"
              className="bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 text-[#CBD5E1] num"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Date to"
              className="bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 text-[#CBD5E1] num"
            />
            <a
              href={exportCsvUrl}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#18202D] hover:bg-[#232F42] text-[#D4A843] border border-[#2C384D] rounded"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </a>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F8FAFC]">
              {`Simulated Paper Trade Ledger (${trades.length} records)`}
            </div>
            {trades.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#7A889B]">
                No simulated paper trades match the selected filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-3 py-2.5 font-medium">ID</th>
                      <th className="text-left px-3 py-2.5 font-medium">Opened (UTC)</th>
                      <th className="text-left px-3 py-2.5 font-medium">Asset / TF</th>
                      <th className="text-left px-3 py-2.5 font-medium">Strategy</th>
                      <th className="text-left px-3 py-2.5 font-medium">Dir</th>
                      <th className="text-right px-3 py-2.5 font-medium">Entry / Exit</th>
                      <th className="text-right px-3 py-2.5 font-medium">SL / TP</th>
                      <th className="text-left px-3 py-2.5 font-medium">Status</th>
                      <th className="text-right px-3 py-2.5 font-medium">Sim P&amp;L ($)</th>
                      <th className="text-right px-3 py-2.5 font-medium">R</th>
                      <th className="text-right px-3 py-2.5 font-medium">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230] num">
                    {trades.map((t) => {
                      const pnl = t.status === 'OPEN' ? t.unrealizedPnlUsd : t.realizedPnlUsd;
                      return (
                        <tr key={t.id} className="hover:bg-[#151B26]">
                          <td className="px-3 py-2.5 text-[#64748B]">#{t.id}</td>
                          <td className="px-3 py-2.5 text-[11px] text-[#94A3B8] whitespace-nowrap">
                            {t.openedAt.replace('T', ' ').slice(0, 16)}
                          </td>
                          <td className="px-3 py-2.5 font-sans text-[#F1F5F9] whitespace-nowrap">
                            {`${formatDisplayPair(t.symbol)} · ${t.timeframe.toUpperCase()}`}
                          </td>
                          <td className="px-3 py-2.5 font-sans text-[#CBD5E1]">
                            <div>{t.strategyName}</div>
                            {(t.ambiguousReason || t.gapOrSlippageNote) && (
                              <div className="text-[10px] text-[#F59E0B] max-w-[260px] truncate">
                                {t.ambiguousReason ?? t.gapOrSlippageNote}
                              </div>
                            )}
                          </td>
                          <td
                            className={`px-3 py-2.5 font-semibold ${
                              t.direction === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'
                            }`}
                          >
                            {t.direction}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap text-[#E2E8F0]">
                            <span>{formatPrice(t.entryPrice, t.symbol)}</span>
                            <span className="text-[#475569]"> → </span>
                            <span>{formatPrice(t.exitPrice ?? t.currentPrice, t.symbol)}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right text-[11px] whitespace-nowrap">
                            <span className="text-[#EF4444]">{formatPrice(t.stopLoss, t.symbol)}</span>
                            <span className="text-[#475569]"> / </span>
                            <span className="text-[#10B981]">{formatPrice(t.takeProfit, t.symbol)}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`px-2 py-0.5 text-[10px] rounded border ${statusBadgeTone(t.status)}`}>
                              {t.status}
                            </span>
                          </td>
                          <td className={`px-3 py-2.5 text-right font-semibold ${pnlTone(pnl)}`}>
                            {pnl !== null && pnl !== undefined ? `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}` : '—'}
                          </td>
                          <td className={`px-3 py-2.5 text-right ${pnlTone(t.realizedR)}`}>
                            {t.realizedR !== null ? `${t.realizedR >= 0 ? '+' : ''}${t.realizedR}R` : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right text-[#94A3B8]">
                            {formatDuration(t.durationSeconds, t.status === 'OPEN' ? t.openedAt : undefined)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Separate NO TRADE / Discipline Signal Ledger */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] flex items-center justify-between">
              <div className="text-xs font-semibold text-[#F8FAFC]">
                {`NO TRADE / Non-Actionable Consensus Signals (${noTradeSignals.length} logged separately)`}
              </div>
              <span className="text-[11px] text-[#7A889B]">
                Excluded from trade win-rate &amp; never trigger paper orders
              </span>
            </div>
            {noTradeSignals.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7A889B]">
                No non-actionable consensus signals recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[300px]">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-3 py-2 font-medium">Signal ID</th>
                      <th className="text-left px-3 py-2 font-medium">UTC Timestamp</th>
                      <th className="text-left px-3 py-2 font-medium">Asset / TF</th>
                      <th className="text-left px-3 py-2 font-medium">Decision / Status</th>
                      <th className="text-left px-3 py-2 font-medium">No-Trade Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230]">
                    {noTradeSignals.map((s) => (
                      <tr key={s.id} className="hover:bg-[#151B26]">
                        <td className="px-3 py-2 num text-[#64748B]">#{s.id}</td>
                        <td className="px-3 py-2 num text-[11px] text-[#94A3B8] whitespace-nowrap">
                          {s.signalTimestamp.replace('T', ' ').slice(0, 16)}
                        </td>
                        <td className="px-3 py-2 num text-[#E6ECF5] whitespace-nowrap">
                          {`${formatDisplayPair(s.symbol)} · ${s.timeframe.toUpperCase()}`}
                        </td>
                        <td className="px-3 py-2 num text-[#94A3B8] whitespace-nowrap">
                          {`${s.tradeDecision} · ${s.signalStatus}`}
                        </td>
                        <td className="px-3 py-2 text-[#8B98AB] text-[11px]">
                          {s.rejectionReason ?? 'Insufficient confluence or active market guardrail.'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ACCURACY ANALYTICS & STRATEGY COMPARISON */}
      {tab === 'analytics' && analytics && (
        <div key="paper-tab-analytics" className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 text-xs">
            {[
              ['Completed Trades', String(analytics.completedTrades)],
              ['Win Rate (Closed)', analytics.winRate !== null ? `${analytics.winRate}%` : 'Pending'],
              ['Loss Rate (Closed)', analytics.lossRate !== null ? `${analytics.lossRate}%` : 'Pending'],
              ['Ambiguous Candles', String(analytics.ambiguousCount)],
              ['Avg Win ($)', analytics.avgWinUsd !== null ? `+$${analytics.avgWinUsd.toFixed(2)}` : '—'],
              ['Avg Loss ($)', analytics.avgLossUsd !== null ? `-$${analytics.avgLossUsd.toFixed(2)}` : '—'],
              ['Avg R:R', analytics.avgRewardToRisk !== null ? `${analytics.avgRewardToRisk}:1` : '—'],
              ['Expectancy ($/trade)', analytics.expectancyUsd !== null ? `$${analytics.expectancyUsd.toFixed(2)}` : '—'],
              ['Expectancy (R)', analytics.expectancyR !== null ? `${analytics.expectancyR}R` : '—'],
              ['NO TRADE Logged', String(analytics.noTradeSignals)],
              ['Expired / Invalidated', String(analytics.expiredSignals)],
              ['Rejected Orders', String(analytics.rejectedTrades)],
            ].map(([lbl, val]) => (
              <div key={lbl} className="bg-[#11161F] border border-[#212A38] rounded-lg px-4 py-3">
                <div className="text-[11px] text-[#7A889B]">{lbl}</div>
                <div className="num text-sm font-semibold text-[#F8FAFC] mt-1">{val}</div>
              </div>
            ))}
          </div>

          {/* Strategy Comparison Callout */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">
                Strategy Comparison &amp; Sample-Size Integrity Gate
              </h3>
              <span className="text-[11px] num text-[#7A889B]">
                {`Min sample threshold: n ≥ ${analytics.strategyComparison.minSampleRequired} completed trades`}
              </span>
            </div>

            {analytics.strategyComparison.hasSufficientComparison &&
            analytics.strategyComparison.strongestStrategy &&
            analytics.strategyComparison.weakestStrategy ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded bg-[#0F1C18] border border-[#10B981]/30 space-y-1">
                  <div className="text-[11px] font-semibold text-[#10B981]">STRONGEST STRATEGY (VERIFIED)</div>
                  <div className="text-sm font-semibold text-[#F8FAFC]">
                    {analytics.strategyComparison.strongestStrategy.strategyName}
                  </div>
                  <div className="num text-[#CBD5E1]">
                    {`Trades: ${analytics.strategyComparison.strongestStrategy.completedTrades} · Win Rate: ${analytics.strategyComparison.strongestStrategy.winRate ?? '—'}% · PF: ${analytics.strategyComparison.strongestStrategy.profitFactor ?? '—'} · Net: $${analytics.strategyComparison.strongestStrategy.netPnlUsd.toFixed(2)}`}
                  </div>
                </div>
                <div className="p-4 rounded bg-[#1C1215] border border-[#EF4444]/30 space-y-1">
                  <div className="text-[11px] font-semibold text-[#EF4444]">WEAKEST STRATEGY (VERIFIED)</div>
                  <div className="text-sm font-semibold text-[#F8FAFC]">
                    {analytics.strategyComparison.weakestStrategy.strategyName}
                  </div>
                  <div className="num text-[#CBD5E1]">
                    {`Trades: ${analytics.strategyComparison.weakestStrategy.completedTrades} · Win Rate: ${analytics.strategyComparison.weakestStrategy.winRate ?? '—'}% · PF: ${analytics.strategyComparison.weakestStrategy.profitFactor ?? '—'} · Net: $${analytics.strategyComparison.weakestStrategy.netPnlUsd.toFixed(2)}`}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded bg-[#17140E] border border-[#D4A843]/40 text-xs text-[#FDE68A]">
                {analytics.strategyComparison.insufficiencyNote}
              </div>
            )}
          </div>

          {/* Breakdown Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#11161F] border border-[#212A38] rounded-lg text-xs">
            {(
              [
                ['strategy', 'By Strategy'],
                ['instrument', 'By Instrument'],
                ['timeframe', 'By Timeframe'],
                ['engine', 'By Engine'],
              ] as Array<[BreakdownDim, string]>
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => setDimTab(id)}
                className={`px-3.5 py-1.5 rounded font-medium cursor-pointer ${
                  dimTab === id ? 'bg-[#1D2533] text-[#D4A843]' : 'text-[#8B98AB] hover:text-[#F1F5F9]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            {activeBreakdownRows.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#7A889B]">
                No recorded paper trades yet for this breakdown dimension.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-4 py-2.5 font-medium">Segment</th>
                      <th className="text-right px-4 py-2.5 font-medium">Completed</th>
                      <th className="text-right px-4 py-2.5 font-medium">W / L / Amb</th>
                      <th className="text-right px-4 py-2.5 font-medium">Open</th>
                      <th className="text-right px-4 py-2.5 font-medium">Win %</th>
                      <th className="text-right px-4 py-2.5 font-medium">PF</th>
                      <th className="text-right px-4 py-2.5 font-medium">Avg R:R</th>
                      <th className="text-right px-4 py-2.5 font-medium">Net Sim P&amp;L</th>
                      <th className="text-right px-4 py-2.5 font-medium">Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230] num">
                    {activeBreakdownRows.map((row) => (
                      <tr key={row.key}>
                        <td className="px-4 py-2.5 font-sans text-[#F1F5F9] font-medium">{row.label}</td>
                        <td className="px-4 py-2.5 text-right">{row.completedTrades}</td>
                        <td className="px-4 py-2.5 text-right">
                          {`${row.wins} / ${row.losses} / ${row.ambiguous}`}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#D4A843]">{row.openTrades}</td>
                        <td className="px-4 py-2.5 text-right">
                          {row.winRate !== null ? `${row.winRate}%` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {row.profitFactor !== null ? row.profitFactor.toFixed(2) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {row.avgRewardToRisk !== null ? `${row.avgRewardToRisk}:1` : '—'}
                        </td>
                        <td className={`px-4 py-2.5 text-right font-semibold ${pnlTone(row.netPnlUsd)}`}>
                          {`${row.netPnlUsd >= 0 ? '+' : ''}$${row.netPnlUsd.toFixed(2)}`}
                        </td>
                        <td className="px-4 py-2.5 text-right font-sans">
                          <span
                            className={`px-2 py-0.5 text-[10px] rounded border ${
                              row.sufficientSample
                                ? 'text-[#10B981] bg-[#0F241D] border-[#10B981]/30'
                                : 'text-[#D97706] bg-[#241B0F] border-[#D97706]/30'
                            }`}
                          >
                            {row.sufficientSample
                              ? 'Sufficient (n≥10)'
                              : `Insufficient (${row.completedTrades}/10)`}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ADMIN CONTROL CENTRE (STRICTLY VISIBLE ONLY TO ADMIN) */}
      {tab === 'admin' && isAdmin && adminDraft && (
        <div key="paper-tab-admin" className="space-y-6">
          <div className="bg-[#11161F] border border-[#D4A843]/40 rounded-lg p-5 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#D4A843]" />
                <div>
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">
                    Admin Paper Trading Control Centre
                  </h3>
                  <p className="text-[11px] text-[#8B98AB]">
                    RBAC-protected global simulation controls ({profile?.email}) · Never places real broker orders
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleAdminExportCsv()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#18202D] hover:bg-[#232F42] text-[#CBD5E1] border border-[#2C384D] rounded cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Admin CSV Report</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSaveAdminConfig()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold bg-[#D4A843] hover:bg-[#E1B95A] text-[#0A0D12] rounded cursor-pointer"
                >
                  {busyAction === 'admin-save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Save Admin Configuration</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <label className="p-3 bg-[#0B0F15] border border-[#1E2736] rounded flex items-center justify-between cursor-pointer">
                <div>
                  <div className="font-semibold text-[#F1F5F9]">Global Paper Engine Enabled</div>
                  <div className="text-[11px] text-[#7A889B]">Master kill-switch for automated paper trading</div>
                </div>
                <input
                  type="checkbox"
                  checked={adminDraft.enabled}
                  onChange={(e) => setAdminDraft({ ...adminDraft, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#D4A843]"
                />
              </label>

              <div className="p-3 bg-[#0B0F15] border border-[#1E2736] rounded space-y-1.5">
                <div className="text-[11px] text-[#7A889B]">Virtual Starting Capital (USD)</div>
                <input
                  type="number"
                  min={100}
                  max={100000000}
                  value={adminDraft.virtualStartingCapital}
                  onChange={(e) =>
                    setAdminDraft({ ...adminDraft, virtualStartingCapital: Number(e.target.value) || 10000 })
                  }
                  className="w-full bg-[#11161F] border border-[#263143] rounded px-2.5 py-1.5 num text-[#F8FAFC]"
                />
              </div>

              <div className="p-3 bg-[#0B0F15] border border-[#1E2736] rounded space-y-1.5">
                <div className="text-[11px] text-[#7A889B]">Max Simultaneous Open Trades</div>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={adminDraft.maxSimultaneousTrades}
                  onChange={(e) =>
                    setAdminDraft({ ...adminDraft, maxSimultaneousTrades: Math.max(1, Number(e.target.value) || 5) })
                  }
                  className="w-full bg-[#11161F] border border-[#263143] rounded px-2.5 py-1.5 num text-[#F8FAFC]"
                />
              </div>

              <div className="p-3 bg-[#0B0F15] border border-[#1E2736] rounded space-y-1.5">
                <div className="text-[11px] text-[#7A889B]">Position Sizing Mode</div>
                <select
                  value={adminDraft.positionSizingMode}
                  onChange={(e) =>
                    setAdminDraft({ ...adminDraft, positionSizingMode: e.target.value as PaperPositionSizingMode })
                  }
                  className="w-full bg-[#11161F] border border-[#263143] rounded px-2.5 py-1.5 text-[#F8FAFC]"
                >
                  <option value="risk_percent">Risk % per Trade</option>
                  <option value="fixed_lot">Fixed Lot Size</option>
                  <option value="fixed_usd">Fixed USD Risk</option>
                </select>
              </div>

              {adminDraft.positionSizingMode === 'risk_percent' && (
                <div key="mode-risk-pct" className="p-3 bg-[#0B0F15] border border-[#1E2736] rounded space-y-1.5">
                  <div className="text-[11px] text-[#7A889B]">Risk Per Trade (%)</div>
                  <input
                    type="number"
                    step={0.05}
                    min={0.05}
                    max={10}
                    value={adminDraft.riskPerTradePct}
                    onChange={(e) =>
                      setAdminDraft({ ...adminDraft, riskPerTradePct: Number(e.target.value) || 0.5 })
                    }
                    className="w-full bg-[#11161F] border border-[#263143] rounded px-2.5 py-1.5 num text-[#F8FAFC]"
                  />
                </div>
              )}

              {adminDraft.positionSizingMode === 'fixed_lot' && (
                <div key="mode-fixed-lot" className="p-3 bg-[#0B0F15] border border-[#1E2736] rounded space-y-1.5">
                  <div className="text-[11px] text-[#7A889B]">Fixed Lot Size</div>
                  <input
                    type="number"
                    step={0.01}
                    min={0.01}
                    max={100}
                    value={adminDraft.fixedLotSize}
                    onChange={(e) =>
                      setAdminDraft({ ...adminDraft, fixedLotSize: Number(e.target.value) || 0.1 })
                    }
                    className="w-full bg-[#11161F] border border-[#263143] rounded px-2.5 py-1.5 num text-[#F8FAFC]"
                  />
                </div>
              )}

              {adminDraft.positionSizingMode === 'fixed_usd' && (
                <div key="mode-fixed-usd" className="p-3 bg-[#0B0F15] border border-[#1E2736] rounded space-y-1.5">
                  <div className="text-[11px] text-[#7A889B]">Fixed USD Risk per Trade</div>
                  <input
                    type="number"
                    step={5}
                    min={1}
                    max={1000000}
                    value={adminDraft.fixedUsdRisk}
                    onChange={(e) =>
                      setAdminDraft({ ...adminDraft, fixedUsdRisk: Number(e.target.value) || 50 })
                    }
                    className="w-full bg-[#11161F] border border-[#263143] rounded px-2.5 py-1.5 num text-[#F8FAFC]"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Admin Diagnostic & Execution Logs */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] flex items-center justify-between text-xs">
              <div className="font-semibold text-[#F8FAFC] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#D4A843]" />
                <span>{`Paper Engine Execution & Diagnostic Logs (${adminLogs.length})`}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadAdminOverview()}
                className="text-[#D4A843] hover:underline cursor-pointer"
              >
                Refresh Logs
              </button>
            </div>
            {adminLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7A889B]">No paper engine log events recorded yet.</div>
            ) : (
              <div className="overflow-x-auto max-h-[380px]">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-4 py-2 font-medium">UTC Time</th>
                      <th className="text-left px-4 py-2 font-medium">Level</th>
                      <th className="text-left px-4 py-2 font-medium">Event</th>
                      <th className="text-left px-4 py-2 font-medium">Symbol</th>
                      <th className="text-left px-4 py-2 font-medium">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230] text-[11px]">
                    {adminLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#151B26]">
                        <td className="px-4 py-2 num text-[#7A889B] whitespace-nowrap">
                          {log.createdAt.replace('T', ' ').slice(0, 19)}
                        </td>
                        <td
                          className={`px-4 py-2 num font-semibold ${
                            log.level === 'ERROR'
                              ? 'text-[#EF4444]'
                              : log.level === 'WARN'
                              ? 'text-[#F59E0B]'
                              : 'text-[#10B981]'
                          }`}
                        >
                          {log.level}
                        </td>
                        <td className="px-4 py-2 num text-[#CBD5E1] whitespace-nowrap">{log.eventType}</td>
                        <td className="px-4 py-2 num text-[#94A3B8] whitespace-nowrap">
                          {log.symbol ? `${log.symbol} ${log.timeframe ?? ''}` : '—'}
                        </td>
                        <td className="px-4 py-2 text-[#CBD5E1]">{log.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
