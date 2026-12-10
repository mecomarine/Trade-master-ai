import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Loader2, Lock, RefreshCw, X } from 'lucide-react';
import { formatDisplayPair, formatPrice } from '../shared/instruments.ts';
import type { StructuredSignal } from '../shared/types.ts';
import { useAuth } from '../lib/authContext.tsx';
import { directionTone, SignalCard } from './SignalCard.tsx';
import { InstrumentPicker } from './InstrumentPicker.tsx';

interface DbSignalRow {
  id: number;
  batchId: string;
  engineId: string;
  engineName: string;
  symbol: string;
  timeframe: string;
  direction: string;
  tradeDecision?: string;
  strategyId?: string;
  consensusVerdict: string | null;
  signalType: string;
  sourceType: string;
  signalTimestamp: string;
  currentMarketPrice: number;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  takeProfit3: number | null;
  riskToReward: number | null;
  directionalProbability: number | null;
  marketRegime: string;
  engineAgreementCount: number | null;
  engineAgreementTotal: number | null;
  effectiveIndependentEngines: number | null;
  dataProvider: string;
  mappedSymbol: string;
  outcome: string;
  signalStatus?: string;
  confidenceScore?: number | null;
  rejectionReason?: string | null;
  executionPrice?: number | null;
  subsequentHigh: number | null;
  subsequentLow: number | null;
  mfeR: number | null;
  maeR: number | null;
  lastEvaluatedPrice: number | null;
  lastEvaluatedAt: string | null;
  structuredPayload: StructuredSignal;
  createdAt: string;
}

function outcomeTone(outcome: string): string {
  if (outcome.startsWith('TP')) return 'text-[#10B981]';
  if (outcome === 'SL_HIT') return 'text-[#EF4444]';
  if (outcome === 'AMBIGUOUS') return 'text-[#F59E0B]';
  if (outcome === 'OPEN') return 'text-[#D4A843]';
  return 'text-[#7A889B]';
}

export function SignalHistoryView({
  onSendToRiskDesk,
}: {
  onSendToRiskDesk: (sig: StructuredSignal) => void;
}) {
  const { authFetch } = useAuth();
  const [rows, setRows] = useState<DbSignalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [symbolFilter, setSymbolFilter] = useState('ALL');
  const [tfFilter, setTfFilter] = useState('ALL');
  const [engineFilter, setEngineFilter] = useState('ALL');
  const [dirFilter, setDirFilter] = useState('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [evaluatingId, setEvaluatingId] = useState<number | null>(null);
  const [batchEvaluating, setBatchEvaluating] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [selected, setSelected] = useState<DbSignalRow | null>(null);

  const buildFilterQs = useCallback(() => {
    const params = new URLSearchParams({ limit: '160' });
    if (symbolFilter !== 'ALL') params.set('symbol', symbolFilter);
    if (tfFilter !== 'ALL') params.set('timeframe', tfFilter);
    if (engineFilter !== 'ALL') params.set('engineId', engineFilter);
    if (dirFilter !== 'ALL') params.set('direction', dirFilter);
    if (outcomeFilter !== 'ALL') params.set('outcome', outcomeFilter);
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    return params.toString();
  }, [symbolFilter, tfFilter, engineFilter, dirFilter, outcomeFilter, dateFrom, dateTo]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/signals?${buildFilterQs()}`);
      if (res.ok) {
        const d = await res.json();
        setRows(d.signals ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [buildFilterQs]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleEvaluateOne = async (id: number) => {
    setEvaluatingId(id);
    setStatusNote(null);
    try {
      const res = await authFetch(`/api/signals/${id}/evaluate`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setStatusNote(`Signal #${id}: ${data.updated?.outcome ?? 'Checked'} — ${data.note}`);
        void load();
      } else {
        setStatusNote(data.error || 'Evaluation failed.');
      }
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleEvaluateBatch = async () => {
    setBatchEvaluating(true);
    setStatusNote(null);
    try {
      const res = await authFetch('/api/signals/evaluate-open', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setStatusNote(`Inspected ${data.evaluatedCount} open signal(s) against live subsequent OHLC bars.`);
        void load();
      } else {
        setStatusNote(data.error || 'Batch evaluation failed.');
      }
    } finally {
      setBatchEvaluating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC] flex items-center gap-2">
            <span>Immutable Signal Audit Database</span>
            <Lock className="w-4 h-4 text-[#7A889B]" />
          </h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            Every generated signal is permanently recorded · Failed predictions cannot be edited or deleted · Forward evaluations verify subsequent OHLC MFE & MAE
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/api/signals/export.csv?${buildFilterQs()}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#18202D] hover:bg-[#232F42] text-[#CBD5E1] border border-[#2C384D] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </a>
          <button
            type="button"
            onClick={handleEvaluateBatch}
            disabled={batchEvaluating}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#18202D] hover:bg-[#232F42] text-[#D4A843] border border-[#2C384D] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {batchEvaluating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>Verify Open Outcomes</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 text-xs">
        <div className="w-44">
          <InstrumentPicker value={symbolFilter} onChange={(s) => setSymbolFilter(s)} allowAll compact />
        </div>
        <select
          value={tfFilter}
          onChange={(e) => setTfFilter(e.target.value)}
          className="bg-[#11161F] border border-[#212A38] rounded px-2.5 py-1.5 text-[#E6ECF5]"
        >
          <option value="ALL">All TF</option>
          {['1m', '5m', '15m', '30m', '1h', '4h', '1d'].map((tf) => (
            <option key={tf} value={tf}>
              {tf.toUpperCase()}
            </option>
          ))}
        </select>
        <select
          value={engineFilter}
          onChange={(e) => setEngineFilter(e.target.value)}
          className="bg-[#11161F] border border-[#212A38] rounded px-3 py-1.5 text-[#E6ECF5]"
        >
          <option value="ALL">All Engines</option>
          <option value="consensus">TradeMaster Consensus</option>
          <option value="minute_fx">Minute FX</option>
          <option value="signals_trading">SignalsTrading (12-Factor)</option>
          <option value="gold_hunterz">GoldHunterZ</option>
          <option value="chart_views">ChartViews</option>
          <option value="trenaly">Trenaly</option>
          <option value="trade_eyes">Trade Eyes</option>
        </select>
        <select
          value={outcomeFilter}
          onChange={(e) => setOutcomeFilter(e.target.value)}
          className="bg-[#11161F] border border-[#212A38] rounded px-2.5 py-1.5 text-[#E6ECF5]"
        >
          <option value="ALL">All Outcomes</option>
          <option value="OPEN">OPEN</option>
          <option value="TP1_HIT">TP1 HIT</option>
          <option value="SL_HIT">SL HIT</option>
          <option value="AMBIGUOUS">AMBIGUOUS</option>
          <option value="NO_TRADE">NO TRADE</option>
          <option value="REJECTED">REJECTED</option>
          <option value="EXPIRED">EXPIRED</option>
          <option value="INVALIDATED">INVALIDATED</option>
        </select>
        <div className="flex items-center gap-1 p-0.5 bg-[#11161F] border border-[#212A38] rounded">
          {['ALL', 'BUY', 'SELL', 'WAIT'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDirFilter(d)}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                dirFilter === d ? 'bg-[#1D2533] text-[#F8FAFC]' : 'text-[#7A889B] hover:text-[#CBD5E1]'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="Filter from date"
          className="bg-[#11161F] border border-[#212A38] rounded px-2.5 py-1.5 text-[#CBD5E1] num"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="Filter to date"
          className="bg-[#11161F] border border-[#212A38] rounded px-2.5 py-1.5 text-[#CBD5E1] num"
        />
        <span className="text-[#7A889B] num ml-auto">{rows.length} immutable record(s)</span>
      </div>

      {statusNote && (
        <div className="text-xs text-[#CBD5E1] bg-[#141B26] border border-[#2A3649] rounded px-4 py-2.5">
          {statusNote}
        </div>
      )}

      {selected && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>
              Inspecting immutable record #{selected.id} · Recorded {selected.createdAt.replace('T', ' ').slice(0, 19)} UTC · Outcome:{' '}
              <span className={`num font-semibold ${outcomeTone(selected.outcome)}`}>{selected.outcome}</span>
            </span>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Close
            </button>
          </div>
          <SignalCard
            signal={selected.structuredPayload}
            verdictLabel={selected.consensusVerdict ?? undefined}
            onSendToRiskDesk={onSendToRiskDesk}
          />
        </div>
      )}

      <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#7A889B]">Loading immutable audit history...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm text-[#E6ECF5]">No signal records match the current filter</p>
            <p className="text-xs text-[#7A889B]">
              Run a live multi-engine analysis from the Overview dashboard or Chart Vision to append verified records.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#7A889B] border-b border-[#1E2736]">
                  <th className="text-left px-3 py-2.5 font-medium">ID</th>
                  <th className="text-left px-3 py-2.5 font-medium">Timestamp (UTC)</th>
                  <th className="text-left px-3 py-2.5 font-medium">Asset / TF</th>
                  <th className="text-left px-3 py-2.5 font-medium">Engine</th>
                  <th className="text-left px-3 py-2.5 font-medium">Verdict / Dir</th>
                  <th className="text-right px-3 py-2.5 font-medium">Entry</th>
                  <th className="text-right px-3 py-2.5 font-medium">SL / TP1</th>
                  <th className="text-left px-3 py-2.5 font-medium">Outcome</th>
                  <th className="text-right px-3 py-2.5 font-medium">MFE / MAE (R)</th>
                  <th className="text-right px-3 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2230]">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-[#151B26]">
                    <td className="px-3 py-2.5 num text-[#64748B]">#{r.id}</td>
                    <td className="px-3 py-2.5 num text-[11px] text-[#94A3B8] whitespace-nowrap">
                      {r.signalTimestamp.replace('T', ' ').slice(0, 16)}
                    </td>
                    <td className="px-3 py-2.5 num text-[#E6ECF5] whitespace-nowrap">
                      {formatDisplayPair(r.symbol)} · {r.timeframe.toUpperCase()}
                    </td>
                    <td className="px-3 py-2.5 text-[#CBD5E1] whitespace-nowrap">
                      <div>{r.engineId === 'consensus' ? 'Consensus (All 6)' : r.engineName.replace(' Engine', '')}</div>
                      {r.strategyId && (
                        <div className="text-[10px] num text-[#64748B]">{r.strategyId.replace(/_/g, ' ')}</div>
                      )}
                    </td>
                    <td
                      className={`px-3 py-2.5 num font-semibold whitespace-nowrap ${directionTone(
                        r.tradeDecision ?? r.consensusVerdict ?? r.direction
                      )}`}
                    >
                      <div>{r.tradeDecision ?? r.consensusVerdict ?? r.direction}</div>
                      {r.consensusVerdict && r.tradeDecision && (
                        <div className="text-[10px] font-normal text-[#7A889B]">{r.consensusVerdict}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 num text-right text-[#E2E8F0]">
                      {formatPrice(r.entryPrice, r.symbol)}
                    </td>
                    <td className="px-3 py-2.5 num text-right text-[11px] whitespace-nowrap">
                      <span className="text-[#EF4444]">{formatPrice(r.stopLoss, r.symbol)}</span>
                      <span className="text-[#475569]"> / </span>
                      <span className="text-[#10B981]">{formatPrice(r.takeProfit1, r.symbol)}</span>
                    </td>
                    <td className={`px-3 py-2.5 num font-medium ${outcomeTone(r.outcome)}`}>
                      {r.outcome}
                    </td>
                    <td className="px-3 py-2.5 num text-right text-[11px] text-[#94A3B8] whitespace-nowrap">
                      {r.mfeR !== null ? `+${r.mfeR} / -${r.maeR ?? 0}` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-2">
                      {r.direction !== 'WAIT' && (
                        <button
                          type="button"
                          onClick={() => handleEvaluateOne(r.id)}
                          disabled={evaluatingId === r.id}
                          className="text-[#94A3B8] hover:text-[#E6ECF5] cursor-pointer"
                        >
                          {evaluatingId === r.id ? 'Checking...' : 'Verify'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelected(r)}
                        className="text-[#D4A843] hover:underline cursor-pointer"
                      >
                        Inspect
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
  );
}

interface DimensionRow {
  key: string;
  label: string;
  total: number;
  actionable: number;
  buy?: number;
  sell?: number;
  wait: number;
  open: number;
  tpHits: number;
  slHits: number;
  ambiguousHits?: number;
  winRateVerified: number | null;
  avgMfeR: number | null;
  avgMaeR: number | null;
}

interface PerfSummary {
  totalSignals: number;
  actionableSignals: number;
  waitSignals: number;
  evaluatedSignals: number;
  openSignals: number;
  tpHits: number;
  slHits: number;
  ambiguousHits?: number;
  expiredCount?: number;
  rejectedCount?: number;
  winRateVerified: number | null;
  avgMfeR: number | null;
  avgMaeR: number | null;
  backtestCount: number;
  productionReadyCount: number;
  strategyLabRunCount?: number;
  byEngine: Array<DimensionRow & { engineId: string; engineName: string }>;
  byStrategy?: Array<DimensionRow & { strategyId: string; strategyName: string }>;
  bySymbol?: Array<DimensionRow & { symbol: string }>;
  byTimeframe?: Array<DimensionRow & { timeframe: string }>;
  byRegime?: Array<DimensionRow & { regime: string }>;
}

type PerfDimTab = 'engine' | 'strategy' | 'symbol' | 'timeframe' | 'regime';

export function PerformanceAnalyticsView() {
  const [summary, setSummary] = useState<PerfSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [dimTab, setDimTab] = useState<PerfDimTab>('engine');

  const load = async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/performance/summary');
      if (r.ok) setSummary(await r.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading || !summary) {
    return (
      <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-12 text-center text-xs text-[#7A889B]">
        Calculating verified 5-dimension performance metrics from PostgreSQL...
      </div>
    );
  }

  const activeRows: DimensionRow[] =
    dimTab === 'engine'
      ? summary.byEngine.map((e) => ({ ...e, key: e.engineId, label: e.engineName }))
      : dimTab === 'strategy'
      ? (summary.byStrategy ?? []).map((s) => ({ ...s, key: s.strategyId, label: s.strategyName }))
      : dimTab === 'symbol'
      ? (summary.bySymbol ?? []).map((s) => ({ ...s, key: s.symbol, label: formatDisplayPair(s.symbol) }))
      : dimTab === 'timeframe'
      ? (summary.byTimeframe ?? []).map((t) => ({ ...t, key: t.timeframe, label: t.timeframe.toUpperCase() }))
      : (summary.byRegime ?? []).map((r) => ({ ...r, key: r.regime, label: r.regime.replace(/_/g, ' ') }));

  const dimLabel: Record<PerfDimTab, string> = {
    engine: 'Engine',
    strategy: 'Strategy',
    symbol: 'Asset',
    timeframe: 'Timeframe',
    regime: 'Market Regime',
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC]">Verified Performance Analytics (5 Dimensions)</h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            Tracked separately by Engine, Strategy, Asset, Timeframe &amp; Market Regime · Strictly from immutable PostgreSQL records · Zero fabricated win rates
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="px-3 py-1.5 text-xs text-[#CBD5E1] bg-[#161C27] hover:bg-[#1F2937] border border-[#263143] rounded cursor-pointer"
        >
          Refresh
        </button>
      </div>

      <div className="bg-[#11161F] border border-[#212A38] rounded-lg grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y divide-[#1C2432]">
        {[
          ['Total Logged Signals', String(summary.totalSignals)],
          ['Actionable (BUY/SELL)', String(summary.actionableSignals)],
          ['Discipline (WAIT/NO)', String(summary.waitSignals)],
          [
            'Closed Forward Audits',
            `${summary.evaluatedSignals} (${summary.tpHits} TP / ${summary.slHits} SL${
              summary.ambiguousHits ? ` / ${summary.ambiguousHits} Amb` : ''
            })`,
          ],
          ['Verified Win Rate', summary.winRateVerified !== null ? `${summary.winRateVerified}%` : 'Pending audit'],
          ['Avg MFE / MAE', summary.avgMfeR !== null ? `+${summary.avgMfeR}R / -${summary.avgMaeR ?? 0}R` : 'Pending audit'],
        ].map(([label, val]) => (
          <div key={label} className="px-4 py-3.5">
            <div className="text-[11px] text-[#7A889B]">{label}</div>
            <div className="text-sm font-semibold num text-[#F1F5F9] mt-1">{val}</div>
          </div>
        ))}
      </div>

      {/* 5-Dimension Tab Bar */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#11161F] border border-[#212A38] rounded-lg text-xs">
        {(['engine', 'strategy', 'symbol', 'timeframe', 'regime'] as PerfDimTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setDimTab(t)}
            className={`px-3.5 py-1.5 rounded font-medium cursor-pointer whitespace-nowrap ${
              dimTab === t ? 'bg-[#1D2635] text-[#D4A843]' : 'text-[#8B98AB] hover:text-[#F1F5F9]'
            }`}
          >
            By {dimLabel[t]}
          </button>
        ))}
      </div>

      {activeRows.length === 0 ? (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-12 text-center space-y-2">
          <p className="text-sm text-[#E6ECF5]">Awaiting live signal history</p>
          <p className="text-xs text-[#7A889B] max-w-md mx-auto">
            No performance claims are shown until real signals are generated and forward-verified against subsequent OHLC price movement.
          </p>
        </div>
      ) : (
        <div key="perf-breakdown" className="space-y-6">
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5">
            <h3 className="text-sm font-semibold text-[#F1F5F9] mb-4">
              Signal Selectivity by {dimLabel[dimTab]} (Actionable vs Non-Actionable)
            </h3>
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeRows.slice(0, 14)}>
                  <CartesianGrid stroke="#1B2330" strokeDasharray="3 3" />
                  <XAxis dataKey="key" stroke="#64748B" fontSize={10} />
                  <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D1118',
                      border: '1px solid #263143',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="actionable" name="Actionable (BUY/SELL)" fill="#D4A843" />
                  <Bar dataKey="wait" name="WAIT / NO TRADE" fill="#334155" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
              Audited Breakdown — By {dimLabel[dimTab]} ({activeRows.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#7A889B] border-b border-[#1E2736]">
                    <th className="text-left px-4 py-2.5 font-medium">{dimLabel[dimTab]}</th>
                    <th className="text-right px-4 py-2.5 font-medium">Total</th>
                    <th className="text-right px-4 py-2.5 font-medium">Actionable</th>
                    <th className="text-right px-4 py-2.5 font-medium">WAIT / NO</th>
                    <th className="text-right px-4 py-2.5 font-medium">Open</th>
                    <th className="text-right px-4 py-2.5 font-medium">TP Hits</th>
                    <th className="text-right px-4 py-2.5 font-medium">SL Hits</th>
                    <th className="text-right px-4 py-2.5 font-medium">Verified Win %</th>
                    <th className="text-right px-4 py-2.5 font-medium">Avg MFE / MAE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230] num">
                  {activeRows.map((row) => (
                    <tr key={row.key}>
                      <td className="px-4 py-2.5 font-sans text-[#E6ECF5] font-medium">{row.label}</td>
                      <td className="px-4 py-2.5 text-right">{row.total}</td>
                      <td className="px-4 py-2.5 text-right text-[#D4A843]">{row.actionable}</td>
                      <td className="px-4 py-2.5 text-right text-[#7A889B]">{row.wait}</td>
                      <td className="px-4 py-2.5 text-right">{row.open}</td>
                      <td className="px-4 py-2.5 text-right text-[#10B981]">{row.tpHits}</td>
                      <td className="px-4 py-2.5 text-right text-[#EF4444]">{row.slHits}</td>
                      <td className="px-4 py-2.5 text-right">
                        {row.winRateVerified !== null ? `${row.winRateVerified}%` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#94A3B8]">
                        {row.avgMfeR !== null ? `+${row.avgMfeR} / -${row.avgMaeR ?? 0}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <div className="text-xs text-[#7A889B]">
        <span>Backtests stored in PostgreSQL: </span>
        <span className="num text-[#CBD5E1]">{summary.backtestCount}</span>
        <span> · Passing strict OOS production gate: </span>
        <span className="num text-[#CBD5E1]">{summary.productionReadyCount}</span>
        {typeof summary.strategyLabRunCount === 'number' && (
          <span key="lab-run-count">
            <span> · Academy OOS Lab runs: </span>
            <span className="num text-[#CBD5E1]">{summary.strategyLabRunCount}</span>
          </span>
        )}
        <span>. System profitability is never claimed until independently verified out-of-sample and in forward paper trading.</span>
      </div>
    </div>
  );
}
