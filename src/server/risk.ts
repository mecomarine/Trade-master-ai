import { CORRELATION_PAIRS, resolveInstrumentSpec } from '../shared/instruments.ts';

export interface RiskCalculationInput {
  symbol: string;
  direction: 'BUY' | 'SELL';
  accountBalance: number;
  riskPerTradePct: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit1?: number | null;
  leverage: number;
  maxDailyLossPct: number;
  dailyLossCurrentPct: number;
  maxOpenRiskPct: number;
  consecutiveLossesCurrent: number;
  maxConsecutiveLosses: number;
  openPositions: Array<{ symbol: string; direction: 'BUY' | 'SELL'; riskPct: number }>;
}

export interface RiskCalculationOutput {
  symbol: string;
  valid: boolean;
  errors: string[];
  warnings: string[];
  blockedByGuardrail: boolean;
  guardrailReasons: string[];
  riskAmountUsd: number;
  stopDistancePrice: number;
  stopDistancePips: number;
  stopDistanceTicks: number;
  pipValuePerStandardLotUsd: number;
  recommendedLots: number;
  recommendedUnits: number;
  notionalValueUsd: number;
  requiredMarginUsd: number;
  marginUtilizationPct: number;
  rewardToRiskTp1: number | null;
  potentialProfitTp1Usd: number | null;
  currentOpenRiskPct: number;
  projectedOpenRiskPct: number;
  remainingDailyLossBudgetPct: number;
  correlationAlerts: Array<{ existingSymbol: string; existingDirection: string; rho: number; effectiveOverlap: string; note: string }>;
  contractSpec: {
    contractSize: number;
    pipSize: number;
    tickSize: number;
    quoteCurrency: string;
    typicalSpreadPips: number;
  };
}

export function calculateRisk(input: RiskCalculationInput): RiskCalculationOutput {
  const sym = input.symbol.toUpperCase();
  const spec = resolveInstrumentSpec(sym);
  const errors: string[] = [];
  const warnings: string[] = [];
  const guardrailReasons: string[] = [];

  if (!spec) {
    throw new Error(`Unsupported symbol: ${sym}`);
  }
  if (input.accountBalance <= 0) errors.push('Account balance must be greater than zero.');
  if (input.riskPerTradePct <= 0 || input.riskPerTradePct > 10) {
    errors.push('Risk per trade must be between 0.05% and 10%.');
  }
  if (input.entryPrice <= 0 || input.stopLoss <= 0) {
    errors.push('Entry and stop-loss prices must be positive numbers.');
  }
  if (input.direction === 'BUY' && input.stopLoss >= input.entryPrice) {
    errors.push('For a BUY setup, stop-loss must be strictly below entry price.');
  }
  if (input.direction === 'SELL' && input.stopLoss <= input.entryPrice) {
    errors.push('For a SELL setup, stop-loss must be strictly above entry price.');
  }

  // Pip value in USD for 1.00 standard lot (adjust dynamically for USD-base FX pairs!)
  let pipValuePerLot = spec.pipValuePerLotUsd;
  if (spec.assetClass === 'forex' && spec.quoteCurrency !== 'USD' && input.entryPrice > 0) {
    // e.g. USDJPY: (0.01 / price) * 100,000
    pipValuePerLot = (spec.pipSize / input.entryPrice) * spec.contractSize;
  }

  const stopDistancePrice = Math.abs(input.entryPrice - input.stopLoss);
  const stopDistancePips = stopDistancePrice / spec.pipSize;
  const stopDistanceTicks = stopDistancePrice / spec.tickSize;
  const riskAmountUsd = input.accountBalance * (input.riskPerTradePct / 100);

  let recommendedLots = 0;
  if (errors.length === 0 && stopDistancePips > 0 && pipValuePerLot > 0) {
    recommendedLots = riskAmountUsd / (stopDistancePips * pipValuePerLot);
  }
  // Round down to 0.01 lot granularity (with 1e-9 float epsilon) so actual risk never exceeds target risk
  recommendedLots = Math.max(0, Math.floor(recommendedLots * 100 + 1e-9) / 100);
  const recommendedUnits = recommendedLots * spec.contractSize;

  // Approximate notional USD value
  const notionalValueUsd =
    spec.assetClass === 'forex' && spec.quoteCurrency !== 'USD'
      ? recommendedUnits
      : recommendedUnits * input.entryPrice;

  const lev = Math.max(1, input.leverage);
  const requiredMarginUsd = notionalValueUsd / lev;
  const marginUtilizationPct = input.accountBalance > 0 ? (requiredMarginUsd / input.accountBalance) * 100 : 0;

  let rewardToRiskTp1: number | null = null;
  let potentialProfitTp1Usd: number | null = null;
  if (input.takeProfit1 && input.takeProfit1 > 0 && stopDistancePrice > 0) {
    const rewardDist =
      input.direction === 'BUY'
        ? input.takeProfit1 - input.entryPrice
        : input.entryPrice - input.takeProfit1;
    if (rewardDist > 0) {
      rewardToRiskTp1 = Number((rewardDist / stopDistancePrice).toFixed(2));
      potentialProfitTp1Usd = Number((recommendedLots * (rewardDist / spec.pipSize) * pipValuePerLot).toFixed(2));
    } else {
      warnings.push('Take Profit 1 is on the wrong side of the entry price for the chosen direction.');
    }
  }

  // Spread warning
  if (stopDistancePips > 0 && stopDistancePips < spec.typicalSpreadPips * 3) {
    warnings.push(
      `Stop-loss (${stopDistancePips.toFixed(1)} pips) is tight relative to typical spread (${spec.typicalSpreadPips} pips). Execution noise risk is elevated.`
    );
  }
  if (input.riskPerTradePct > 1.0) {
    warnings.push(
      `Risk per trade (${input.riskPerTradePct.toFixed(2)}%) exceeds institutional testing guideline (0.50% default, 1.00% standard cap).`
    );
  }
  if (marginUtilizationPct > 50) {
    warnings.push(
      `Margin utilization (${marginUtilizationPct.toFixed(1)}%) at ${lev}:1 leverage is high; reduce size or verify broker margin rules.`
    );
  }

  // Guardrails
  const currentOpenRiskPct = input.openPositions.reduce((acc, p) => acc + Math.max(0, p.riskPct), 0);
  const projectedOpenRiskPct = currentOpenRiskPct + input.riskPerTradePct;
  const remainingDailyLossBudgetPct = Math.max(0, input.maxDailyLossPct - input.dailyLossCurrentPct);

  if (input.dailyLossCurrentPct >= input.maxDailyLossPct) {
    guardrailReasons.push(
      `Daily loss limit reached (${input.dailyLossCurrentPct.toFixed(2)}% / ${input.maxDailyLossPct.toFixed(2)}%). Halt new entries until next session.`
    );
  } else if (input.dailyLossCurrentPct + input.riskPerTradePct > input.maxDailyLossPct) {
    warnings.push(
      `This trade (${input.riskPerTradePct.toFixed(2)}%) would exceed remaining daily loss budget (${remainingDailyLossBudgetPct.toFixed(2)}%).`
    );
  }

  if (projectedOpenRiskPct > input.maxOpenRiskPct) {
    guardrailReasons.push(
      `Projected open risk (${projectedOpenRiskPct.toFixed(2)}%) exceeds maximum portfolio open-risk cap (${input.maxOpenRiskPct.toFixed(2)}%).`
    );
  }

  if (input.consecutiveLossesCurrent >= input.maxConsecutiveLosses) {
    guardrailReasons.push(
      `Consecutive-loss circuit breaker active (${input.consecutiveLossesCurrent}/${input.maxConsecutiveLosses} losses). Never increase size after losses; pause and review.`
    );
  } else if (input.consecutiveLossesCurrent >= Math.max(1, input.maxConsecutiveLosses - 1)) {
    warnings.push(
      `Drawdown caution: ${input.consecutiveLossesCurrent} consecutive losses recorded. Maintain or halve base risk — never martingale.`
    );
  }

  // Correlated position warnings
  const correlationAlerts: RiskCalculationOutput['correlationAlerts'] = [];
  for (const pos of input.openPositions) {
    const pSym = pos.symbol.toUpperCase();
    if (pSym === sym && pos.direction === input.direction) {
      correlationAlerts.push({
        existingSymbol: pSym,
        existingDirection: pos.direction,
        rho: 1.0,
        effectiveOverlap: 'DUPLICATE_EXPOSURE',
        note: `Stacks direct ${pos.direction} exposure on ${sym} (+${pos.riskPct.toFixed(2)}% existing risk).`,
      });
      continue;
    }
    const pair = CORRELATION_PAIRS.find(
      (c) => (c.a === sym && c.b === pSym) || (c.b === sym && c.a === pSym)
    );
    if (!pair) continue;
    const sameDir = pos.direction === input.direction;
    if ((pair.rho >= 0.6 && sameDir) || (pair.rho <= -0.6 && !sameDir)) {
      correlationAlerts.push({
        existingSymbol: pSym,
        existingDirection: pos.direction,
        rho: pair.rho,
        effectiveOverlap: 'STACKED_FACTOR_RISK',
        note: `${pair.note} (ρ = ${pair.rho.toFixed(2)}). ${input.direction} ${sym} compounds risk with ${pos.direction} ${pSym}.`,
      });
    } else if ((pair.rho >= 0.6 && !sameDir) || (pair.rho <= -0.6 && sameDir)) {
      correlationAlerts.push({
        existingSymbol: pSym,
        existingDirection: pos.direction,
        rho: pair.rho,
        effectiveOverlap: 'PARTIAL_HEDGE',
        note: `${pair.note} (ρ = ${pair.rho.toFixed(2)}). Opposing exposure may partially offset P&L while doubling spread cost.`,
      });
    }
  }

  if (requiredMarginUsd > input.accountBalance) {
    guardrailReasons.push(
      `Required margin ($${requiredMarginUsd.toFixed(2)}) exceeds account balance ($${input.accountBalance.toFixed(2)}) at ${lev}:1 leverage.`
    );
  }

  return {
    symbol: sym,
    valid: errors.length === 0,
    errors,
    warnings,
    blockedByGuardrail: guardrailReasons.length > 0,
    guardrailReasons,
    riskAmountUsd: Number(riskAmountUsd.toFixed(2)),
    stopDistancePrice: Number(stopDistancePrice.toFixed(spec.decimals)),
    stopDistancePips: Number(stopDistancePips.toFixed(2)),
    stopDistanceTicks: Number(stopDistanceTicks.toFixed(1)),
    pipValuePerStandardLotUsd: Number(pipValuePerLot.toFixed(3)),
    recommendedLots,
    recommendedUnits: Number(recommendedUnits.toFixed(2)),
    notionalValueUsd: Number(notionalValueUsd.toFixed(2)),
    requiredMarginUsd: Number(requiredMarginUsd.toFixed(2)),
    marginUtilizationPct: Number(marginUtilizationPct.toFixed(2)),
    rewardToRiskTp1,
    potentialProfitTp1Usd,
    currentOpenRiskPct: Number(currentOpenRiskPct.toFixed(2)),
    projectedOpenRiskPct: Number(projectedOpenRiskPct.toFixed(2)),
    remainingDailyLossBudgetPct: Number(remainingDailyLossBudgetPct.toFixed(2)),
    correlationAlerts,
    contractSpec: {
      contractSize: spec.contractSize,
      pipSize: spec.pipSize,
      tickSize: spec.tickSize,
      quoteCurrency: spec.quoteCurrency,
      typicalSpreadPips: spec.typicalSpreadPips,
    },
  };
}
