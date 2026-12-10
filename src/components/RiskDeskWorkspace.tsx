import { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Save, ShieldAlert, Trash2 } from 'lucide-react';
import type { StructuredSignal } from '../shared/types.ts';
import { useAuth } from '../lib/authContext.tsx';
import { InstrumentPicker } from './InstrumentPicker.tsx';

interface OpenPos {
  symbol: string;
  direction: 'BUY' | 'SELL';
  riskPct: number;
}

interface RiskCalcResult {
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
  correlationAlerts: Array<{
    existingSymbol: string;
    existingDirection: string;
    rho: number;
    effectiveOverlap: string;
    note: string;
  }>;
  contractSpec: {
    contractSize: number;
    pipSize: number;
    tickSize: number;
    quoteCurrency: string;
    typicalSpreadPips: number;
  };
}

export function RiskDeskWorkspace({
  prefillSignal,
  currentSymbol,
  currentPrice,
}: {
  prefillSignal: StructuredSignal | null;
  currentSymbol: string;
  currentPrice: number | null;
}) {
  const { firebaseUser, signInWithGoogle, authFetch } = useAuth();
  const [symbol, setSymbol] = useState(prefillSignal?.asset ?? currentSymbol ?? 'XAUUSD');
  const [direction, setDirection] = useState<'BUY' | 'SELL'>(
    prefillSignal?.direction === 'SELL' ? 'SELL' : 'BUY'
  );
  const [accountBalance, setAccountBalance] = useState(10000);
  const [riskPerTradePct, setRiskPerTradePct] = useState(0.5); // Default recommended 0.5%
  const [entryPrice, setEntryPrice] = useState<number>(
    prefillSignal?.entryPrice ?? currentPrice ?? 2650
  );
  const [stopLoss, setStopLoss] = useState<number>(
    prefillSignal?.stopLoss ?? (currentPrice ? Number((currentPrice * 0.995).toFixed(2)) : 2635)
  );
  const [takeProfit1, setTakeProfit1] = useState<number>(
    prefillSignal?.takeProfit1 ?? (currentPrice ? Number((currentPrice * 1.0075).toFixed(2)) : 2672.5)
  );
  const [leverage, setLeverage] = useState(30);
  const [maxDailyLossPct, setMaxDailyLossPct] = useState(2.0);
  const [dailyLossCurrentPct, setDailyLossCurrentPct] = useState(0.0);
  const [maxOpenRiskPct, setMaxOpenRiskPct] = useState(3.0);
  const [maxConsecutiveLosses, setMaxConsecutiveLosses] = useState(3);
  const [consecutiveLossesCurrent, setConsecutiveLossesCurrent] = useState(0);
  const [openPositions, setOpenPositions] = useState<OpenPos[]>([]);
  const [newPosSymbol, setNewPosSymbol] = useState('XAGUSD');
  const [newPosDir, setNewPosDir] = useState<'BUY' | 'SELL'>('BUY');
  const [newPosRisk, setNewPosRisk] = useState(0.5);

  const [result, setResult] = useState<RiskCalcResult | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    if (prefillSignal && prefillSignal.direction !== 'WAIT' && prefillSignal.entryPrice && prefillSignal.stopLoss) {
      setSymbol(prefillSignal.asset);
      setDirection(prefillSignal.direction);
      setEntryPrice(prefillSignal.entryPrice);
      setStopLoss(prefillSignal.stopLoss);
      if (prefillSignal.takeProfit1) setTakeProfit1(prefillSignal.takeProfit1);
    }
  }, [prefillSignal]);

  // Load saved PostgreSQL risk profile when authenticated
  useEffect(() => {
    if (!firebaseUser) return;
    void (async () => {
      try {
        const res = await authFetch('/api/risk/profile');
        if (res.ok) {
          const { profile } = await res.json();
          if (profile) {
            setAccountBalance(profile.accountBalance);
            setRiskPerTradePct(profile.riskPerTradePct);
            setMaxDailyLossPct(profile.maxDailyLossPct);
            setMaxOpenRiskPct(profile.maxOpenRiskPct);
            setLeverage(profile.leverage);
            setMaxConsecutiveLosses(profile.maxConsecutiveLosses);
            setConsecutiveLossesCurrent(profile.consecutiveLossesCurrent);
            setDailyLossCurrentPct(profile.dailyLossCurrentPct);
            setOpenPositions(profile.openPositions ?? []);
          }
        }
      } catch {
        // ignore
      }
    })();
  }, [firebaseUser, authFetch]);

  // Live server-side mathematical risk recalculation
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (entryPrice <= 0 || stopLoss <= 0 || accountBalance <= 0) return;
      try {
        const res = await fetch('/api/risk/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol,
            direction,
            accountBalance: Number(accountBalance),
            riskPerTradePct: Number(riskPerTradePct),
            entryPrice: Number(entryPrice),
            stopLoss: Number(stopLoss),
            takeProfit1: takeProfit1 > 0 ? Number(takeProfit1) : null,
            leverage: Number(leverage),
            maxDailyLossPct: Number(maxDailyLossPct),
            dailyLossCurrentPct: Number(dailyLossCurrentPct),
            maxOpenRiskPct: Number(maxOpenRiskPct),
            consecutiveLossesCurrent: Number(consecutiveLossesCurrent),
            maxConsecutiveLosses: Number(maxConsecutiveLosses),
            openPositions,
          }),
        });
        if (res.ok) {
          setResult(await res.json());
        }
      } catch {
        // ignore
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [
    symbol,
    direction,
    accountBalance,
    riskPerTradePct,
    entryPrice,
    stopLoss,
    takeProfit1,
    leverage,
    maxDailyLossPct,
    dailyLossCurrentPct,
    maxOpenRiskPct,
    consecutiveLossesCurrent,
    maxConsecutiveLosses,
    openPositions,
  ]);

  const handleSaveProfile = async () => {
    setSaveMessage(null);
    if (!firebaseUser) {
      await signInWithGoogle();
      return;
    }
    try {
      const res = await authFetch('/api/risk/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountBalance: Number(accountBalance),
          riskPerTradePct: Number(riskPerTradePct),
          maxDailyLossPct: Number(maxDailyLossPct),
          maxOpenRiskPct: Number(maxOpenRiskPct),
          leverage: Number(leverage),
          maxConsecutiveLosses: Number(maxConsecutiveLosses),
          consecutiveLossesCurrent: Number(consecutiveLossesCurrent),
          dailyLossCurrentPct: Number(dailyLossCurrentPct),
          openPositions,
        }),
      });
      if (res.ok) setSaveMessage('Risk preferences saved to your account.');
      else setSaveMessage('Could not save risk profile.');
    } catch {
      setSaveMessage('Network error saving profile.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC]">Institutional Risk Management Desk</h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            Default recommended testing risk: 0.50% per trade · Position size never increases automatically after a loss · No profits promised
          </p>
        </div>
        <button
          type="button"
          onClick={handleSaveProfile}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#18202D] hover:bg-[#222D3F] text-[#D4A843] border border-[#2C384D] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {firebaseUser ? 'Save Risk Profile' : 'Sign In to Save Profile'}
        </button>
      </div>

      {saveMessage && (
        <div className="text-xs text-[#10B981] bg-[#0E1E17] border border-[#10B981]/30 rounded px-4 py-2.5">
          {saveMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-6">
        {/* Input Form */}
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#8B98AB] mb-1">Instrument</label>
              <InstrumentPicker
                value={symbol}
                onChange={(sym) => setSymbol(sym)}
                compact
                ariaLabel="Select instrument for risk calculation"
              />
            </div>
            <div>
              <label className="block text-[#8B98AB] mb-1">Direction</label>
              <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#0B0F15] border border-[#263143] rounded">
                <button
                  type="button"
                  onClick={() => setDirection('BUY')}
                  className={`py-1.5 font-semibold rounded cursor-pointer ${
                    direction === 'BUY' ? 'bg-[#10B981]/20 text-[#10B981]' : 'text-[#7A889B]'
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('SELL')}
                  className={`py-1.5 font-semibold rounded cursor-pointer ${
                    direction === 'SELL' ? 'bg-[#EF4444]/20 text-[#EF4444]' : 'text-[#7A889B]'
                  }`}
                >
                  SELL
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[#8B98AB] mb-1">Account Balance ($)</label>
              <input
                type="number"
                min="100"
                step="100"
                value={accountBalance}
                onChange={(e) => setAccountBalance(Number(e.target.value))}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 num text-[#E6ECF5]"
              />
            </div>
            <div>
              <label className="block text-[#8B98AB] mb-1">Risk / Trade (%)</label>
              <input
                type="number"
                min="0.05"
                max="5"
                step="0.05"
                value={riskPerTradePct}
                onChange={(e) => setRiskPerTradePct(Number(e.target.value))}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 num text-[#D4A843]"
              />
            </div>
            <div>
              <label className="block text-[#8B98AB] mb-1">Account Leverage</label>
              <select
                value={leverage}
                onChange={(e) => setLeverage(Number(e.target.value))}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 num text-[#E6ECF5]"
              >
                {[1, 5, 10, 20, 30, 50, 100, 200].map((l) => (
                  <option key={l} value={l}>
                    {l}:1
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[#8B98AB] mb-1">Entry Price</label>
              <input
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(Number(e.target.value))}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 num text-[#E6ECF5]"
              />
            </div>
            <div>
              <label className="block text-[#8B98AB] mb-1">Stop Loss</label>
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(Number(e.target.value))}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 num text-[#EF4444]"
              />
            </div>
            <div>
              <label className="block text-[#8B98AB] mb-1">Take Profit 1</label>
              <input
                type="number"
                step="any"
                value={takeProfit1}
                onChange={(e) => setTakeProfit1(Number(e.target.value))}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 num text-[#10B981]"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[#1E2736] space-y-3">
            <div className="font-semibold text-[#E6ECF5]">Drawdown & Streak Protection</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[#7A889B] mb-1">Max Daily Loss %</label>
                <input
                  type="number"
                  step="0.25"
                  value={maxDailyLossPct}
                  onChange={(e) => setMaxDailyLossPct(Number(e.target.value))}
                  className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 num"
                />
              </div>
              <div>
                <label className="block text-[#7A889B] mb-1">Today’s Loss %</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={dailyLossCurrentPct}
                  onChange={(e) => setDailyLossCurrentPct(Number(e.target.value))}
                  className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 num"
                />
              </div>
              <div>
                <label className="block text-[#7A889B] mb-1">Max Open Risk %</label>
                <input
                  type="number"
                  step="0.25"
                  value={maxOpenRiskPct}
                  onChange={(e) => setMaxOpenRiskPct(Number(e.target.value))}
                  className="w-full bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5 num"
                />
              </div>
              <div>
                <label className="block text-[#7A889B] mb-1">Consec. Losses</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min="0"
                    value={consecutiveLossesCurrent}
                    onChange={(e) => setConsecutiveLossesCurrent(Number(e.target.value))}
                    className="w-1/2 bg-[#0B0F15] border border-[#263143] rounded px-2 py-1.5 num"
                  />
                  <span className="text-[#64748B]">/</span>
                  <input
                    type="number"
                    min="1"
                    value={maxConsecutiveLosses}
                    onChange={(e) => setMaxConsecutiveLosses(Number(e.target.value))}
                    className="w-1/2 bg-[#0B0F15] border border-[#263143] rounded px-2 py-1.5 num"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Open Positions for Correlation Check */}
          <div className="pt-4 border-t border-[#1E2736] space-y-2.5">
            <div className="font-semibold text-[#E6ECF5]">Open Positions (Correlation Check)</div>
            <div className="flex flex-wrap gap-2">
              <InstrumentPicker
                value={newPosSymbol}
                onChange={(sym) => setNewPosSymbol(sym)}
                compact
                ariaLabel="Select open position instrument"
              />
              <select
                value={newPosDir}
                onChange={(e) => setNewPosDir(e.target.value as 'BUY' | 'SELL')}
                className="bg-[#0B0F15] border border-[#263143] rounded px-2.5 py-1.5"
              >
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="5"
                value={newPosRisk}
                onChange={(e) => setNewPosRisk(Number(e.target.value))}
                className="w-20 bg-[#0B0F15] border border-[#263143] rounded px-2 py-1.5 num"
              />
              <button
                type="button"
                onClick={() =>
                  setOpenPositions((prev) => [
                    ...prev,
                    { symbol: newPosSymbol, direction: newPosDir, riskPct: newPosRisk },
                  ])
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1B2331] hover:bg-[#253044] text-[#E6ECF5] rounded cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            {openPositions.length > 0 && (
              <div className="divide-y divide-[#1A2230]">
                {openPositions.map((p, idx) => (
                  <div key={idx} className="py-1.5 flex items-center justify-between num">
                    <span>
                      <span className={p.direction === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                        {p.direction}
                      </span>{' '}
                      {p.symbol} · {p.riskPct.toFixed(2)}% risk
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenPositions((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[#7A889B] hover:text-[#EF4444] cursor-pointer"
                      aria-label="Remove position"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Output Panel */}
        <div className="space-y-4">
          {result && (
            <div key="risk-result" className="space-y-4">
              {result.blockedByGuardrail && (
                <div className="p-4 rounded-lg border border-[#EF4444]/50 bg-[#EF4444]/10 text-xs text-[#FCA5A5] space-y-1">
                  <div className="font-semibold flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" />
                    GUARDRAIL ACTIVE — DO NOT OPEN NEW RISK
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {result.guardrailReasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.errors.length > 0 && (
                <div className="p-4 rounded-lg border border-[#EF4444]/40 bg-[#1B1316] text-xs text-[#FCA5A5]">
                  {result.errors.join(' ')}
                </div>
              )}

              <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1E2736] flex items-end justify-between">
                  <div>
                    <div className="text-xs text-[#7A889B]">Recommended Position Size</div>
                    <div className="text-3xl font-display font-bold num text-[#D4A843] mt-1">
                      {result.blockedByGuardrail ? '0.00' : result.recommendedLots.toFixed(2)}{' '}
                      <span className="text-sm font-normal text-[#94A3B8]">standard lots</span>
                    </div>
                  </div>
                  <div className="text-right num">
                    <div className="text-xs text-[#7A889B] font-sans">Dollar Risk</div>
                    <div className="text-lg font-semibold text-[#F1F5F9]">
                      ${result.riskAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 divide-x divide-y divide-[#1C2432] text-xs">
                  <div className="p-4">
                    <div className="text-[#7A889B]">Units / Contracts</div>
                    <div className="num text-[#E6ECF5] font-medium mt-1">
                      {result.recommendedUnits.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">Stop Distance</div>
                    <div className="num text-[#EF4444] font-medium mt-1">
                      {result.stopDistancePips.toFixed(1)} pips ({result.stopDistanceTicks.toFixed(0)} ticks)
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">Pip Value / 1.00 Lot</div>
                    <div className="num text-[#E6ECF5] font-medium mt-1">
                      ${result.pipValuePerStandardLotUsd.toFixed(2)}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">Notional Exposure</div>
                    <div className="num text-[#E6ECF5] font-medium mt-1">
                      ${result.notionalValueUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">Required Margin ({leverage}:1)</div>
                    <div className="num text-[#E6ECF5] font-medium mt-1">
                      ${result.requiredMarginUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} ({result.marginUtilizationPct.toFixed(1)}%)
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">TP1 Est. Return</div>
                    <div className="num text-[#10B981] font-medium mt-1">
                      {result.potentialProfitTp1Usd !== null
                        ? `$${result.potentialProfitTp1Usd.toFixed(2)} (${result.rewardToRiskTp1}:1)`
                        : '—'}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">Projected Open Risk</div>
                    <div className="num text-[#CBD5E1] font-medium mt-1">
                      {result.projectedOpenRiskPct.toFixed(2)}% / {maxOpenRiskPct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">Remaining Daily Budget</div>
                    <div className="num text-[#CBD5E1] font-medium mt-1">
                      {result.remainingDailyLossBudgetPct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[#7A889B]">Contract Spec</div>
                    <div className="num text-[#94A3B8] font-medium mt-1">
                      {result.contractSpec.contractSize}u · pip {result.contractSpec.pipSize}
                    </div>
                  </div>
                </div>
              </div>

              {result.correlationAlerts.length > 0 && (
                <div className="bg-[#11161F] border border-[#D97706]/40 rounded-lg p-4 space-y-2 text-xs">
                  <div className="font-semibold text-[#FCD34D] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Correlated Exposure Alerts ({result.correlationAlerts.length})
                  </div>
                  {result.correlationAlerts.map((a, i) => (
                    <p key={i} className="text-[#CBD5E1]">
                      <span className="num text-[#FCD34D]">{a.effectiveOverlap.replace(/_/g, ' ')}:</span>{' '}
                      {a.note}
                    </p>
                  ))}
                </div>
              )}

              {result.warnings.length > 0 && (
                <div className="bg-[#11161F] border border-[#263143] rounded-lg p-4 space-y-1 text-xs text-[#FCD34D]">
                  <div className="font-semibold">Risk Advisories</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[#CBD5E1]">
                    {result.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
