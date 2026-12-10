import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Layers, Loader2, Play, ShieldCheck } from 'lucide-react';
import { formatDisplayPair, formatPrice, TIMEFRAMES } from '../shared/instruments.ts';
import type { MultiTimeframeAnalysis, ProviderId, Timeframe } from '../shared/types.ts';
import { InstrumentPicker } from './InstrumentPicker.tsx';

interface Preset {
  id: string;
  name: string;
  description: string;
  engineId?: string;
  stack: Array<{ timeframe: Timeframe; role: string }>;
}

const BIAS_TONE: Record<string, string> = {
  BULLISH: 'text-[#10B981]',
  BEARISH: 'text-[#EF4444]',
  CONFLICTED: 'text-[#F59E0B]',
  SIDEWAYS: 'text-[#94A3B8]',
  UNAVAILABLE: 'text-[#64748B]',
};

export function MultiTimeframeWorkspace({
  initialSymbol = 'XAUUSD',
  onOpenOnChart,
}: {
  initialSymbol?: string;
  onOpenOnChart: (symbol: string, timeframe: Timeframe) => void;
}) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [provider, setProvider] = useState<ProviderId>('auto');
  const [presets, setPresets] = useState<Preset[]>([]);
  const [hierarchyId, setHierarchyId] = useState('institutional_top_down');
  const [useCustom, setUseCustom] = useState(false);
  const [customTfs, setCustomTfs] = useState<Timeframe[]>(['1w', '1d', '4h', '1h', '15m', '5m']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<MultiTimeframeAnalysis | null>(null);

  useEffect(() => {
    setSymbol(initialSymbol);
  }, [initialSymbol]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/mtf/presets');
        if (res.ok) {
          const d = await res.json();
          setPresets(d.presets ?? []);
        }
      } catch {
        // ignore
      }
    })();
  }, []);

  const runScan = useCallback(
    async (sym: string, hId: string, custom: boolean, tfs: Timeframe[], prov: ProviderId) => {
      setLoading(true);
      setError(null);
      try {
        const body: Record<string, unknown> = {
          symbol: sym,
          provider: prov,
          hierarchyId: hId,
        };
        if (custom && tfs.length >= 2) {
          body.customTimeframes = tfs;
        }
        const res = await fetch('/api/mtf/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Multi-timeframe scan failed.');
          return;
        }
        setAnalysis(data.analysis);
      } catch (err) {
        setError((err as Error).message || 'Network error running MTF analysis.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void runScan(initialSymbol, 'institutional_top_down', false, customTfs, 'auto');
  }, []);

  const toggleCustomTf = (tf: Timeframe) => {
    setCustomTfs((prev) =>
      prev.includes(tf) ? (prev.length > 2 ? prev.filter((x) => x !== tf) : prev) : [...prev, tf]
    );
  };

  const activePreset = presets.find((p) => p.id === hierarchyId);

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC] flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#D4A843]" />
            Hierarchical Multi-Timeframe Analysis (1m – 1w)
          </h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            Strategy-specific &amp; custom top-down cascades · Real OHLC fetched per timeframe · Conflicting timeframes are surfaced explicitly rather than hidden
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[240px_1fr_180px_auto] gap-3 items-end text-xs">
          <div>
            <label className="block text-[#8B98AB] mb-1">Instrument (Any Discovered Pair)</label>
            <InstrumentPicker value={symbol} onChange={(s) => setSymbol(s)} compact />
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Hierarchy Preset / Strategy Stack</label>
            <select
              value={useCustom ? '__custom__' : hierarchyId}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setUseCustom(true);
                } else {
                  setUseCustom(false);
                  setHierarchyId(e.target.value);
                }
              }}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 text-[#E6ECF5]"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.stack.map((s) => s.timeframe.toUpperCase()).join(' → ')})
                </option>
              ))}
              <option value="__custom__">Custom User-Defined Stack...</option>
            </select>
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as ProviderId)}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5]"
            >
              <option value="auto">Auto (Verified)</option>
              <option value="yahoo">Yahoo Finance</option>
              <option value="coinbase">Coinbase Spot USD</option>
              <option value="binance">Binance Spot USDT</option>
              <option value="kraken">Kraken Spot USD</option>
              <option value="twelvedata">Twelve Data</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => void runScan(symbol, hierarchyId, useCustom, customTfs, provider)}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D4A843] hover:bg-[#E1B95A] disabled:opacity-50 text-[#0A0D12] rounded transition-colors whitespace-nowrap cursor-pointer"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            {loading ? 'Scanning...' : 'Scan Hierarchy'}
          </button>
        </div>

        {!useCustom && activePreset && (
          <div className="text-[11px] text-[#8B98AB] flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{activePreset.description}</span>
            <span className="num text-[#CBD5E1]">
              {activePreset.stack.map((s) => `${s.timeframe.toUpperCase()}: ${s.role}`).join(' · ')}
            </span>
          </div>
        )}

        {useCustom && (
          <div className="pt-2 border-t border-[#1E2736] space-y-2">
            <div className="text-[11px] text-[#8B98AB]">
              Select 2 to 8 timeframes for your custom strategy cascade (sorted automatically top-down):
            </div>
            <div className="flex flex-wrap gap-2">
              {TIMEFRAMES.slice()
                .reverse()
                .map((t) => {
                  const active = customTfs.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleCustomTf(t.id)}
                      className={`px-3 py-1.5 text-xs num rounded border cursor-pointer ${
                        active
                          ? 'bg-[#1D2635] border-[#D4A843]/60 text-[#D4A843] font-semibold'
                          : 'bg-[#0B0F15] border-[#242F42] text-[#7A889B] hover:text-[#CBD5E1]'
                      }`}
                    >
                      {t.short} · {t.label}
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 bg-[#1C1215] border border-[#EF4444]/40 rounded-lg text-xs text-[#FCA5A5] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading && !analysis && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-12 text-center text-xs text-[#7A889B] flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#D4A843]" />
          Fetching live OHLC bars across selected timeframes and computing quantitative indicators...
        </div>
      )}

      {analysis && (
        <div key="mtf-analysis" className="space-y-6">
          {/* KPI Strip */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-[#1C2432]">
            <div className="px-4 py-3.5">
              <div className="text-[11px] text-[#7A889B]">Instrument</div>
              <div className="text-sm font-semibold num text-[#F8FAFC] mt-0.5">
                {formatDisplayPair(analysis.symbol)}
              </div>
            </div>
            <div className="px-4 py-3.5">
              <div className="text-[11px] text-[#7A889B]">Dominant Bias</div>
              <div className={`text-sm font-bold num mt-0.5 ${BIAS_TONE[analysis.dominantBias] ?? 'text-[#E6ECF5]'}`}>
                {analysis.dominantBias}
              </div>
            </div>
            <div className="px-4 py-3.5">
              <div className="text-[11px] text-[#7A889B]">Alignment Score</div>
              <div className="text-sm font-semibold num text-[#D4A843] mt-0.5">
                {analysis.alignmentScore}%
              </div>
            </div>
            <div className="px-4 py-3.5">
              <div className="text-[11px] text-[#7A889B]">Bull / Bear / Flat</div>
              <div className="text-sm font-semibold num mt-0.5">
                <span className="text-[#10B981]">{analysis.bullishCount}</span>
                <span className="text-[#475569]"> / </span>
                <span className="text-[#EF4444]">{analysis.bearishCount}</span>
                <span className="text-[#475569]"> / </span>
                <span className="text-[#94A3B8]">{analysis.sidewaysCount}</span>
              </div>
            </div>
            <div className="px-4 py-3.5">
              <div className="text-[11px] text-[#7A889B]">Detected Conflicts</div>
              <div
                className={`text-sm font-semibold num mt-0.5 ${
                  analysis.conflicts.length > 0 ? 'text-[#F59E0B]' : 'text-[#10B981]'
                }`}
              >
                {analysis.conflicts.length}
              </div>
            </div>
            <div className="px-4 py-3.5">
              <div className="text-[11px] text-[#7A889B]">Scanned At (UTC)</div>
              <div className="text-xs num text-[#CBD5E1] mt-1">
                {analysis.fetchedAt.replace('T', ' ').slice(0, 19)}
              </div>
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg px-5 py-3 text-xs text-[#CBD5E1]">
            <span className="text-[#D4A843] font-semibold mr-2">Cascade Verdict:</span>
            {analysis.summary}
          </div>

          {/* Explicit Timeframe Matrix */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F1F5F9]">
                {analysis.hierarchyName} — Live Timeframe Matrix
              </span>
              <span className="text-[#7A889B]">Click any timeframe to load on interactive chart</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#7A889B] border-b border-[#1E2736]">
                    <th className="text-left px-3 py-2.5 font-medium">TF</th>
                    <th className="text-left px-3 py-2.5 font-medium">Hierarchy Role</th>
                    <th className="text-left px-3 py-2.5 font-medium">Trend</th>
                    <th className="text-left px-3 py-2.5 font-medium">Structure</th>
                    <th className="text-left px-3 py-2.5 font-medium">EMA Stack</th>
                    <th className="text-left px-3 py-2.5 font-medium">SMC Event</th>
                    <th className="text-left px-3 py-2.5 font-medium">Detailed Regime</th>
                    <th className="text-right px-3 py-2.5 font-medium">RSI / ADX</th>
                    <th className="text-left px-3 py-2.5 font-medium">Breakout / Sweep</th>
                    <th className="text-left px-3 py-2.5 font-medium">Range Zone</th>
                    <th className="text-right px-3 py-2.5 font-medium">Close</th>
                    <th className="text-right px-3 py-2.5 font-medium">Chart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230]">
                  {analysis.rows.map((r) => (
                    <tr key={r.timeframe} className="hover:bg-[#151C28]">
                      <td className="px-3 py-2.5 num font-bold text-[#F8FAFC]">
                        {r.timeframe.toUpperCase()}
                      </td>
                      <td className="px-3 py-2.5 text-[#CBD5E1] whitespace-nowrap">{r.role}</td>
                      <td className={`px-3 py-2.5 num font-semibold whitespace-nowrap ${BIAS_TONE[r.trend] ?? ''}`}>
                        {r.trend}
                      </td>
                      <td className="px-3 py-2.5 num text-[#CBD5E1] whitespace-nowrap">
                        {r.available ? r.structureSequence : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#94A3B8] whitespace-nowrap">
                        {r.available ? r.emaAlignment.replace(/_/g, ' ') : '—'}
                      </td>
                      <td className="px-3 py-2.5 num text-[11px] text-[#D4A843] whitespace-nowrap">
                        {r.available ? r.smcEvent.replace(/_/g, ' ') : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#94A3B8] whitespace-nowrap">
                        {r.available ? (r.detailedRegime ?? r.regime ?? '—').replace(/_/g, ' ') : r.error ?? 'Unavailable'}
                      </td>
                      <td className="px-3 py-2.5 num text-right text-[11px] text-[#CBD5E1] whitespace-nowrap">
                        {r.available ? `${r.rsi14 ?? '—'} / ${r.adx14 ?? '—'}` : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#94A3B8] whitespace-nowrap">
                        {r.available
                          ? r.recentSweep !== 'NONE'
                            ? r.recentSweep.replace(/_/g, ' ')
                            : r.breakoutStatus.replace(/_/g, ' ')
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] num text-[#94A3B8] whitespace-nowrap">
                        {r.available ? r.premiumDiscount : '—'}
                      </td>
                      <td className="px-3 py-2.5 num text-right text-[#F1F5F9] whitespace-nowrap">
                        {r.available && r.lastClose !== null ? formatPrice(r.lastClose, analysis.symbol) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {r.available && (
                          <button
                            type="button"
                            onClick={() => onOpenOnChart(analysis.symbol, r.timeframe)}
                            className="text-[#D4A843] hover:underline font-medium cursor-pointer"
                          >
                            Open
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Explicit Timeframe Conflicts & Disagreements Panel */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F1F5F9] flex items-center gap-2">
                {analysis.conflicts.length > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-[#F59E0B]" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                )}
                Timeframe Conflicts &amp; Disagreements ({analysis.conflicts.length})
              </span>
              <span className="text-[11px] text-[#7A889B]">
                Disagreements are never suppressed or smoothed over
              </span>
            </div>
            {analysis.conflicts.length === 0 ? (
              <div className="p-5 text-xs text-[#94A3B8]">
                No opposing higher-vs-lower timeframe trends detected across the available horizons.
              </div>
            ) : (
              <div className="divide-y divide-[#1A2230] text-xs">
                {analysis.conflicts.map((c, i) => (
                  <div key={i} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 num font-semibold">
                        <span className={c.severity === 'MAJOR' ? 'text-[#EF4444]' : 'text-[#F59E0B]'}>
                          {c.severity}
                        </span>
                        <span className="text-[#F1F5F9]">
                          {c.higherTf.toUpperCase()} ({c.higherTrend}) vs {c.lowerTf.toUpperCase()} ({c.lowerTrend})
                        </span>
                      </div>
                      <p className="text-[#94A3B8] leading-relaxed">{c.explanation}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
