import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Cpu,
  FlaskConical,
  Loader2,
  Play,
  Search,
  Terminal,
} from 'lucide-react';
import type {
  EngineStrategyProfile,
  PriceActionSpec,
  SmcConceptSpec,
  StrategyCurriculum,
} from '../shared/strategyKnowledge.ts';
import { TIMEFRAMES } from '../shared/instruments.ts';
import type { EngineId, QuantSnapshot, Timeframe } from '../shared/types.ts';
import { useAuth } from '../lib/authContext.tsx';
import { InstrumentPicker } from './InstrumentPicker.tsx';

interface KnowledgePayload {
  disclaimer: string;
  smcConcepts: SmcConceptSpec[];
  priceActionSpecs: PriceActionSpec[];
  trendIndicators: Array<{ name: string; formula: string; role: string; confirmation: string; falsePositive: string }>;
  srMethods: Array<{ type: string; definition: string; detectionRule: string; invalidation: string }>;
  breakoutRetestCriteria: Array<{ rule: number; name: string; criterion: string; failCondition: string }>;
  fibonacciRatios: Array<{ ratio: string; category: string; usage: string; mathRule: string }>;
  marketRegimes: Array<{ regime: string; label: string; condition: string; preferredAction: string; riskNote: string }>;
  curricula: StrategyCurriculum[];
  engineProfiles: Record<EngineId, EngineStrategyProfile>;
  labRuns: LabRunRow[];
}

interface LabRunRow {
  id: number;
  strategyId: string;
  engineId: string;
  symbol: string;
  timeframe: string;
  dataProvider: string;
  mappedSymbol: string;
  runType: string;
  passedGate: boolean;
  totalTrades: number;
  oosTrades: number;
  oosWinRate: number;
  oosProfitFactor: number;
  oosExpectancyR: number;
  maxDrawdownPct: number;
  summaryNote: string;
  createdAt: string;
}

type KnowledgeTab = 'smc' | 'ta' | 'academy' | 'engines';

function isSmcConceptActiveNow(id: string, quant: QuantSnapshot | null): string | null {
  if (!quant) return null;
  const smc = quant.smc;
  switch (id) {
    case 'swing_high':
      return quant.swings.filter((s) => s.type === 'HIGH').length > 0
        ? `${quant.swings.filter((s) => s.type === 'HIGH').length} confirmed`
        : null;
    case 'swing_low':
      return quant.swings.filter((s) => s.type === 'LOW').length > 0
        ? `${quant.swings.filter((s) => s.type === 'LOW').length} confirmed`
        : null;
    case 'higher_high':
    case 'higher_low':
      return quant.trend.structureSequence === 'HH/HL' ? 'Active (HH/HL)' : null;
    case 'lower_high':
    case 'lower_low':
      return quant.trend.structureSequence === 'LH/LL' ? 'Active (LH/LL)' : null;
    case 'bos':
      return smc.lastEvent.endsWith('BOS') ? smc.lastEvent.replace(/_/g, ' ') : null;
    case 'choch':
      return smc.lastEvent.endsWith('CHOCH') ? smc.lastEvent.replace(/_/g, ' ') : null;
    case 'liquidity_pools':
      return smc.liquidityPools.length ? `${smc.liquidityPools.length} mapped` : null;
    case 'equal_highs':
      return smc.equalHighs?.length ? `${smc.equalHighs.length} EQH` : null;
    case 'equal_lows':
      return smc.equalLows?.length ? `${smc.equalLows.length} EQL` : null;
    case 'bsl':
      return smc.liquidityPools.some((p) => p.type === 'BSL' && !p.swept)
        ? `${smc.liquidityPools.filter((p) => p.type === 'BSL' && !p.swept).length} resting`
        : null;
    case 'ssl':
      return smc.liquidityPools.some((p) => p.type === 'SSL' && !p.swept)
        ? `${smc.liquidityPools.filter((p) => p.type === 'SSL' && !p.swept).length} resting`
        : null;
    case 'liquidity_sweep':
      return smc.recentSweep.type !== 'NONE' ? smc.recentSweep.type.replace(/_/g, ' ') : null;
    case 'fvg':
      return smc.fairValueGaps.length ? `${smc.fairValueGaps.length} open` : null;
    case 'ifvg':
      return smc.inverseFairValueGaps?.length ? `${smc.inverseFairValueGaps.length} flipped` : null;
    case 'order_block':
      return smc.orderBlocks.length ? `${smc.orderBlocks.length} active` : null;
    case 'breaker_block':
      return smc.breakerBlocks?.length ? `${smc.breakerBlocks.length} active` : null;
    case 'mitigation_block':
      return smc.mitigationBlocks?.length ? `${smc.mitigationBlocks.length} active` : null;
    case 'displacement':
      return smc.displacement?.detected ? `${smc.displacement.direction} ${smc.displacement.bodyAtr}×ATR` : null;
    case 'premium_discount':
      return smc.premiumDiscount ? `${smc.premiumDiscount.zone} (${smc.premiumDiscount.pctInRange}%)` : null;
    case 'dealing_range':
      return smc.dealingRange ? `EQ ${smc.dealingRange.equilibrium}` : null;
    case 'inducement':
      return smc.inducement && smc.inducement.type !== 'NONE'
        ? `${smc.inducement.type}${smc.inducement.swept ? ' swept' : ''}`
        : null;
    default:
      return null;
  }
}

export function StrategyKnowledgeWorkspace({
  activeSymbol,
  quant,
}: {
  activeSymbol: string;
  quant: QuantSnapshot | null;
}) {
  const { authFetch } = useAuth();
  const [data, setData] = useState<KnowledgePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<KnowledgeTab>('smc');
  const [smcSearch, setSmcSearch] = useState('');
  const [smcCat, setSmcCat] = useState('ALL');
  const [expandedSmc, setExpandedSmc] = useState<string>('bos');

  const [selectedCurrId, setSelectedCurrId] = useState<string>('smc_liquidity_sweep');
  const [testSymbol, setTestSymbol] = useState(activeSymbol);
  const [testTf, setTestTf] = useState<Timeframe>('1h');
  const [runningOos, setRunningOos] = useState(false);
  const [oosMessage, setOosMessage] = useState<string | null>(null);
  const [runningUnitTests, setRunningUnitTests] = useState(false);
  const [unitTestOutput, setUnitTestOutput] = useState<{ passed: boolean; output: string } | null>(null);

  useEffect(() => {
    setTestSymbol(activeSymbol);
  }, [activeSymbol]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/strategies/knowledge');
      if (res.ok) {
        const d = (await res.json()) as KnowledgePayload;
        setData(d);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunLesson12Tests = async () => {
    setRunningUnitTests(true);
    try {
      const res = await fetch('/api/quant/run-tests', { method: 'POST' });
      const d = await res.json();
      setUnitTestOutput({ passed: Boolean(d.passed), output: d.output || d.error || 'No output' });
    } finally {
      setRunningUnitTests(false);
    }
  };

  const handleRunLesson13Oos = async (strategyId: string) => {
    setRunningOos(true);
    setOosMessage(null);
    try {
      const res = await authFetch('/api/strategies/test-oos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategyId,
          symbol: testSymbol,
          timeframe: testTf,
          provider: 'auto',
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setOosMessage(`Error: ${d.error || 'OOS test failed.'}`);
        return;
      }
      const bt = d.backtest;
      setOosMessage(
        `Recorded immutable OOS Run #${d.labRun?.id ?? '—'} on ${testSymbol} ${testTf.toUpperCase()}: ${bt.oosTotalTrades} OOS trades · WR ${(bt.oosWinRate * 100).toFixed(1)}% · PF ${bt.oosProfitFactor} · Expectancy ${bt.oosExpectancyR}R · Gate: ${bt.productionReady ? 'PASSED' : 'NOT READY'}.`
      );
      void load();
    } catch (err) {
      setOosMessage(`Network error: ${(err as Error).message}`);
    } finally {
      setRunningOos(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-12 text-center text-xs text-[#7A889B]">
        Loading permanent Strategy Knowledge System &amp; 15-lesson curricula...
      </div>
    );
  }

  const smcCategories = ['ALL', ...Array.from(new Set(data.smcConcepts.map((c) => c.category)))];
  const filteredSmc = data.smcConcepts.filter((c) => {
    if (smcCat !== 'ALL' && c.category !== smcCat) return false;
    if (smcSearch.trim()) {
      const q = smcSearch.trim().toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.shortCode.toLowerCase().includes(q) ||
        c.definition.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeCurriculum =
    data.curricula.find((c) => c.id === selectedCurrId) ?? data.curricula[0];

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC] flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#D4A843]" />
            Strategy Knowledge System &amp; 15-Lesson Academy
          </h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            23 Smart Money Concepts · Technical analysis &amp; 8 market regimes · Six 15-lesson operational curricula with live Lessons 12–15 validation
          </p>
        </div>
      </div>

      {/* Mandatory Educational Disclaimer Banner */}
      <div className="px-4 py-3 bg-[#151820] border border-[#D4A843]/35 rounded-lg text-xs text-[#E2E8F0] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#D4A843] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <span className="font-semibold text-[#D4A843]">Educational Disclosure: </span>
          {data.disclaimer}
        </p>
      </div>

      {/* 4 Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#11161F] border border-[#212A38] rounded-lg text-xs">
        {[
          { id: 'smc' as const, label: `23 SMC Concepts (${data.smcConcepts.length})` },
          { id: 'ta' as const, label: 'Price Action, TA & 8 Regimes' },
          { id: 'academy' as const, label: '15-Lesson Academy & OOS Lab' },
          { id: 'engines' as const, label: 'Engine Methodology & Disclosures' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === t.id
                ? 'bg-[#1D2635] text-[#D4A843]'
                : 'text-[#8B98AB] hover:text-[#F1F5F9]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: ALL 23 SMART MONEY CONCEPTS */}
      {tab === 'smc' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={smcSearch}
                onChange={(e) => setSmcSearch(e.target.value)}
                placeholder="Filter 23 SMC concepts..."
                className="bg-[#11161F] border border-[#212A38] rounded pl-8 pr-3 py-1.5 text-[#E6ECF5] w-60"
              />
            </div>
            <div className="flex flex-wrap gap-1 bg-[#11161F] border border-[#212A38] rounded p-0.5">
              {smcCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSmcCat(cat)}
                  className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                    smcCat === cat ? 'bg-[#1D2635] text-[#F8FAFC]' : 'text-[#7A889B] hover:text-[#CBD5E1]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            {quant && (
              <span className="text-[11px] text-[#7A889B] num">
                Live overlay status linked to {activeSymbol} snapshot
              </span>
            )}
          </div>

          <div className="space-y-2">
            {filteredSmc.map((c, idx) => {
              const liveStatus = isSmcConceptActiveNow(c.id, quant);
              const isOpen = expandedSmc === c.id;
              return (
                <div key={c.id} className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setExpandedSmc(isOpen ? '' : c.id)}
                    className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[#151C28] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="num text-[11px] text-[#64748B] w-6">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="num text-[11px] font-semibold text-[#D4A843] w-14">
                        {c.shortCode}
                      </span>
                      <span className="text-xs font-semibold text-[#F1F5F9]">{c.name}</span>
                      <span className="text-[11px] text-[#64748B] hidden sm:inline">· {c.category}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] num">
                      {liveStatus ? (
                        <span className="text-[#10B981]">LIVE: {liveStatus}</span>
                      ) : (
                        <span className="text-[#556377]">Inactive on chart</span>
                      )}
                      <span className="text-[#7A889B]">{isOpen ? '−' : '+'}</span>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-[#1E2736] divide-y divide-[#18202D] text-xs bg-[#0E131B]">
                      {[
                        ['1. Definition', c.definition],
                        ['2. Mathematical / Algorithmic Rule', c.mathRule],
                        ['3. Required Market Conditions', c.requiredConditions],
                        ['4. Confirmation Conditions', c.confirmationConditions],
                        ['5. Invalidating Conditions', c.invalidatingConditions],
                        ['6. Common False Positives', c.commonFalsePositives],
                        ['7. Entry Implications', c.entryImplications],
                        ['8. Stop-Loss Considerations', c.stopLossConsiderations],
                        ['9. Historical Testing Procedure', c.historicalTestingProcedure],
                      ].map(([k, v]) => (
                        <div key={k} className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-1 md:gap-4 px-5 py-2.5">
                          <div className="text-[#7A889B] font-medium">{k}</div>
                          <div className="text-[#CBD5E1] leading-relaxed">{v}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: PRICE ACTION, TREND, S&R, BREAKOUT/RETEST, FIBONACCI, 8 REGIMES */}
      {tab === 'ta' && (
        <div className="space-y-6">
          {/* 8 Market Regimes */}
          <section className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F1F5F9]">8-Class Market Regime Taxonomy</span>
              {quant?.detailedRegime && (
                <span className="num text-[#D4A843]">
                  Current {activeSymbol}: {quant.detailedRegime.replace(/_/g, ' ')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-x divide-[#1C2432] text-xs">
              {data.marketRegimes.map((r) => {
                const isCurrent = quant?.detailedRegime === r.regime;
                return (
                  <div key={r.regime} className={`p-4 space-y-1.5 ${isCurrent ? 'bg-[#17202E]' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F1F5F9]">{r.label}</span>
                      {isCurrent && <span className="text-[10px] num text-[#D4A843]">ACTIVE</span>}
                    </div>
                    <p className="text-[11px] num text-[#94A3B8]">{r.condition}</p>
                    <p className="text-[11px] text-[#CBD5E1]">{r.preferredAction}</p>
                    <p className="text-[10px] text-[#7A889B]">{r.riskNote}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 11 Price Action Patterns */}
          <section className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
              Price Action Patterns ({data.priceActionSpecs.length}) — Always Evaluated in Market Context
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#7A889B] border-b border-[#1E2736]">
                    <th className="text-left px-4 py-2.5 font-medium">Pattern</th>
                    <th className="text-left px-4 py-2.5 font-medium">Bias</th>
                    <th className="text-left px-4 py-2.5 font-medium">Mathematical Rule</th>
                    <th className="text-left px-4 py-2.5 font-medium">Required Context</th>
                    <th className="text-left px-4 py-2.5 font-medium">Invalidation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230]">
                  {data.priceActionSpecs.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-medium text-[#F1F5F9] whitespace-nowrap">{p.name}</td>
                      <td
                        className={`px-4 py-2.5 num text-[11px] whitespace-nowrap ${
                          p.bias === 'BULLISH'
                            ? 'text-[#10B981]'
                            : p.bias === 'BEARISH'
                            ? 'text-[#EF4444]'
                            : 'text-[#D4A843]'
                        }`}
                      >
                        {p.bias}
                      </td>
                      <td className="px-4 py-2.5 text-[#CBD5E1] text-[11px]">{p.mathRule}</td>
                      <td className="px-4 py-2.5 text-[#94A3B8] text-[11px]">{p.contextRequirement}</td>
                      <td className="px-4 py-2.5 text-[#7A889B] text-[11px]">{p.invalidation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 8 Breakout & Retest Mandatory Rules */}
          <section className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
              Breakout &amp; Retest Qualification ({data.breakoutRetestCriteria.length} Mandatory Rules)
            </div>
            <div className="divide-y divide-[#1A2230] text-xs">
              {data.breakoutRetestCriteria.map((b) => (
                <div key={b.rule} className="grid grid-cols-1 md:grid-cols-[200px_1fr_1fr] gap-2 px-5 py-2.5">
                  <div className="font-semibold text-[#F1F5F9]">
                    <span className="num text-[#D4A843] mr-2">0{b.rule}</span>
                    {b.name}
                  </div>
                  <div className="text-[#CBD5E1] text-[11px]">{b.criterion}</div>
                  <div className="text-[#94A3B8] text-[11px]">Fail: {b.failCondition}</div>
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Trend Indicators */}
            <section className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
                Trend &amp; Momentum Indicators ({data.trendIndicators.length})
              </div>
              <div className="divide-y divide-[#1A2230] text-xs">
                {data.trendIndicators.map((ind) => (
                  <div key={ind.name} className="px-4 py-3 space-y-1">
                    <div className="font-semibold text-[#F1F5F9]">{ind.name}</div>
                    <div className="text-[11px] num text-[#D4A843]">{ind.formula}</div>
                    <div className="text-[11px] text-[#CBD5E1]">{ind.role} — {ind.confirmation}</div>
                    <div className="text-[10px] text-[#7A889B]">False positive risk: {ind.falsePositive}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* Support & Resistance + Fibonacci */}
            <div className="space-y-6">
              <section className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
                <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
                  Support &amp; Resistance Methods ({data.srMethods.length})
                </div>
                <div className="divide-y divide-[#1A2230] text-xs">
                  {data.srMethods.map((sr) => (
                    <div key={sr.type} className="px-4 py-2.5 space-y-0.5">
                      <div className="font-semibold text-[#F1F5F9]">{sr.type}</div>
                      <div className="text-[11px] text-[#CBD5E1]">{sr.definition}</div>
                      <div className="text-[10px] text-[#7A889B]">{sr.detectionRule}</div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
                <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
                  Fibonacci Retracement &amp; Extension Levels ({data.fibonacciRatios.length})
                </div>
                <div className="divide-y divide-[#1A2230] text-xs">
                  {data.fibonacciRatios.map((f) => (
                    <div key={f.ratio} className="px-4 py-2.5 flex items-start justify-between gap-3">
                      <div className="num font-semibold text-[#D4A843] w-16 shrink-0">{f.ratio}</div>
                      <div className="flex-1 text-[11px] text-[#CBD5E1]">
                        <span className="text-[#94A3B8] mr-1">[{f.category}]</span>
                        {f.usage}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: 15-LESSON ACADEMY & INTERACTIVE LESSONS 12-15 LAB */}
      {tab === 'academy' && activeCurriculum && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.curricula.map((c) => {
              const active = c.id === activeCurriculum.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCurrId(c.id)}
                  className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#17202E] border-[#D4A843]/60'
                      : 'bg-[#11161F] border-[#212A38] hover:bg-[#151C28]'
                  }`}
                >
                  <div className="text-[10px] num text-[#D4A843] uppercase">{c.primaryEngineName}</div>
                  <div className="text-xs font-semibold text-[#F8FAFC] mt-1">{c.name}</div>
                  <div className="text-[11px] text-[#7A889B] mt-1">
                    {c.methodologyCategory} · 15 lessons
                  </div>
                </button>
              );
            })}
          </div>

          {/* Live Lesson 12 & 13 Execution Bar */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#D4A843]" />
                  Interactive Operational Validation (Lessons 12–15): {activeCurriculum.name}
                </h3>
                <p className="text-xs text-[#8B98AB] mt-0.5">
                  Run real automated quantitative unit tests (Lesson 12) or strictly causal Out-of-Sample walk-forward testing (Lesson 13 → immutably recorded in PostgreSQL for Lessons 14–15)
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRunLesson12Tests()}
                disabled={runningUnitTests}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#18202D] hover:bg-[#222E40] text-[#E6ECF5] border border-[#2D3A4F] rounded cursor-pointer whitespace-nowrap"
              >
                {runningUnitTests ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Terminal className="w-3.5 h-3.5" />}
                Run Lesson 12 Unit Tests (23)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[240px_180px_auto] gap-3 items-end text-xs pt-2 border-t border-[#1E2736]">
              <div>
                <label className="block text-[#8B98AB] mb-1">Test Instrument</label>
                <InstrumentPicker value={testSymbol} onChange={(s) => setTestSymbol(s)} compact />
              </div>
              <div>
                <label className="block text-[#8B98AB] mb-1">Timeframe</label>
                <select
                  value={testTf}
                  onChange={(e) => setTestTf(e.target.value as Timeframe)}
                  className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 text-[#E6ECF5]"
                >
                  {TIMEFRAMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.short} — {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void handleRunLesson13Oos(activeCurriculum.id)}
                disabled={runningOos}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D4A843] hover:bg-[#E1B95A] disabled:opacity-50 text-[#0A0D12] rounded cursor-pointer whitespace-nowrap"
              >
                {runningOos ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                {runningOos ? 'Running OOS Backtest...' : 'Run Lesson 13 Live OOS Test'}
              </button>
            </div>

            {oosMessage && (
              <div className="px-3.5 py-2.5 bg-[#0B0F15] border border-[#2A3649] rounded text-xs text-[#CBD5E1] num">
                {oosMessage}
              </div>
            )}

            {unitTestOutput && (
              <div className="bg-[#090C11] border border-[#232F42] rounded p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {unitTestOutput.passed ? (
                    <span key="ut-pass" className="inline-flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                      <span className="text-[#10B981]">Automated Quant Unit Tests PASSED</span>
                    </span>
                  ) : (
                    <span key="ut-fail" className="inline-flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#EF4444]" />
                      <span className="text-[#EF4444]">Unit Test Failure Detected</span>
                    </span>
                  )}
                </div>
                <pre className="text-[11px] num text-[#94A3B8] max-h-44 overflow-auto whitespace-pre-wrap">
                  {unitTestOutput.output}
                </pre>
              </div>
            )}
          </div>

          {/* Full 15-Lesson Curriculum */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-[#F8FAFC]">{activeCurriculum.name} — 15 Operational Lessons</h4>
                <p className="text-[11px] text-[#7A889B] mt-0.5">
                  Preferred TFs: <span className="num text-[#CBD5E1]">{activeCurriculum.preferredTimeframes.map((t) => t.toUpperCase()).join(' · ')}</span> ·{' '}
                  {activeCurriculum.publicMethodologyNote}
                </p>
              </div>
            </div>
            <div className="divide-y divide-[#1A2230] text-xs">
              {activeCurriculum.lessons.map((lesson) => (
                <div
                  key={lesson.lessonNumber}
                  className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-1 md:gap-4 px-5 py-3"
                >
                  <div className="font-medium text-[#F1F5F9]">
                    <span className="num text-[#D4A843] mr-2">
                      L{String(lesson.lessonNumber).padStart(2, '0')}
                    </span>
                    {lesson.title}
                  </div>
                  <div className="text-[#CBD5E1] leading-relaxed">{lesson.content}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Lessons 14-15 Persisted Immutable Lab Runs Ledger */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E2736] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F1F5F9]">
                Lessons 14–15 Verified Strategy Lab Ledger ({data.labRuns.length} immutable runs)
              </span>
              <span className="text-[11px] text-[#7A889B]">Losing runs are permanently preserved</span>
            </div>
            {data.labRuns.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7A889B]">
                No OOS lab runs recorded yet. Click &ldquo;Run Lesson 13 Live OOS Test&rdquo; above to record your first audited run.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-3 py-2.5 font-medium">Run</th>
                      <th className="text-left px-3 py-2.5 font-medium">Strategy / Engine</th>
                      <th className="text-left px-3 py-2.5 font-medium">Asset / TF</th>
                      <th className="text-right px-3 py-2.5 font-medium">OOS Trades</th>
                      <th className="text-right px-3 py-2.5 font-medium">OOS Win %</th>
                      <th className="text-right px-3 py-2.5 font-medium">OOS PF</th>
                      <th className="text-right px-3 py-2.5 font-medium">OOS Exp (R)</th>
                      <th className="text-right px-3 py-2.5 font-medium">Max DD</th>
                      <th className="text-left px-3 py-2.5 font-medium">Gate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230] num">
                    {data.labRuns.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2.5 text-[#64748B]">#{r.id}</td>
                        <td className="px-3 py-2.5 font-sans text-[#E6ECF5]">
                          {r.strategyId.replace(/_/g, ' ')}
                        </td>
                        <td className="px-3 py-2.5 text-[#CBD5E1]">
                          {r.symbol} · {r.timeframe.toUpperCase()}
                        </td>
                        <td className="px-3 py-2.5 text-right">{r.oosTrades}</td>
                        <td className="px-3 py-2.5 text-right">{(r.oosWinRate * 100).toFixed(1)}%</td>
                        <td className="px-3 py-2.5 text-right">{r.oosProfitFactor.toFixed(2)}</td>
                        <td className={`px-3 py-2.5 text-right ${r.oosExpectancyR >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                          {r.oosExpectancyR >= 0 ? '+' : ''}{r.oosExpectancyR.toFixed(3)}R
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#EF4444]">
                          {r.maxDrawdownPct.toFixed(1)}%
                        </td>
                        <td className={`px-3 py-2.5 font-semibold ${r.passedGate ? 'text-[#10B981]' : 'text-[#F59E0B]'}`}>
                          {r.passedGate ? 'PASSED' : 'NOT READY'}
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

      {/* TAB 4: INDEPENDENT ENGINE PROFILES & PUBLIC METHODOLOGY DISCLOSURES */}
      {tab === 'engines' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(Object.values(data.engineProfiles) as EngineStrategyProfile[]).map((p) => (
            <div key={p.engineId} className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-[#D4A843]" />
                    {p.engineName}
                  </h3>
                  <div className="text-[11px] num text-[#7A889B] mt-0.5">
                    Strategy ID: {p.primaryStrategyId} · TFs: {p.preferredTimeframes.map((t) => t.toUpperCase()).join(', ')}
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-t border-[#1E2736] pt-3">
                <div>
                  <div className="text-[11px] font-medium text-[#7A889B]">Market Filters</div>
                  <ul className="list-disc pl-4 text-[#CBD5E1] space-y-0.5 mt-1">
                    {p.marketFilters.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-[#7A889B]">Entry Conditions</div>
                  <ul className="list-disc pl-4 text-[#CBD5E1] space-y-0.5 mt-1">
                    {p.entryConditions.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-[#7A889B]">Exits &amp; Invalidation</div>
                  <div className="text-[#94A3B8] mt-1">
                    Exits: {p.exitConditions.join(' · ')}
                  </div>
                  <div className="text-[#94A3B8] mt-0.5">
                    Invalidation: {p.invalidationRules.join(' · ')}
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-[#1E2736] text-[11px] text-[#94A3B8] leading-relaxed">
                <span className="text-[#D4A843] font-medium">Public Methodology Disclosure: </span>
                {p.publicMethodologyDisclosure}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
