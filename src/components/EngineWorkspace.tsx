import { formatPrice } from '../shared/instruments.ts';
import {
  engineDirectionToResearchLabel,
  type ConsensusAnalysis,
  type EngineId,
  type MarketDataResponse,
  type QuantSnapshot,
  type StructuredSignal,
} from '../shared/types.ts';
import { CandlestickChart } from './CandlestickChart.tsx';
import { directionTone, SignalCard } from './SignalCard.tsx';

export type ActiveEngineTab = 'consensus' | EngineId;

interface Props {
  activeTab: ActiveEngineTab;
  onSelectTab: (tab: ActiveEngineTab) => void;
  market: MarketDataResponse | null;
  quant: QuantSnapshot | null;
  consensus: ConsensusAnalysis | null;
  onSendToRiskDesk: (sig: StructuredSignal) => void;
  onOpenVision: (engineId: EngineId | 'all_six') => void;
  onOpenBacktest: (engineId: EngineId) => void;
}

const TABS: Array<{ id: ActiveEngineTab; label: string; short: string }> = [
  { id: 'consensus', label: '07. TradeMaster Consensus', short: 'Consensus' },
  { id: 'minute_fx', label: '01. Minute FX', short: 'Minute FX' },
  { id: 'signals_trading', label: '02. SignalsTrading', short: 'SignalsTrading' },
  { id: 'gold_hunterz', label: '03. GoldHunterZ', short: 'GoldHunterZ' },
  { id: 'chart_views', label: '04. ChartViews', short: 'ChartViews' },
  { id: 'trenaly', label: '05. Trenaly', short: 'Trenaly' },
  { id: 'trade_eyes', label: '06. Trade Eyes', short: 'Trade Eyes' },
];

export function EngineWorkspace({
  activeTab,
  onSelectTab,
  market,
  quant,
  consensus,
  onSendToRiskDesk,
  onOpenVision,
  onOpenBacktest,
}: Props) {
  if (!consensus || !market || !quant) {
    return (
      <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-10 text-center">
        <p className="text-sm text-[#CBD5E1]">No live analysis loaded yet.</p>
        <p className="text-xs text-[#7A889B] mt-1">
          Select an instrument and click Run Analysis in the top bar to evaluate all seven engines on real OHLC data.
        </p>
      </div>
    );
  }

  const activeSignal: StructuredSignal =
    activeTab === 'consensus'
      ? consensus.signal
      : consensus.engines.find((e) => e.engineId === activeTab) ?? consensus.signal;

  const sym = market.meta.symbol;

  return (
    <div className="space-y-6">
      {/* Segmented engine selector */}
      <div className="flex items-center gap-1 p-1 bg-[#11161F] border border-[#212A38] rounded-lg overflow-x-auto">
        {TABS.map((t) => {
          const isAct = activeTab === t.id;
          const sig =
            t.id === 'consensus'
              ? consensus.signal
              : consensus.engines.find((e) => e.engineId === t.id);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer ${
                isAct
                  ? 'bg-[#1D2533] text-[#F8FAFC]'
                  : 'text-[#8B98AB] hover:text-[#E2E8F0]'
              }`}
            >
              <span>{t.short}</span>
              {sig && (
                <span
                  className={`num text-[11px] ${
                    sig.executionStatus === 'ERROR'
                      ? 'text-[#EF4444]'
                      : directionTone(t.id === 'consensus' ? sig.direction : engineDirectionToResearchLabel(sig.direction))
                  }`}
                >
                  {sig.executionStatus === 'ERROR'
                    ? 'ERR'
                    : t.id === 'consensus'
                    ? sig.direction
                    : sig.direction === 'BUY'
                    ? 'BULLISH'
                    : sig.direction === 'SELL'
                    ? 'BEARISH'
                    : 'WAIT'}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Action header strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1E2736]">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC]">
            {TABS.find((t) => t.id === activeTab)?.label}
          </h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            {activeSignal.asset} · {activeSignal.timeframeLabel} · {activeSignal.methodology}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenVision(activeTab === 'consensus' ? 'all_six' : activeTab)}
            className="px-3 py-1.5 text-xs font-medium text-[#E2E8F0] bg-[#161C27] hover:bg-[#1E2736] border border-[#2A3548] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Analyze Screenshot Here
          </button>
          {activeTab !== 'consensus' && (
            <button
              type="button"
              onClick={() => onOpenBacktest(activeTab)}
              className="px-3 py-1.5 text-xs font-medium text-[#D4A843] bg-[#161C27] hover:bg-[#1E2736] border border-[#2A3548] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Backtest This Engine
            </button>
          )}
        </div>
      </div>

      {/* Research-only banner for individual engines */}
      {activeTab !== 'consensus' && (
        <div className="px-4 py-3 rounded-lg border border-[#D4A843]/40 bg-[#17140E] text-xs text-[#FDE68A]">
          Individual engine opinions are research only. Follow only the central TradeMaster Consensus verdict.
        </div>
      )}

      {/* Interactive price chart anchored to this engine's levels */}
      <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
        <CandlestickChart
          symbol={sym}
          candles={market.candles}
          quant={quant}
          activeSignal={activeSignal}
          height={340}
        />
      </div>

      {/* ENGINE-SPECIFIC ANALYTICAL EVIDENCE */}
      {activeTab === 'consensus' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Agreement & Kish N_eff */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2736]">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                Directional Agreement & Independence Adjustment
              </h3>
              <p className="text-xs text-[#7A889B] mt-0.5">
                Adjusts raw engine votes for methodology overlap via Kish effective sample size
              </p>
            </div>
            <div className="grid grid-cols-4 divide-x divide-[#1E2736] border-b border-[#1E2736]">
              <div className="px-4 py-3">
                <div className="text-[11px] text-[#7A889B]">BUY Votes</div>
                <div className="text-lg font-semibold num text-[#10B981] mt-0.5">
                  {consensus.agreement.buyCount}/6
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-[#7A889B]">SELL Votes</div>
                <div className="text-lg font-semibold num text-[#EF4444] mt-0.5">
                  {consensus.agreement.sellCount}/6
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-[#7A889B]">WAIT Votes</div>
                <div className="text-lg font-semibold num text-[#D97706] mt-0.5">
                  {consensus.agreement.waitCount}/6
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-[#7A889B]">Effective N</div>
                <div className="text-lg font-semibold num text-[#D4A843] mt-0.5">
                  {consensus.agreement.effectiveIndependentEngines.toFixed(2)}
                </div>
              </div>
            </div>
            <div className="px-5 py-4 space-y-2.5 text-xs text-[#CBD5E1] leading-relaxed">
              <p>{consensus.agreement.correlationNote}</p>
              <p className="text-[#94A3B8]">
                Entry dispersion:{' '}
                <span className="num text-[#E2E8F0]">
                  {consensus.dispersion.entrySpreadAbs !== null
                    ? `${consensus.dispersion.entrySpreadAbs} (${consensus.dispersion.entrySpreadAtr}× ATR)`
                    : 'N/A (< 2 agreeing directional engines)'}
                </span>{' '}
                · Stop-loss quality:{' '}
                <span className="num text-[#E2E8F0]">{consensus.dispersion.stopLossQuality}</span>
              </p>
              <p className="text-[#94A3B8]">{consensus.dispersion.tpFeasibilityNote}</p>
              <p className="text-[#94A3B8]">{consensus.historicalWeightingNote}</p>
            </div>
          </div>

          {/* 6x6 Strategy Correlation Matrix */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2736]">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Strategy Correlation Matrix (ρ)</h3>
              <p className="text-xs text-[#7A889B] mt-0.5">
                Higher pairwise ρ reduces marginal independent vote weight in consensus
              </p>
            </div>
            <div className="overflow-x-auto p-4">
              <table className="w-full text-[11px] num">
                <thead>
                  <tr className="text-[#7A889B]">
                    <th className="text-left py-1.5 pr-2 font-sans font-medium">Engine</th>
                    {consensus.correlationMatrix.labels.map((l) => (
                      <th key={l} className="text-right py-1.5 px-1.5 font-sans font-medium">
                        {l.slice(0, 6)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230]">
                  {consensus.correlationMatrix.labels.map((rowLabel, rIdx) => (
                    <tr key={rowLabel}>
                      <td className="py-2 pr-2 text-[#CBD5E1] font-sans whitespace-nowrap">{rowLabel}</td>
                      {consensus.correlationMatrix.values[rIdx].map((val, cIdx) => (
                        <td
                          key={cIdx}
                          className={`py-2 px-1.5 text-right ${
                            rIdx === cIdx
                              ? 'text-[#64748B]'
                              : val >= 0.6
                              ? 'text-[#D4A843] font-semibold'
                              : 'text-[#94A3B8]'
                          }`}
                        >
                          {val.toFixed(2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Side-by-side 6 Engine Vote Table */}
          <div className="lg:col-span-2 space-y-3">
            <div className="px-4 py-3 rounded-lg border border-[#D4A843]/40 bg-[#17140E] text-xs text-[#FDE68A]">
              Individual engine opinions are research only. Follow only the central TradeMaster Consensus verdict.
            </div>
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1E2736]">
                <h3 className="text-sm font-semibold text-[#F1F5F9]">All Six Engine Votes (Research Only)</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-4 py-2.5 font-medium">Engine</th>
                      <th className="text-left px-4 py-2.5 font-medium">Research Bias</th>
                      <th className="text-right px-4 py-2.5 font-medium">Score</th>
                      <th className="text-right px-4 py-2.5 font-medium">Entry (hypothetical)</th>
                      <th className="text-right px-4 py-2.5 font-medium">Stop Loss (hypothetical)</th>
                      <th className="text-right px-4 py-2.5 font-medium">TP1 (hypothetical)</th>
                      <th className="text-right px-4 py-2.5 font-medium">Cal. Prob</th>
                      <th className="text-right px-4 py-2.5 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230]">
                    {consensus.engines.map((e) => {
                      const researchLabel =
                        e.direction === 'WAIT'
                          ? 'WAIT — NOT AN ENTRY'
                          : engineDirectionToResearchLabel(e.direction);
                      const isWait = e.direction === 'WAIT';
                      return (
                        <tr key={e.engineId} className="hover:bg-[#151B26] transition-colors">
                          <td className="px-4 py-2.5 text-[#E6ECF5] font-medium whitespace-nowrap">
                            {e.engineName}
                          </td>
                          <td className={`px-4 py-2.5 num font-semibold whitespace-nowrap ${directionTone(researchLabel)}`}>
                            {researchLabel}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#CBD5E1]">
                            {e.signalStrengthScore > 0 ? `+${e.signalStrengthScore}` : e.signalStrengthScore}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#E2E8F0] whitespace-nowrap">
                            {isWait || e.entryPrice === null ? '—' : `${formatPrice(e.entryPrice, sym)} (hypothetical)`}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#EF4444] whitespace-nowrap">
                            {isWait || e.stopLoss === null ? '—' : `${formatPrice(e.stopLoss, sym)} (hypothetical)`}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#10B981] whitespace-nowrap">
                            {isWait || e.takeProfit1 === null ? '—' : `${formatPrice(e.takeProfit1, sym)} (hypothetical)`}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#94A3B8]">
                            {e.directionalProbability !== null ? `${e.directionalProbability}%` : 'Uncal.'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => onSelectTab(e.engineId as EngineId)}
                              className="text-xs text-[#D4A843] hover:underline whitespace-nowrap cursor-pointer"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'minute_fx' && activeSignal.keyChecklist && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E2736]">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Minute FX Execution Diagnostics</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#1E2736]">
            {activeSignal.keyChecklist.map((item) => (
              <div key={item.label} className="px-4 py-3.5">
                <div className="text-[11px] text-[#7A889B]">{item.label}</div>
                <div
                  className={`text-xs font-semibold num mt-1 ${
                    item.status === 'bullish'
                      ? 'text-[#10B981]'
                      : item.status === 'bearish'
                      ? 'text-[#EF4444]'
                      : item.status === 'warning'
                      ? 'text-[#D97706]'
                      : 'text-[#E6ECF5]'
                  }`}
                >
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'signals_trading' && activeSignal.twelveFactors && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">12-Factor Quantitative Scorecard</h3>
              <p className="text-xs text-[#7A889B] mt-0.5">
                Every factor carries a transparent formula, measurable value, vote, and weighted contribution
              </p>
            </div>
            <div className="text-xs num text-[#CBD5E1]">
              Combined weighted score:{' '}
              <span className={directionTone(activeSignal.direction)}>
                {activeSignal.signalStrengthScore > 0
                  ? `+${activeSignal.signalStrengthScore}`
                  : activeSignal.signalStrengthScore}{' '}
                / 100
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#7A889B] border-b border-[#1E2736]">
                  <th className="text-left px-4 py-2.5 font-medium">#</th>
                  <th className="text-left px-4 py-2.5 font-medium">Factor</th>
                  <th className="text-left px-4 py-2.5 font-medium">Measured Value</th>
                  <th className="text-left px-4 py-2.5 font-medium">Threshold Rule</th>
                  <th className="text-left px-4 py-2.5 font-medium">Vote</th>
                  <th className="text-right px-4 py-2.5 font-medium">Score</th>
                  <th className="text-right px-4 py-2.5 font-medium">Wt.</th>
                  <th className="text-right px-4 py-2.5 font-medium">Contrib.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2230]">
                {activeSignal.twelveFactors.map((f) => (
                  <tr key={f.index} className="hover:bg-[#151B26]">
                    <td className="px-4 py-2.5 num text-[#64748B]">{String(f.index).padStart(2, '0')}</td>
                    <td className="px-4 py-2.5 text-[#E6ECF5] font-medium whitespace-nowrap">
                      <div>{f.name}</div>
                      <div className="text-[11px] text-[#7A889B] font-normal">{f.evidence}</div>
                    </td>
                    <td className="px-4 py-2.5 num text-[#CBD5E1]">{f.rawValue}</td>
                    <td className="px-4 py-2.5 text-[#8B98AB]">{f.thresholdRule}</td>
                    <td className={`px-4 py-2.5 num font-semibold ${directionTone(f.vote)}`}>{f.vote}</td>
                    <td className="px-4 py-2.5 num text-right text-[#CBD5E1]">
                      {f.score > 0 ? `+${f.score.toFixed(2)}` : f.score.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 num text-right text-[#7A889B]">{f.weight.toFixed(1)}</td>
                    <td className={`px-4 py-2.5 num text-right ${directionTone(f.vote)}`}>
                      {f.weightedContribution > 0
                        ? `+${f.weightedContribution.toFixed(2)}`
                        : f.weightedContribution.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'gold_hunterz' && activeSignal.sessionContext && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Session & Macro Risk Context</h3>
            <div className="divide-y divide-[#1A2230] text-xs">
              <div className="py-2 flex justify-between gap-4">
                <span className="text-[#7A889B]">Active Window</span>
                <span className="text-[#E6ECF5] text-right">{activeSignal.sessionContext.activeSession}</span>
              </div>
              <div className="py-2 flex justify-between gap-4">
                <span className="text-[#7A889B]">UTC Hour</span>
                <span className="num text-[#E6ECF5]">{String(activeSignal.sessionContext.utcHour).padStart(2, '0')}:00 UTC</span>
              </div>
              <div className="py-2 flex justify-between gap-4">
                <span className="text-[#7A889B]">Liquidity Expectation</span>
                <span className="num text-[#D4A843]">{activeSignal.sessionContext.liquidityExpectation}</span>
              </div>
              <div className="py-2">
                <div className="text-[#7A889B] mb-1">News-Event Risk Disclosure</div>
                <p className="text-[#CBD5E1] leading-relaxed">{activeSignal.sessionContext.newsRiskNote}</p>
              </div>
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Gold SMC Zones (Live OHLC)</h3>
            <div className="divide-y divide-[#1A2230] text-xs">
              <div className="py-2 flex justify-between">
                <span className="text-[#7A889B]">Latest BOS / CHoCH</span>
                <span className="num text-[#E6ECF5]">{quant.smc.lastEvent.replace(/_/g, ' ')}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-[#7A889B]">Recent Sweep</span>
                <span className="num text-[#D4A843]">{quant.smc.recentSweep.type.replace(/_/g, ' ')}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-[#7A889B]">Unmitigated Order Blocks</span>
                <span className="num text-[#E6ECF5]">{quant.smc.orderBlocks.length}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-[#7A889B]">Unmitigated Fair Value Gaps</span>
                <span className="num text-[#E6ECF5]">{quant.smc.fairValueGaps.length}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-[#7A889B]">50-Bar Dealing Range</span>
                <span className="num text-[#E6ECF5]">
                  {quant.smc.premiumDiscount
                    ? `${quant.smc.premiumDiscount.zone} (${quant.smc.premiumDiscount.pctInRange}%)`
                    : 'N/A'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'chart_views' && activeSignal.chartViewModules && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E2736] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">8-Module ChartViews Analysis (Live OHLC)</h3>
            <button
              type="button"
              onClick={() => onOpenVision('chart_views')}
              className="text-xs text-[#D4A843] hover:underline cursor-pointer"
            >
              Upload screenshot for Vision mode →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-x divide-[#1A2230]">
            {activeSignal.chartViewModules.map((m) => (
              <div key={m.index} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F1F5F9]">
                    {String(m.index).padStart(2, '0')}. {m.name}
                  </span>
                  <span className={`text-[11px] num font-semibold ${directionTone(m.bias)}`}>
                    {m.bias}
                  </span>
                </div>
                <p className="text-xs text-[#CBD5E1] leading-relaxed">{m.summary}</p>
                <p className="text-[11px] num text-[#7A889B]">{m.metrics}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'trenaly' && activeSignal.trenalyClassification && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Directional Classification & Calibration</h3>
            <div className="text-2xl font-display font-bold num">
              <span className={directionTone(activeSignal.trenalyClassification.marketClass)}>
                {activeSignal.trenalyClassification.marketClass}
              </span>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Regime: <span className="num text-[#E2E8F0]">{quant.regime.replace(/_/g, ' ')}</span> ·
              30-bar R²: <span className="num text-[#E2E8F0]">{quant.trend.linRegR2}</span> ·
              RSI divergence: <span className="num text-[#E2E8F0]">{quant.rsiDivergence}</span>
            </p>
            <p className="text-xs text-[#CBD5E1] pt-2 border-t border-[#1E2736] leading-relaxed">
              {activeSignal.trenalyClassification.oosValidationSummary}
            </p>
          </div>
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Detected Chart & Candlestick Patterns</h3>
            {quant.chartPatterns.length === 0 && quant.candlesticks.detected.length === 0 ? (
              <p className="text-xs text-[#7A889B]">
                No textbook geometric or candlestick reversal patterns detected on the latest confirmed swings.
              </p>
            ) : (
              <div className="divide-y divide-[#1A2230] text-xs">
                {quant.chartPatterns.map((p, idx) => (
                  <div key={idx} className="py-2">
                    <div className="flex justify-between">
                      <span className="text-[#E6ECF5] font-medium">{p.name}</span>
                      <span className={`num ${directionTone(p.bias)}`}>{p.bias}</span>
                    </div>
                    <p className="text-[#8B98AB] text-[11px] mt-0.5">{p.description}</p>
                  </div>
                ))}
                {quant.candlesticks.detected.map((c, idx) => (
                  <div key={`c-${idx}`} className="py-2 flex justify-between">
                    <span className="text-[#CBD5E1]">{c.name}</span>
                    <span className={`num ${directionTone(c.bias)}`}>
                      {c.bias} · str {c.strength.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'trade_eyes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
              Unmitigated Order Blocks ({quant.smc.orderBlocks.length})
            </div>
            <div className="divide-y divide-[#1A2230] text-xs">
              {quant.smc.orderBlocks.length === 0 ? (
                <div className="p-4 text-[#7A889B]">No open ≥1.35 ATR displacement OBs in lookback.</div>
              ) : (
                quant.smc.orderBlocks.map((ob, i) => (
                  <div key={i} className="px-4 py-2.5 flex justify-between num">
                    <span className={ob.type === 'BULLISH' ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                      {ob.type} OB
                    </span>
                    <span className="text-[#CBD5E1]">
                      {formatPrice(ob.zoneLow, sym)} – {formatPrice(ob.zoneHigh, sym)}
                    </span>
                    <span className="text-[#7A889B]">{ob.displacementAtr}× ATR</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
              Open Fair Value Gaps ({quant.smc.fairValueGaps.length})
            </div>
            <div className="divide-y divide-[#1A2230] text-xs">
              {quant.smc.fairValueGaps.length === 0 ? (
                <div className="p-4 text-[#7A889B]">All recent 3-candle imbalances have been mitigated.</div>
              ) : (
                quant.smc.fairValueGaps.map((f, i) => (
                  <div key={i} className="px-4 py-2.5 flex justify-between num">
                    <span className={f.type === 'BULLISH' ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                      {f.type} FVG
                    </span>
                    <span className="text-[#CBD5E1]">
                      {formatPrice(f.gapLow, sym)} – {formatPrice(f.gapHigh, sym)}
                    </span>
                    <span className="text-[#7A889B]">{f.sizeAtr} ATR</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
              Liquidity Pools ({quant.smc.liquidityPools.length})
            </div>
            <div className="divide-y divide-[#1A2230] text-xs">
              {quant.smc.liquidityPools.map((p, i) => (
                <div key={i} className="px-4 py-2.5 flex justify-between num">
                  <span className={p.type === 'BSL' ? 'text-[#EF4444]' : 'text-[#10B981]'}>
                    {p.label}
                  </span>
                  <span className="text-[#CBD5E1]">{formatPrice(p.level, sym)}</span>
                  <span className={p.swept ? 'text-[#D4A843]' : 'text-[#7A889B]'}>
                    {p.swept ? 'SWEPT' : `${p.touches}t`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Full Section-5 Structured Signal */}
      <SignalCard
        signal={activeSignal}
        verdictLabel={activeTab === 'consensus' ? consensus.verdict : undefined}
        onSendToRiskDesk={onSendToRiskDesk}
      />
    </div>
  );
}
