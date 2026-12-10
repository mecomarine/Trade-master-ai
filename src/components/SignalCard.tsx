import { ArrowUpRight } from 'lucide-react';
import { formatDisplayPair, formatPrice } from '../shared/instruments.ts';
import { engineDirectionToResearchLabel, type StructuredSignal } from '../shared/types.ts';

interface Props {
  signal: StructuredSignal;
  verdictLabel?: string;
  onSendToRiskDesk?: (sig: StructuredSignal) => void;
}

export function directionTone(dir: string): string {
  if (dir.includes('BUY') || dir.includes('BULLISH')) return 'text-[#10B981]';
  if (dir.includes('SELL') || dir.includes('BEARISH')) return 'text-[#EF4444]';
  if (dir === 'NO TRADE' || dir.includes('NEUTRAL')) return 'text-[#94A3B8]';
  return 'text-[#D97706]';
}

function qualityBarColor(score: number): string {
  if (score >= 75) return 'bg-[#10B981]';
  if (score >= 52) return 'bg-[#D4A843]';
  if (score >= 30) return 'bg-[#D97706]';
  return 'bg-[#64748B]';
}

export function SignalCard({ signal, verdictLabel, onSendToRiskDesk }: Props) {
  const sym = signal.asset;
  const isWait = signal.direction === 'WAIT';
  const isIndividualEngine = signal.engineId !== 'consensus';
  const consensusFallback = isWait
    ? 'NO TRADE'
    : signal.direction === 'BUY'
    ? 'BULLISH BIAS — NOT AN ENTRY'
    : signal.direction === 'SELL'
    ? 'BEARISH BIAS — NOT AN ENTRY'
    : 'NO TRADE';
  const decision = isIndividualEngine
    ? engineDirectionToResearchLabel(signal.direction)
    : signal.tradeDecision ?? consensusFallback;
  const rawLifecycleState = signal.signalState ?? 'WAITING FOR CONFIRMATION';
  const lifecycleState =
    isIndividualEngine && (rawLifecycleState === 'ENTER NOW' || rawLifecycleState === 'ENTRY READY')
      ? 'WAITING FOR CONFIRMATION'
      : rawLifecycleState;
  const exec = signal.executionPlan;
  const sq = signal.signalQuality;
  const rat = signal.decisionRationale;

  const fields: Array<{ label: string; value: string; mono?: boolean; tone?: string }> = [
    { label: 'Asset', value: formatDisplayPair(signal.asset), mono: true },
    {
      label: isIndividualEngine ? 'Research Bias (Non-Actionable)' : 'Trade Decision (6-State)',
      value: decision,
      mono: true,
      tone: directionTone(decision),
    },
    {
      label: 'Signal Lifecycle State',
      value: lifecycleState,
      mono: true,
      tone:
        lifecycleState === 'ENTER NOW' || lifecycleState === 'ENTRY READY'
          ? 'text-[#10B981]'
          : lifecycleState === 'SIGNAL INVALIDATED' || lifecycleState === 'DATA UNAVAILABLE' || lifecycleState === 'SIGNAL EXPIRED'
          ? 'text-[#EF4444]'
          : 'text-[#D97706]',
    },
    {
      label: 'Direction / Verdict',
      value: isIndividualEngine
        ? engineDirectionToResearchLabel(signal.direction)
        : verdictLabel
        ? `${verdictLabel} (${signal.direction})`
        : `${signal.direction} · ${signal.signalType}`,
      mono: true,
      tone: directionTone(isIndividualEngine ? decision : verdictLabel ?? signal.direction),
    },
    { label: 'Timeframe', value: signal.timeframeLabel, mono: true },
    { label: 'Current Market Price', value: formatPrice(signal.currentMarketPrice, sym), mono: true },
    {
      label: isIndividualEngine ? 'Theoretical Chart Entry (hypothetical)' : 'Theoretical Chart Entry',
      value: isWait
        ? 'No active entry'
        : signal.entryZone
        ? `${formatPrice(signal.entryPrice, sym)}  (${formatPrice(signal.entryZone.low, sym)} – ${formatPrice(signal.entryZone.high, sym)})${isIndividualEngine ? ' (hypothetical)' : ''}`
        : `${formatPrice(signal.entryPrice, sym)}${isIndividualEngine ? ' (hypothetical)' : ''}`,
      mono: true,
      tone: isWait ? 'text-[#8B98AB]' : 'text-[#D4A843]',
    },
    {
      label: isIndividualEngine ? 'Executable Broker Entry (hypothetical)' : 'Executable Broker Entry (Est.)',
      value: isWait || !exec?.executableBrokerEntry
        ? '—'
        : `${formatPrice(exec.executableBrokerEntry, sym)} (${exec.quoteCurrency})${isIndividualEngine ? ' (hypothetical)' : ''}`,
      mono: true,
      tone: isWait ? 'text-[#64748B]' : 'text-[#F8FAFC]',
    },
    {
      label: 'Est. Spread / Slippage',
      value: exec ? `${exec.estimatedSpreadPips}p / ${exec.estimatedSlippagePips}p` : '—',
      mono: true,
      tone: 'text-[#94A3B8]',
    },
    {
      label: isIndividualEngine ? 'Stop Loss (hypothetical)' : 'Stop Loss',
      value: isWait ? '—' : `${formatPrice(signal.stopLoss, sym)}${isIndividualEngine ? ' (hypothetical)' : ''}`,
      mono: true,
      tone: isWait ? 'text-[#64748B]' : 'text-[#EF4444]',
    },
    {
      label: isIndividualEngine ? 'Take Profit 1 (1.5R, hypothetical)' : 'Take Profit 1 (1.5R)',
      value: isWait ? '—' : `${formatPrice(signal.takeProfit1, sym)}${isIndividualEngine ? ' (hypothetical)' : ''}`,
      mono: true,
      tone: isWait ? 'text-[#64748B]' : 'text-[#10B981]',
    },
    {
      label: isIndividualEngine ? 'Take Profit 2 (2.5R, hypothetical)' : 'Take Profit 2 (2.5R)',
      value: isWait ? '—' : `${formatPrice(signal.takeProfit2, sym)}${isIndividualEngine ? ' (hypothetical)' : ''}`,
      mono: true,
      tone: isWait ? 'text-[#64748B]' : 'text-[#10B981]',
    },
    {
      label: isIndividualEngine ? 'Net R:R (hypothetical)' : 'Net R:R (TP1 / TP2 after costs)',
      value: isWait
        ? '—'
        : exec?.netRiskToRewardTp1 !== null && exec?.netRiskToRewardTp1 !== undefined
        ? `${exec.netRiskToRewardTp1.toFixed(2)}R / ${(exec.netRiskToRewardTp2 ?? 0).toFixed(2)}R`
        : signal.riskToReward
        ? `${signal.riskToReward.toFixed(2)} : 1`
        : '—',
      mono: true,
    },
  ];

  const narrative: Array<{ label: string; value: string }> = [
    {
      label: 'Market Regime',
      value: `${(signal.detailedRegime ?? signal.marketRegime).replace(/_/g, ' ')} (core: ${signal.marketRegime.replace(/_/g, ' ')})`,
    },
    { label: 'Market Structure', value: signal.marketStructure },
    { label: 'Liquidity Analysis', value: signal.liquidityAnalysis },
    { label: 'Momentum', value: signal.momentum },
    {
      label: 'Multi-Timeframe Confirmation',
      value: `${signal.multiTimeframeConfirmation.aligned ? 'Aligned' : 'Divergent'} · ${signal.multiTimeframeConfirmation.summary}`,
    },
    { label: 'Signal Invalidation', value: signal.signalInvalidation },
    {
      label: 'Data Source',
      value: `${signal.dataSource.provider} (${signal.dataSource.mappedSymbol}) · ${signal.dataSource.timestamp.replace('T', ' ').slice(0, 19)} UTC · Delay ~${Math.round(signal.dataSource.delaySeconds / 60)}m${signal.dataSource.isProxy ? ' · Proxy feed' : ''}`,
    },
    { label: 'Signal Expiration', value: signal.signalExpiration },
    { label: 'Reason for Signal', value: signal.reasonForSignal },
  ];

  if (exec?.executionConditionsNote) {
    narrative.push({ label: 'Execution Precision Note', value: exec.executionConditionsNote });
  }
  if (signal.publicMethodologyDisclosure) {
    narrative.push({ label: 'Methodology Disclosure', value: signal.publicMethodologyDisclosure });
  }

  return (
    <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#1E2736]">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">{signal.engineName} — Structured Signal</h3>
            <span className={`text-xs font-bold num uppercase ${directionTone(decision)}`}>
              {decision}
            </span>
          </div>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            {signal.strategyName ? `${signal.strategyName} · ` : ''}
            {signal.methodology} · Model score{' '}
            <span className="num text-[#CBD5E1]">
              {signal.signalStrengthScore > 0 ? `+${signal.signalStrengthScore}` : signal.signalStrengthScore}/100
            </span>{' '}
            (not a win probability)
          </p>
        </div>
        {!isWait && onSendToRiskDesk && (
          <button
            type="button"
            onClick={() => onSendToRiskDesk(signal)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#18202D] hover:bg-[#222C3D] text-[#D4A843] border border-[#2D384B] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Size in Risk Desk
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Explicit Engine Execution Failure Banner (isolated engine fault) */}
      {signal.executionStatus === 'ERROR' && (
        <div className="px-5 py-2.5 border-b border-[#EF4444]/40 bg-[#1C1215] text-xs text-[#FCA5A5]">
          <span className="font-semibold text-[#FECACA] mr-2">Engine Status: ERROR</span>
          {signal.executionError ?? 'Quantitative engine failed validation and was isolated from directional voting.'}
        </div>
      )}

      {/* Explicit 6-State Decision Rationale */}
      {rat && (
        <div className="px-5 py-3 border-b border-[#1E2736] bg-[#0D121A] text-xs space-y-1">
          <div className="text-[#E6ECF5]">
            <span className={`num font-semibold mr-2 ${directionTone(decision)}`}>{decision}:</span>
            {rat.whySelected}
          </div>
          {rat.retestZoneNote && (
            <div className="text-[11px] text-[#D4A843] num">{rat.retestZoneNote}</div>
          )}
          {rat.requiredConfirmation && (
            <div className="text-[11px] text-[#94A3B8]">
              <span className="text-[#CBD5E1] font-medium">Required Confirmation: </span>
              {rat.requiredConfirmation}
            </div>
          )}
          {rat.noTradeReason && rat.noTradeReason !== rat.whySelected && (
            <div className="text-[11px] text-[#94A3B8]">{rat.noTradeReason}</div>
          )}
        </div>
      )}

      {/* Five Separate Signal Quality Measurements (NEVER merged into a fake win %) */}
      {sq && (
        <div className="border-b border-[#1E2736] bg-[#0F141C]">
          <div className="px-5 py-2 border-b border-[#1A2230] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7A889B]">
            <span className="font-medium text-[#CBD5E1]">Five Independent Signal Quality Measurements</span>
            <span>Reported separately — never blended into an invented win percentage</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#1C2432] text-xs">
            {[
              { title: '1. Directional Agreement', m: sq.directionalAgreement },
              { title: '2. Setup Quality', m: sq.setupQuality },
              { title: '3. Confirmation Quality', m: sq.confirmationQuality },
              { title: '4. Execution Feasibility', m: sq.executionFeasibility },
            ].map(({ title, m }) => (
              <div key={title} className="px-4 py-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#8B98AB] truncate">{title}</span>
                  <span className="num font-semibold text-[#F1F5F9]">
                    {m.score}/100 · {m.label}
                  </span>
                </div>
                <div className="h-1 bg-[#1B2433] rounded-sm overflow-hidden">
                  <div
                    className={`h-full ${qualityBarColor(m.score)}`}
                    style={{ width: `${Math.max(2, Math.min(100, m.score))}%` }}
                  />
                </div>
                <p className="text-[10px] text-[#64748B] leading-snug">{m.detail}</p>
              </div>
            ))}
            <div className="px-4 py-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#8B98AB] truncate">5. Historical Probability</span>
                <span
                  className={`num font-semibold ${
                    sq.historicalProbability.calibrated ? 'text-[#10B981]' : 'text-[#94A3B8]'
                  }`}
                >
                  {sq.historicalProbability.calibrated && sq.historicalProbability.value !== null
                    ? `${sq.historicalProbability.value}%`
                    : 'Uncalibrated'}
                </span>
              </div>
              <div className="h-1 bg-[#1B2433] rounded-sm overflow-hidden">
                {sq.historicalProbability.calibrated && sq.historicalProbability.value !== null ? (
                  <div
                    className="h-full bg-[#10B981]"
                    style={{ width: `${Math.max(2, Math.min(100, sq.historicalProbability.value))}%` }}
                  />
                ) : (
                  <div className="h-full w-0" />
                )}
              </div>
              <p className="text-[10px] text-[#64748B] leading-snug">
                {sq.historicalProbability.calibrated
                  ? `Calibrated OOS n=${sq.historicalProbability.sampleSize} (past rate ≠ future guarantee)`
                  : `Withheld (OOS n=${sq.historicalProbability.sampleSize} < 15 required)`}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Structured Price Levels Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 divide-x divide-y divide-[#1C2432] border-b border-[#1E2736]">
        {fields.map((f) => (
          <div key={f.label} className="px-4 py-3">
            <div className="text-[11px] text-[#7A889B]">{f.label}</div>
            <div className={`text-xs font-medium mt-1 break-words ${f.mono ? 'num' : ''} ${f.tone ?? 'text-[#E6ECF5]'}`}>
              {f.value}
            </div>
          </div>
        ))}
      </div>

      {/* Narrative Audit Table */}
      <div className="divide-y divide-[#1A2230]">
        {narrative.map((n) => (
          <div key={n.label} className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-1 md:gap-4 px-5 py-2.5 text-xs">
            <div className="text-[#7A889B] font-medium">{n.label}</div>
            <div className="text-[#CBD5E1] leading-relaxed">{n.value}</div>
          </div>
        ))}
      </div>

      {signal.dataSource.isProxy && (
        <div className="px-5 py-2.5 border-t border-[#1E2736] bg-[#141922] text-[11px] text-[#94A3B8]">
          Pricing notice: {signal.dataSource.disclaimer}
        </div>
      )}
    </div>
  );
}
