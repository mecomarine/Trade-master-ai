import { formatDisplayPair, TIMEFRAME_MAP } from '../shared/instruments.ts';
import type {
  EngineId,
  MultiTimeframeAnalysis,
  MultiTimeframeConflict,
  MultiTimeframeRow,
  ProviderId,
  Timeframe,
} from '../shared/types.ts';
import { getMarketData } from './marketData.ts';
import { computeQuantSnapshot } from './quantBridge.ts';

export interface MtfHierarchyPreset {
  id: string;
  name: string;
  description: string;
  engineId?: EngineId;
  stack: Array<{ timeframe: Timeframe; role: string }>;
}

export const MTF_HIERARCHY_PRESETS: MtfHierarchyPreset[] = [
  {
    id: 'institutional_top_down',
    name: 'Institutional Top-Down (6-TF)',
    description: 'Classic macro-to-execution cascade: Weekly major trend down to 5-minute entry confirmation.',
    stack: [
      { timeframe: '1w', role: 'Major Trend' },
      { timeframe: '1d', role: 'Primary Market Structure' },
      { timeframe: '4h', role: 'Intermediate Structure' },
      { timeframe: '1h', role: 'Trading Bias' },
      { timeframe: '15m', role: 'Entry Setup' },
      { timeframe: '5m', role: 'Entry Confirmation' },
    ],
  },
  {
    id: 'full_spectrum',
    name: 'Full 8-Timeframe Spectrum',
    description: 'Inspects every supported timeframe from 1-week down to 1-minute simultaneously.',
    stack: [
      { timeframe: '1w', role: 'Macro Secular Trend' },
      { timeframe: '1d', role: 'Primary Daily Structure' },
      { timeframe: '4h', role: 'Swing Structure' },
      { timeframe: '1h', role: 'Intraday Bias' },
      { timeframe: '30m', role: 'Session Transition' },
      { timeframe: '15m', role: 'Entry Setup' },
      { timeframe: '5m', role: 'Precision Trigger' },
      { timeframe: '1m', role: 'Micro Execution' },
    ],
  },
  {
    id: 'minute_fx_scalp',
    name: 'Minute FX Strategy Stack',
    description: 'Fast intraday momentum hierarchy favored by the Minute FX early-entry engine.',
    engineId: 'minute_fx',
    stack: [
      { timeframe: '4h', role: 'Session Guardrail' },
      { timeframe: '1h', role: 'Directional Filter' },
      { timeframe: '15m', role: 'Breakout Structure' },
      { timeframe: '5m', role: 'Early-Entry Trigger' },
      { timeframe: '1m', role: 'Micro Timing' },
    ],
  },
  {
    id: 'signals_trading_balanced',
    name: 'SignalsTrading 12-Factor Stack',
    description: 'Balanced 4-timeframe alignment matching the 12-factor quantitative scorecard.',
    engineId: 'signals_trading',
    stack: [
      { timeframe: '1d', role: 'Primary Trend' },
      { timeframe: '4h', role: 'HTF Confirmation' },
      { timeframe: '1h', role: 'Core 12-Factor Frame' },
      { timeframe: '15m', role: 'Refined Entry' },
    ],
  },
  {
    id: 'gold_hunterz_smc',
    name: 'GoldHunterZ Session SMC Stack',
    description: 'Precious-metals institutional liquidity & PDH/PDL hierarchy for London/NY sweeps.',
    engineId: 'gold_hunterz',
    stack: [
      { timeframe: '1d', role: 'PDH/PDL Liquidity Draw' },
      { timeframe: '4h', role: 'Dealing Range & OB' },
      { timeframe: '1h', role: 'Session Bias & FVG' },
      { timeframe: '15m', role: 'Sweep + CHoCH Setup' },
      { timeframe: '5m', role: 'OB/FVG Retest Entry' },
    ],
  },
  {
    id: 'swing_position',
    name: 'Swing & Position (Trenaly / ChartViews)',
    description: 'Higher-timeframe geometric pattern & regime hierarchy filtering intraday noise.',
    engineId: 'trenaly',
    stack: [
      { timeframe: '1w', role: 'Secular Regime' },
      { timeframe: '1d', role: 'Chart Pattern & Fib' },
      { timeframe: '4h', role: 'Structural Confirmation' },
      { timeframe: '1h', role: 'Pullback Retest' },
    ],
  },
];

export async function runMultiTimeframeAnalysis(opts: {
  symbol: string;
  provider?: ProviderId;
  hierarchyId?: string;
  customTimeframes?: Timeframe[];
}): Promise<MultiTimeframeAnalysis> {
  const sym = opts.symbol.toUpperCase();
  const provider = opts.provider ?? 'auto';

  let hierarchyId = opts.hierarchyId ?? 'institutional_top_down';
  let hierarchyName = 'Institutional Top-Down (6-TF)';
  let hierarchyDescription = 'Macro-to-execution top-down analysis surfacing any conflicting timeframes.';
  let stack: Array<{ timeframe: Timeframe; role: string }>;

  if (opts.customTimeframes && opts.customTimeframes.length >= 2) {
    const roleByTf: Record<Timeframe, string> = {
      '1w': 'Major Trend',
      '1d': 'Primary Structure',
      '4h': 'Intermediate Structure',
      '1h': 'Trading Bias',
      '30m': 'Session Structure',
      '15m': 'Entry Setup',
      '5m': 'Entry Confirmation',
      '1m': 'Micro Timing',
    };
    const dedup = Array.from(new Set(opts.customTimeframes)).sort(
      (a, b) => TIMEFRAME_MAP[b].minutes - TIMEFRAME_MAP[a].minutes
    );
    hierarchyId = 'custom';
    hierarchyName = `Custom Stack (${dedup.map((t) => t.toUpperCase()).join(' → ')})`;
    hierarchyDescription = 'User-defined strategy timeframe hierarchy.';
    stack = dedup.map((tf) => ({ timeframe: tf, role: roleByTf[tf] }));
  } else {
    const preset = MTF_HIERARCHY_PRESETS.find((p) => p.id === hierarchyId) ?? MTF_HIERARCHY_PRESETS[0];
    hierarchyId = preset.id;
    hierarchyName = preset.name;
    hierarchyDescription = preset.description;
    stack = preset.stack;
  }

  const rows: MultiTimeframeRow[] = await Promise.all(
    stack.map(async ({ timeframe, role }) => {
      try {
        const md = await getMarketData(sym, timeframe, provider);
        if (md.candles.length < 30) {
          return {
            timeframe,
            label: TIMEFRAME_MAP[timeframe].label,
            role,
            available: false,
            error: `Only ${md.candles.length} candles returned (min 30 required).`,
            lastClose: md.currentPrice ?? null,
            lastCandleTime: md.meta.lastCandleTime ?? null,
            trend: 'UNAVAILABLE',
            structureSequence: '—',
            emaAlignment: '—',
            smcEvent: '—',
            regime: null,
            detailedRegime: null,
            rsi14: null,
            adx14: null,
            atrPct: null,
            breakoutStatus: '—',
            recentSweep: '—',
            premiumDiscount: '—',
          };
        }
        const snap = await computeQuantSnapshot(md.candles, false);
        return {
          timeframe,
          label: TIMEFRAME_MAP[timeframe].label,
          role,
          available: true,
          lastClose: md.currentPrice,
          lastCandleTime: md.meta.lastCandleTime,
          trend: snap.trend.direction,
          structureSequence: snap.trend.structureSequence,
          emaAlignment: snap.trend.emaAlignment.replace(/_/g, ' '),
          smcEvent: snap.smc.lastEvent.replace(/_/g, ' '),
          regime: snap.regime,
          detailedRegime: snap.detailedRegime ?? null,
          rsi14: snap.rsi14,
          adx14: snap.adx14.adx,
          atrPct: snap.atrPct,
          breakoutStatus: snap.breakout.status.replace(/_/g, ' '),
          recentSweep: snap.smc.recentSweep.type.replace(/_/g, ' '),
          premiumDiscount: snap.smc.premiumDiscount
            ? `${snap.smc.premiumDiscount.zone} (${snap.smc.premiumDiscount.pctInRange}%)`
            : '—',
        };
      } catch (err) {
        return {
          timeframe,
          label: TIMEFRAME_MAP[timeframe].label,
          role,
          available: false,
          error: (err as Error).message,
          lastClose: null,
          lastCandleTime: null,
          trend: 'UNAVAILABLE',
          structureSequence: '—',
          emaAlignment: '—',
          smcEvent: '—',
          regime: null,
          detailedRegime: null,
          rsi14: null,
          adx14: null,
          atrPct: null,
          breakoutStatus: '—',
          recentSweep: '—',
          premiumDiscount: '—',
        };
      }
    })
  );

  const avail = rows.filter((r) => r.available);
  const bullishCount = avail.filter((r) => r.trend === 'BULLISH').length;
  const bearishCount = avail.filter((r) => r.trend === 'BEARISH').length;
  const sidewaysCount = avail.filter((r) => r.trend === 'SIDEWAYS').length;
  const unavailableCount = rows.length - avail.length;

  // Detect ALL pairwise directional conflicts (higher timeframe opposing lower timeframe) — NEVER hidden!
  const conflicts: MultiTimeframeConflict[] = [];
  for (let i = 0; i < avail.length; i++) {
    const hi = avail[i];
    if (hi.trend !== 'BULLISH' && hi.trend !== 'BEARISH') continue;
    for (let j = i + 1; j < avail.length; j++) {
      const lo = avail[j];
      if (lo.trend !== 'BULLISH' && lo.trend !== 'BEARISH') continue;
      if (hi.trend !== lo.trend) {
        const isAdjacent = j === i + 1;
        const isMacroVsExec =
          TIMEFRAME_MAP[hi.timeframe].minutes >= 240 && TIMEFRAME_MAP[lo.timeframe].minutes <= 60;
        const severity: 'MAJOR' | 'MODERATE' = isMacroVsExec || isAdjacent ? 'MAJOR' : 'MODERATE';
        conflicts.push({
          higherTf: hi.timeframe,
          lowerTf: lo.timeframe,
          higherTrend: hi.trend,
          lowerTrend: lo.trend,
          severity,
          explanation: `${hi.timeframe.toUpperCase()} (${hi.role}) is ${hi.trend} (${hi.structureSequence}) while ${lo.timeframe.toUpperCase()} (${lo.role}) is ${lo.trend} (${lo.structureSequence}). Either a counter-trend pullback or an early reversal is underway — tighten confirmation or wait for lower-timeframe CHoCH back into higher-timeframe flow.`,
        });
      }
    }
  }

  const maxDir = Math.max(bullishCount, bearishCount);
  const alignmentScore =
    avail.length > 0 ? Math.round(((maxDir - Math.min(bullishCount, bearishCount) * 0.6) / avail.length) * 100) : 0;
  const clampedAlignment = Math.max(0, Math.min(100, alignmentScore));

  let dominantBias: MultiTimeframeAnalysis['dominantBias'] = 'SIDEWAYS';
  if (bullishCount > 0 && bearishCount > 0 && Math.abs(bullishCount - bearishCount) <= 1) {
    dominantBias = 'CONFLICTED';
  } else if (bullishCount > bearishCount && bullishCount >= Math.ceil(avail.length * 0.5)) {
    dominantBias = 'BULLISH';
  } else if (bearishCount > bullishCount && bearishCount >= Math.ceil(avail.length * 0.5)) {
    dominantBias = 'BEARISH';
  } else if (conflicts.length > 0) {
    dominantBias = 'CONFLICTED';
  }

  const summary =
    avail.length === 0
      ? `No timeframe feeds were available for ${sym}.`
      : conflicts.length === 0 && dominantBias !== 'SIDEWAYS'
      ? `Aligned ${dominantBias}: ${maxDir}/${avail.length} available timeframes agree with zero directional conflicts (alignment score ${clampedAlignment}/100).`
      : conflicts.length > 0
      ? `${conflicts.length} timeframe conflict(s) detected (${bullishCount} BULLISH · ${bearishCount} BEARISH · ${sidewaysCount} SIDEWAYS). Disagreements are explicitly flagged below — avoid blind counter-trend entries.`
      : `Non-directional / consolidating across hierarchy (${sidewaysCount}/${avail.length} SIDEWAYS, ${bullishCount}B / ${bearishCount}S).`;

  return {
    symbol: sym,
    displayPair: formatDisplayPair(sym),
    provider,
    hierarchyId,
    hierarchyName,
    hierarchyDescription,
    fetchedAt: new Date().toISOString(),
    rows,
    alignmentScore: clampedAlignment,
    bullishCount,
    bearishCount,
    sidewaysCount,
    unavailableCount,
    dominantBias,
    conflicts: conflicts.slice(0, 12),
    summary,
  };
}
