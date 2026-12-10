import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Layers, Loader2, Play } from 'lucide-react';
import { formatPrice, resolveInstrumentSpec, TIMEFRAMES } from '../shared/instruments.ts';
import type { EngineId, Timeframe } from '../shared/types.ts';
import { useAuth } from '../lib/authContext.tsx';
import { InstrumentPicker } from './InstrumentPicker.tsx';

interface BacktestRunView {
  id?: number | null;
  engineId: string;
  symbol: string;
  timeframe: string;
  dataProvider: string;
  mappedSymbol: string;
  candleCount: number;
  startTimestamp: string;
  endTimestamp: string;
  spreadPips: number;
  commissionPerLot: number;
  slippagePips: number;
  riskPerTradePct: number;
  inSampleRatio: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  avgRiskToReward: number;
  expectancyR: number;
  sharpeRatio: number | null;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  oosTotalTrades: number;
  oosWinRate: number;
  oosProfitFactor: number;
  oosExpectancyR: number;
  productionReady: boolean;
  readinessReasons: string[];
  lookAheadPreventionNote?: string;
  regimeBreakdown: Record<
    string,
    { trades: number; wins: number; winRate: number; expectancyR: number; netR: number }
  >;
  walkForwardFolds: Array<{
    fold: number;
    trainRange: string;
    testRange: string;
    trainTrades: number;
    testTrades: number;
    testWinRate: number;
    testProfitFactor: number;
    testExpectancyR: number;
  }>;
  equityCurve: Array<{
    tradeIndex: number;
    time: string;
    equity: number;
    drawdownPct: number;
    split: string;
  }>;
  tradesSample: Array<{
    id: number;
    split: string;
    direction: string;
    entryTime: string;
    exitTime: string;
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    exitPrice: number;
    exitReason: string;
    netR: number;
    pnlPct: number;
    regime: string;
    mfeR: number;
    maeR: number;
  }>;
  createdAt?: string;
}

const ENGINES: Array<{ id: EngineId; label: string }> = [
  { id: 'minute_fx', label: '01. Minute FX Engine' },
  { id: 'signals_trading', label: '02. SignalsTrading (12-Factor)' },
  { id: 'gold_hunterz', label: '03. GoldHunterZ (SMC)' },
  { id: 'chart_views', label: '04. ChartViews (8-Module)' },
  { id: 'trenaly', label: '05. Trenaly (Pattern & Regime)' },
  { id: 'trade_eyes', label: '06. Trade Eyes (SMC)' },
];

export function BacktestingWorkspace({
  initialSymbol = 'XAUUSD',
  initialEngine = 'signals_trading',
}: {
  initialSymbol?: string;
  initialEngine?: EngineId;
}) {
  const { authFetch } = useAuth();
  const [engineId, setEngineId] = useState<EngineId>(initialEngine);
  const [symbol, setSymbol] = useState(initialSymbol);
  const [timeframe, setTimeframe] = useState<Timeframe>('1h');
  const [spreadPips, setSpreadPips] = useState(2.0);
  const [slippagePips, setSlippagePips] = useState(0.5);
  const [commissionPerLot, setCommissionPerLot] = useState(7.0);
  const [riskPerTradePct, setRiskPerTradePct] = useState(0.5);
  const [inSampleRatio, setInSampleRatio] = useState(0.6);
  const [targetTp, setTargetTp] = useState<'tp1' | 'tp2'>('tp1');
  const [running, setRunning] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRun, setActiveRun] = useState<BacktestRunView | null>(null);
  const [history, setHistory] = useState<BacktestRunView[]>([]);
  const [compareMatrix, setCompareMatrix] = useState<{
    symbol: string;
    timeframe: string;
    provider: string;
    candleCount: number;
    integrityNote: string;
    comparisons: Array<{
      engineId: EngineId;
      engineName: string;
      strategyId: string;
      totalTrades: number;
      winRate: number;
      profitFactor: number;
      netReturnPct: number;
      maxDrawdownPct: number;
      expectancyR: number;
      oosTotalTrades: number;
      oosWinRate: number;
      oosProfitFactor: number;
      oosExpectancyR: number;
      productionReady: boolean;
    }>;
  } | null>(null);

  useEffect(() => {
    setEngineId(initialEngine);
  }, [initialEngine]);

  useEffect(() => {
    setSymbol(initialSymbol);
    const spec = resolveInstrumentSpec(initialSymbol);
    if (spec) setSpreadPips(spec.typicalSpreadPips);
  }, [initialSymbol]);

  const loadHistory = async () => {
    try {
      const r = await fetch('/api/backtest/history');
      if (r.ok) {
        const d = await r.json();
        setHistory(d.runs ?? []);
        if (!activeRun && d.runs?.length) {
          setActiveRun(d.runs[0]);
        }
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      const res = await authFetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engineId,
          symbol,
          timeframe,
          spreadPips: Number(spreadPips),
          commissionPerLot: Number(commissionPerLot),
          slippagePips: Number(slippagePips),
          riskPerTradePct: Number(riskPerTradePct),
          inSampleRatio: Number(inSampleRatio),
          targetTp,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Backtest execution failed.');
        return;
      }
      setActiveRun({ ...data.result, id: data.id });
      void loadHistory();
    } catch (err) {
      setError((err as Error).message || 'Network error.');
    } finally {
      setRunning(false);
    }
  };

  const handleCompareAll = async () => {
    setComparing(true);
    setError(null);
    try {
      const res = await authFetch('/api/backtest/compare-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          spreadPips: Number(spreadPips),
          commissionPerLot: Number(commissionPerLot),
          slippagePips: Number(slippagePips),
          riskPerTradePct: Number(riskPerTradePct),
          inSampleRatio: Number(inSampleRatio),
          targetTp,
          persistRuns: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Multi-engine comparison failed.');
        return;
      }
      setCompareMatrix(data);
      void loadHistory();
    } catch (err) {
      setError((err as Error).message || 'Network error.');
    } finally {
      setComparing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC]">
            Continuous Strategy Testing &amp; Walk-Forward Laboratory
          </h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            Strictly causal in-process quantitative replay on real OHLC history · Spread, slippage &amp; commission deducted · Losing runs are never deleted · Compares all 6 engines identically
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCompareAll()}
          disabled={comparing || running}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#18202D] hover:bg-[#232F42] disabled:opacity-50 text-[#D4A843] border border-[#2C384D] rounded transition-colors whitespace-nowrap cursor-pointer"
        >
          {comparing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
          {comparing ? 'Comparing All 6...' : 'Compare All 6 Engines'}
        </button>
      </div>

      {/* Config Form */}
      <form
        onSubmit={handleRun}
        className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-[#8B98AB] mb-1">Engine</label>
            <select
              value={engineId}
              onChange={(e) => setEngineId(e.target.value as EngineId)}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5]"
            >
              {ENGINES.map((en) => (
                <option key={en.id} value={en.id}>
                  {en.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Instrument (Any Pair)</label>
            <InstrumentPicker
              value={symbol}
              onChange={(nextSym) => {
                setSymbol(nextSym);
                const sp = resolveInstrumentSpec(nextSym);
                if (sp) setSpreadPips(sp.typicalSpreadPips);
              }}
              compact
            />
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Timeframe</label>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as Timeframe)}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5]"
            >
              {TIMEFRAMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.short} — {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Target Exit</label>
            <select
              value={targetTp}
              onChange={(e) => setTargetTp(e.target.value as 'tp1' | 'tp2')}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5]"
            >
              <option value="tp1">TP1 (1.5R)</option>
              <option value="tp2">TP2 (2.5R)</option>
            </select>
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">In-Sample Split</label>
            <select
              value={inSampleRatio}
              onChange={(e) => setInSampleRatio(Number(e.target.value))}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5] num"
            >
              <option value={0.5}>50% IS / 50% OOS</option>
              <option value={0.6}>60% IS / 40% OOS</option>
              <option value={0.7}>70% IS / 30% OOS</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 items-end text-xs">
          <div>
            <label className="block text-[#8B98AB] mb-1">Spread (pips)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={spreadPips}
              onChange={(e) => setSpreadPips(Number(e.target.value))}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5] num"
            />
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Slippage (pips)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={slippagePips}
              onChange={(e) => setSlippagePips(Number(e.target.value))}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5] num"
            />
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Commission ($/lot RT)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={commissionPerLot}
              onChange={(e) => setCommissionPerLot(Number(e.target.value))}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5] num"
            />
          </div>
          <div>
            <label className="block text-[#8B98AB] mb-1">Risk / Trade (%)</label>
            <input
              type="number"
              step="0.1"
              min="0.1"
              max="5"
              value={riskPerTradePct}
              onChange={(e) => setRiskPerTradePct(Number(e.target.value))}
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-2 text-[#E6ECF5] num"
            />
          </div>
          <button
            type="submit"
            disabled={running}
            className="col-span-2 sm:col-span-4 lg:col-span-1 py-2 px-4 bg-[#D4A843] hover:bg-[#E1B95A] disabled:opacity-50 text-[#0A0D12] font-semibold rounded transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            {running ? 'Simulating...' : 'Run Backtest'}
          </button>
        </div>

        {error && (
          <div className="p-3 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]">
            {error}
          </div>
        )}
      </form>

      {/* Multi-Engine Comparison Matrix (All 6 Strategies on identical OHLC slice) */}
      {compareMatrix && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#F8FAFC]">
              All-6-Engine Side-by-Side Comparison · {compareMatrix.symbol} ({compareMatrix.timeframe.toUpperCase()}) · {compareMatrix.candleCount} bars ({compareMatrix.provider})
            </span>
            <span className="text-[11px] text-[#7A889B]">{compareMatrix.integrityNote}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#7A889B] border-b border-[#1E2736]">
                  <th className="text-left px-4 py-2.5 font-medium">Engine / Strategy</th>
                  <th className="text-right px-3 py-2.5 font-medium">Total Trades</th>
                  <th className="text-right px-3 py-2.5 font-medium">Win %</th>
                  <th className="text-right px-3 py-2.5 font-medium">PF</th>
                  <th className="text-right px-3 py-2.5 font-medium">Net Ret %</th>
                  <th className="text-right px-3 py-2.5 font-medium">Max DD %</th>
                  <th className="text-right px-3 py-2.5 font-medium">OOS Trades</th>
                  <th className="text-right px-3 py-2.5 font-medium">OOS Win %</th>
                  <th className="text-right px-3 py-2.5 font-medium">OOS PF</th>
                  <th className="text-right px-3 py-2.5 font-medium">OOS Exp (R)</th>
                  <th className="text-left px-3 py-2.5 font-medium">OOS Gate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2230] num">
                {compareMatrix.comparisons.map((c) => (
                  <tr key={c.engineId} className="hover:bg-[#151C28]">
                    <td className="px-4 py-2.5 font-sans">
                      <div className="font-medium text-[#F1F5F9]">{c.engineName}</div>
                      <div className="text-[10px] num text-[#64748B]">{c.strategyId}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right">{c.totalTrades}</td>
                    <td className="px-3 py-2.5 text-right">{(c.winRate * 100).toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right">{c.profitFactor.toFixed(2)}</td>
                    <td className={`px-3 py-2.5 text-right ${c.netReturnPct >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                      {c.netReturnPct >= 0 ? '+' : ''}{c.netReturnPct.toFixed(2)}%
                    </td>
                    <td className="px-3 py-2.5 text-right text-[#EF4444]">{c.maxDrawdownPct.toFixed(2)}%</td>
                    <td className="px-3 py-2.5 text-right">{c.oosTotalTrades}</td>
                    <td className="px-3 py-2.5 text-right">{(c.oosWinRate * 100).toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right">{c.oosProfitFactor.toFixed(2)}</td>
                    <td className={`px-3 py-2.5 text-right ${c.oosExpectancyR >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                      {c.oosExpectancyR >= 0 ? '+' : ''}{c.oosExpectancyR.toFixed(3)}R
                    </td>
                    <td className={`px-3 py-2.5 font-semibold ${c.productionReady ? 'text-[#10B981]' : 'text-[#F59E0B]'}`}>
                      {c.productionReady ? 'READY' : 'NOT READY'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeRun ? (
        <div className="space-y-6">
          {/* Production Readiness Gate */}
          <div
            className={`p-4 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              activeRun.productionReady
                ? 'bg-[#0E1E17] border-[#10B981]/40 text-[#A7F3D0]'
                : 'bg-[#191510] border-[#D97706]/40 text-[#FDE68A]'
            }`}
          >
            <div className="space-y-1">
              <div className="font-semibold flex items-center gap-2">
                {activeRun.productionReady ? (
                  <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#D97706]" />
                )}
                <span>
                  {activeRun.productionReady
                    ? 'PASSED OOS GATE — Eligible for Paper-Trading Forward Validation'
                    : 'NOT PRODUCTION READY — Research Only'}
                </span>
              </div>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px] opacity-90">
                {activeRun.readinessReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
            <div className="text-[11px] num text-[#CBD5E1] shrink-0 sm:text-right">
              <div>
                {activeRun.symbol} · {activeRun.timeframe.toUpperCase()} · {activeRun.candleCount} bars
              </div>
              <div className="text-[#8B98AB]">
                {activeRun.dataProvider} ({activeRun.mappedSymbol})
              </div>
              <div className="text-[#8B98AB]">
                {activeRun.startTimestamp.slice(0, 10)} → {activeRun.endTimestamp.slice(0, 10)}
              </div>
            </div>
          </div>

          {/* Metrics Grid */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y divide-[#1C2432]">
            {[
              ['Total Trades', `${activeRun.totalTrades} (${activeRun.winningTrades}W/${activeRun.losingTrades}L)`, 'text-[#F1F5F9]'],
              ['Win Rate', `${(activeRun.winRate * 100).toFixed(1)}%`, 'text-[#F1F5F9]'],
              ['Profit Factor', activeRun.profitFactor.toFixed(2), activeRun.profitFactor >= 1.25 ? 'text-[#10B981]' : 'text-[#D97706]'],
              ['Net Return', `${activeRun.netReturnPct >= 0 ? '+' : ''}${activeRun.netReturnPct.toFixed(2)}%`, activeRun.netReturnPct >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'],
              ['Max Drawdown', `-${activeRun.maxDrawdownPct.toFixed(2)}%`, activeRun.maxDrawdownPct <= 15 ? 'text-[#CBD5E1]' : 'text-[#EF4444]'],
              ['Expectancy', `${activeRun.expectancyR >= 0 ? '+' : ''}${activeRun.expectancyR.toFixed(3)}R`, activeRun.expectancyR > 0 ? 'text-[#10B981]' : 'text-[#EF4444]'],
              ['Avg Reward:Risk', `${activeRun.avgRiskToReward.toFixed(2)} : 1`, 'text-[#CBD5E1]'],
              ['Sharpe Ratio', activeRun.sharpeRatio !== null ? activeRun.sharpeRatio.toFixed(2) : 'N/A', 'text-[#CBD5E1]'],
              ['Max Consec W / L', `${activeRun.maxConsecutiveWins} / ${activeRun.maxConsecutiveLosses}`, 'text-[#CBD5E1]'],
              ['OOS Trades', `${activeRun.oosTotalTrades}`, 'text-[#D4A843]'],
              ['OOS Win Rate', `${(activeRun.oosWinRate * 100).toFixed(1)}%`, 'text-[#D4A843]'],
              ['OOS Profit Factor', activeRun.oosProfitFactor.toFixed(2), activeRun.oosProfitFactor >= 1.25 ? 'text-[#10B981]' : 'text-[#D97706]'],
            ].map(([label, val, tone]) => (
              <div key={label} className="px-4 py-3">
                <div className="text-[11px] text-[#7A889B]">{label}</div>
                <div className={`text-sm font-semibold num mt-1 ${tone}`}>{val}</div>
              </div>
            ))}
          </div>

          {/* Equity Curve & Drawdown */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F1F5F9]">Equity Curve (Base = 100.0)</h3>
                <p className="text-[11px] text-[#7A889B]">
                  Net of {activeRun.spreadPips}p spread, {activeRun.slippagePips}p slippage & ${activeRun.commissionPerLot}/lot commission at {activeRun.riskPerTradePct}% risk/trade
                </p>
              </div>
              <div className="text-[11px] text-[#8B98AB]">
                Zero look-ahead: signal bar i → entry bar i+1 open · SL checked before TP
              </div>
            </div>
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activeRun.equityCurve}>
                  <defs>
                    <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D4A843" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#D4A843" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1B2330" strokeDasharray="3 3" />
                  <XAxis dataKey="tradeIndex" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} domain={['auto', 'auto']} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D1118',
                      border: '1px solid #263143',
                      fontSize: '12px',
                      color: '#E6ECF5',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="equity"
                    stroke="#D4A843"
                    strokeWidth={2}
                    fill="url(#eqGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Walk-Forward Folds + Performance by Market Regime */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
                3-Fold Walk-Forward Validation
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#7A889B] border-b border-[#1E2736]">
                    <th className="text-left px-4 py-2 font-medium">Fold</th>
                    <th className="text-left px-4 py-2 font-medium">Test Window</th>
                    <th className="text-right px-4 py-2 font-medium">Trades</th>
                    <th className="text-right px-4 py-2 font-medium">Win %</th>
                    <th className="text-right px-4 py-2 font-medium">PF</th>
                    <th className="text-right px-4 py-2 font-medium">Exp (R)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230] num">
                  {activeRun.walkForwardFolds.map((f) => (
                    <tr key={f.fold}>
                      <td className="px-4 py-2 text-[#E6ECF5]">F{f.fold}</td>
                      <td className="px-4 py-2 text-[#94A3B8] text-[11px]">{f.testRange}</td>
                      <td className="px-4 py-2 text-right">{f.testTrades}</td>
                      <td className="px-4 py-2 text-right">{(f.testWinRate * 100).toFixed(1)}%</td>
                      <td className="px-4 py-2 text-right">{f.testProfitFactor.toFixed(2)}</td>
                      <td
                        className={`px-4 py-2 text-right ${
                          f.testExpectancyR > 0 ? 'text-[#10B981]' : f.testExpectancyR < 0 ? 'text-[#EF4444]' : 'text-[#94A3B8]'
                        }`}
                      >
                        {f.testExpectancyR >= 0 ? `+${f.testExpectancyR.toFixed(2)}` : f.testExpectancyR.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
                Performance by Market Regime
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#7A889B] border-b border-[#1E2736]">
                    <th className="text-left px-4 py-2 font-medium">Regime</th>
                    <th className="text-right px-4 py-2 font-medium">Trades</th>
                    <th className="text-right px-4 py-2 font-medium">Win %</th>
                    <th className="text-right px-4 py-2 font-medium">Exp (R)</th>
                    <th className="text-right px-4 py-2 font-medium">Net R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230] num">
                  {Object.entries(activeRun.regimeBreakdown).map(([reg, stats]) => (
                    <tr key={reg}>
                      <td className="px-4 py-2 font-sans text-[#CBD5E1]">{reg.replace(/_/g, ' ')}</td>
                      <td className="px-4 py-2 text-right">{stats.trades}</td>
                      <td className="px-4 py-2 text-right">
                        {stats.trades ? `${(stats.winRate * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td
                        className={`px-4 py-2 text-right ${
                          stats.expectancyR > 0 ? 'text-[#10B981]' : stats.expectancyR < 0 ? 'text-[#EF4444]' : 'text-[#7A889B]'
                        }`}
                      >
                        {stats.trades ? `${stats.expectancyR >= 0 ? '+' : ''}${stats.expectancyR.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-4 py-2 text-right text-[#CBD5E1]">
                        {stats.trades ? `${stats.netR >= 0 ? '+' : ''}${stats.netR.toFixed(2)}R` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Trade Ledger */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
              Simulated Trade Ledger ({activeRun.tradesSample.length} most recent)
            </div>
            {activeRun.tradesSample.length === 0 ? (
              <div className="p-6 text-xs text-[#7A889B] text-center">
                No setups met this engine’s strict threshold during the historical window. Try a lower timeframe (15m / 1h) or another engine.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[340px]">
                <table className="w-full text-xs num">
                  <thead className="sticky top-0 bg-[#11161F]">
                    <tr className="text-[#7A889B] border-b border-[#1E2736] font-sans">
                      <th className="text-left px-3 py-2 font-medium">#</th>
                      <th className="text-left px-3 py-2 font-medium">Split</th>
                      <th className="text-left px-3 py-2 font-medium">Dir</th>
                      <th className="text-left px-3 py-2 font-medium">Entry Time</th>
                      <th className="text-right px-3 py-2 font-medium">Entry</th>
                      <th className="text-right px-3 py-2 font-medium">Exit</th>
                      <th className="text-left px-3 py-2 font-medium">Reason</th>
                      <th className="text-right px-3 py-2 font-medium">MFE/MAE</th>
                      <th className="text-right px-3 py-2 font-medium">Net R</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230]">
                    {activeRun.tradesSample.map((t) => (
                      <tr key={t.id} className="hover:bg-[#151B26]">
                        <td className="px-3 py-2 text-[#64748B]">{t.id}</td>
                        <td className="px-3 py-2 text-[11px] text-[#94A3B8]">
                          {t.split === 'OUT_OF_SAMPLE' ? 'OOS' : 'IS'}
                        </td>
                        <td className={`px-3 py-2 font-semibold ${t.direction === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                          {t.direction}
                        </td>
                        <td className="px-3 py-2 text-[#94A3B8] text-[11px]">
                          {t.entryTime.replace('T', ' ').slice(0, 16)}
                        </td>
                        <td className="px-3 py-2 text-right">{formatPrice(t.entryPrice, activeRun.symbol)}</td>
                        <td className="px-3 py-2 text-right">{formatPrice(t.exitPrice, activeRun.symbol)}</td>
                        <td className="px-3 py-2 text-[11px] text-[#CBD5E1]">{t.exitReason}</td>
                        <td className="px-3 py-2 text-right text-[11px] text-[#8B98AB]">
                          +{t.mfeR} / -{t.maeR}
                        </td>
                        <td className={`px-3 py-2 text-right font-semibold ${t.netR > 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                          {t.netR >= 0 ? `+${t.netR.toFixed(2)}R` : `${t.netR.toFixed(2)}R`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-12 text-center space-y-2">
          <p className="text-sm text-[#E6ECF5]">No persisted backtests yet</p>
          <p className="text-xs text-[#7A889B] max-w-md mx-auto">
            Configure an engine, instrument, and realistic transaction costs above, then click Run Backtest. No imaginary historical results are preloaded.
          </p>
        </div>
      )}

      {/* Saved Backtest History */}
      {history.length > 0 && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
            Persisted Backtest Runs ({history.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#7A889B] border-b border-[#1E2736]">
                  <th className="text-left px-4 py-2 font-medium">Run</th>
                  <th className="text-left px-4 py-2 font-medium">Engine</th>
                  <th className="text-left px-4 py-2 font-medium">Pair / TF</th>
                  <th className="text-right px-4 py-2 font-medium">Trades (OOS)</th>
                  <th className="text-right px-4 py-2 font-medium">Win %</th>
                  <th className="text-right px-4 py-2 font-medium">PF</th>
                  <th className="text-right px-4 py-2 font-medium">Max DD</th>
                  <th className="text-left px-4 py-2 font-medium">Gate</th>
                  <th className="text-right px-4 py-2 font-medium">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2230] num">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-[#151B26]">
                    <td className="px-4 py-2 text-[#7A889B]">#{h.id}</td>
                    <td className="px-4 py-2 font-sans text-[#E6ECF5]">{h.engineId}</td>
                    <td className="px-4 py-2">
                      {h.symbol} · {h.timeframe.toUpperCase()}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {h.totalTrades} ({h.oosTotalTrades})
                    </td>
                    <td className="px-4 py-2 text-right">{(h.winRate * 100).toFixed(1)}%</td>
                    <td className="px-4 py-2 text-right">{h.profitFactor.toFixed(2)}</td>
                    <td className="px-4 py-2 text-right">-{h.maxDrawdownPct.toFixed(1)}%</td>
                    <td className={`px-4 py-2 font-sans text-[11px] ${h.productionReady ? 'text-[#10B981]' : 'text-[#D97706]'}`}>
                      {h.productionReady ? 'Passed OOS' : 'Research only'}
                    </td>
                    <td className="px-4 py-2 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => setActiveRun(h)}
                        className="text-[#D4A843] hover:underline cursor-pointer"
                      >
                        Load
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
