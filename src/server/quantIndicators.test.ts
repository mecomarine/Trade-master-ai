import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Candle, MarketDataMeta } from '../shared/types.ts';
import {
  adxWilderSeries,
  atrWilderSeries,
  bollingerBandsSeries,
  calculateFibonacci,
  calculatePivots,
  calculateVwap,
  computeBatchSnapshots,
  computeSnapshot,
  detectCandlestickPatterns,
  detectSwings,
  emaSeries,
  linearRegressionStats,
  macdSeries,
  rsiWilderSeries,
  smaSeries,
  stochasticSeries,
  trueRangeSeries,
} from './quantIndicators.ts';
import { ENGINE_IDS, runConsensusEngine, runSingleEngine } from './engines.ts';
import { redactSecrets } from './marketData.ts';
import { calculateRisk } from './risk.ts';
import { validateImageMagicBytes } from './vision.ts';

function assertAlmostEqual(actual: number | null | undefined, expected: number, decimals = 6, label = '') {
  assert.ok(actual !== null && actual !== undefined && Number.isFinite(actual), `${label} expected finite number, got ${actual}`);
  const tol = 0.5 * Math.pow(10, -decimals);
  assert.ok(
    Math.abs(actual - expected) <= tol + 1e-12,
    `${label} expected ${expected} ± ${tol}, got ${actual}`
  );
}

interface TestCase {
  name: string;
  fn: () => void;
}

const TEST_CASES: TestCase[] = [
  {
    name: 'test_sma_exact',
    fn: () => {
      const vals = [10, 20, 30, 40, 50];
      const res = smaSeries(vals, 3);
      assert.deepEqual(res.slice(0, 2), [null, null]);
      assertAlmostEqual(res[2], 20.0, 6, 'sma[2]');
      assertAlmostEqual(res[3], 30.0, 6, 'sma[3]');
      assertAlmostEqual(res[4], 40.0, 6, 'sma[4]');
    },
  },
  {
    name: 'test_ema_exact',
    fn: () => {
      const vals = [22.27, 22.19, 22.08, 22.17, 22.18, 22.13, 22.23, 22.43, 22.24, 22.29, 22.15];
      const res = emaSeries(vals, 10);
      const seed = vals.slice(0, 10).reduce((a, b) => a + b, 0) / 10.0;
      const k = 2.0 / 11.0;
      const expected10 = (vals[10] - seed) * k + seed;
      assertAlmostEqual(res[9], seed, 6, 'ema[9]');
      assertAlmostEqual(res[10], expected10, 6, 'ema[10]');
    },
  },
  {
    name: 'test_rsi_bounds_and_monotonic',
    fn: () => {
      const up = Array.from({ length: 30 }, (_, i) => 100.0 + i);
      const down = Array.from({ length: 30 }, (_, i) => 130.0 - i);
      const flat = Array.from({ length: 30 }, () => 100.0);
      assertAlmostEqual(rsiWilderSeries(up, 14).at(-1), 100.0, 6, 'rsi up');
      assertAlmostEqual(rsiWilderSeries(down, 14).at(-1), 0.0, 6, 'rsi down');
      assertAlmostEqual(rsiWilderSeries(flat, 14).at(-1), 50.0, 6, 'rsi flat');
    },
  },
  {
    name: 'test_macd_identity',
    fn: () => {
      const vals = Array.from({ length: 60 }, (_, i) => 100.0 + Math.sin(i * 0.2) * 5.0 + i * 0.15);
      const { line, signalLine, histogram } = macdSeries(vals, 12, 26, 9);
      const e12 = emaSeries(vals, 12);
      const e26 = emaSeries(vals, 26);
      assertAlmostEqual(line.at(-1), e12.at(-1)! - e26.at(-1)!, 8, 'macd line');
      assertAlmostEqual(histogram.at(-1), line.at(-1)! - signalLine.at(-1)!, 8, 'macd hist');
    },
  },
  {
    name: 'test_true_range_and_atr',
    fn: () => {
      const highs = [12, 15, 14, 16, 18];
      const lows = [10, 11, 9, 13, 14];
      const closes = [11, 14, 10, 15, 17];
      const tr = trueRangeSeries(highs, lows, closes);
      assert.deepEqual(tr.slice(0, 4), [2, 4, 5, 6]);
      const atr = atrWilderSeries(highs, lows, closes, 3);
      assertAlmostEqual(atr[2], (2 + 4 + 5) / 3.0, 6, 'atr[2]');
      assertAlmostEqual(atr[3], (atr[2]! * 2 + 6) / 3.0, 6, 'atr[3]');
    },
  },
  {
    name: 'test_adx_trending_vs_flat',
    fn: () => {
      const n = 50;
      const trendH = Array.from({ length: n }, (_, i) => 100 + i * 1.5 + 0.5);
      const trendL = Array.from({ length: n }, (_, i) => 100 + i * 1.5 - 0.5);
      const trendC = Array.from({ length: n }, (_, i) => 100 + i * 1.5);
      const { adx, plusDi, minusDi } = adxWilderSeries(trendH, trendL, trendC, 14);
      assert.ok(adx.at(-1) !== null && adx.at(-1)! > 40.0, `Expected ADX > 40, got ${adx.at(-1)}`);
      assert.ok(plusDi.at(-1)! > minusDi.at(-1)!, 'Expected +DI > -DI');
    },
  },
  {
    name: 'test_bollinger_bands_exact',
    fn: () => {
      const vals = [10.0, 12.0, 14.0, 16.0, 18.0];
      const { upper, middle, lower } = bollingerBandsSeries(vals, 5, 2.0);
      assertAlmostEqual(middle.at(-1), 14.0, 6, 'bb mid');
      const expectedStd = Math.sqrt(8.0);
      assertAlmostEqual(upper.at(-1), 14.0 + 2.0 * expectedStd, 6, 'bb upper');
      assertAlmostEqual(lower.at(-1), 14.0 - 2.0 * expectedStd, 6, 'bb lower');
    },
  },
  {
    name: 'test_stochastic_exact_extremes',
    fn: () => {
      const n = 25;
      const h = Array.from({ length: n }, (_, i) => 100 + i);
      const l = Array.from({ length: n }, (_, i) => 99 + i);
      const c = Array.from({ length: n }, (_, i) => 100 + i);
      const { k, d } = stochasticSeries(h, l, c, 14, 3, 3);
      assertAlmostEqual(k.at(-1), 100.0, 6, 'stoch %K');
      assertAlmostEqual(d.at(-1), 100.0, 6, 'stoch %D');
    },
  },
  {
    name: 'test_vwap_valid_and_missing_volume',
    fn: () => {
      const bars: Candle[] = Array.from({ length: 4 }, (_, i) => ({
        time: 1700000000 + i * 900,
        open: 100,
        high: 102,
        low: 98,
        close: 100,
        volume: 10,
      }));
      const res = calculateVwap(bars);
      assert.equal(res.valid, true);
      assertAlmostEqual(res.value, 100.0, 6, 'vwap');

      const noVol = bars.map((b) => ({ ...b, volume: 0 }));
      assert.equal(calculateVwap(noVol).valid, false);
    },
  },
  {
    name: 'test_pivots_exact',
    fn: () => {
      const p = calculatePivots(2100.0, 2000.0, 2050.0);
      assertAlmostEqual(p.p, 2050.0, 6, 'pivot P');
      assertAlmostEqual(p.r1, 2100.0, 6, 'pivot R1');
      assertAlmostEqual(p.s1, 2000.0, 6, 'pivot S1');
      assertAlmostEqual(p.r2, 2150.0, 6, 'pivot R2');
      assertAlmostEqual(p.s2, 1950.0, 6, 'pivot S2');
    },
  },
  {
    name: 'test_fibonacci_exact',
    fn: () => {
      const fib = calculateFibonacci(200.0, 100.0, 'UPSWING');
      assertAlmostEqual(fib.retracements['0.5'], 150.0, 6, 'fib 0.5');
      assertAlmostEqual(fib.retracements['0.618'], 138.2, 6, 'fib 0.618');
      assertAlmostEqual(fib.extensions['1.618'], 261.8, 6, 'fib 1.618');
    },
  },
  {
    name: 'test_swings_non_repainting_boundary',
    fn: () => {
      const prices = [10, 11, 12, 15, 12, 11, 10, 9, 10, 11, 12];
      const candles: Candle[] = prices.map((p, i) => ({
        time: 1000 + i * 60,
        open: p,
        high: p + 0.5,
        low: p - 0.5,
        close: p,
        volume: 100,
      }));
      const sw = detectSwings(candles, 3, 3);
      assert.equal(sw.filter((s) => s.type === 'HIGH' && s.index === 3).length, 1);
      for (const s of sw) {
        assert.ok(s.index <= candles.length - 4, 'Swing must not repaint past right boundary');
      }
    },
  },
  {
    name: 'test_candlestick_engulfing_and_pin',
    fn: () => {
      const bars: Candle[] = [
        { time: 1, open: 105, high: 106, low: 103, close: 104, volume: 10 },
        { time: 2, open: 104, high: 104.5, low: 101.5, close: 102, volume: 10 },
        { time: 3, open: 101.8, high: 105.5, low: 101.5, close: 105.2, volume: 15 },
      ];
      const res = detectCandlestickPatterns(bars, 2.0);
      const names = res.detected.map((d) => d.name);
      assert.ok(names.includes('Bullish Engulfing'), `Expected Bullish Engulfing in ${names.join(', ')}`);
    },
  },
  {
    name: 'test_linear_regression',
    fn: () => {
      const vals = Array.from({ length: 10 }, (_, i) => 100.0 + 2.0 * i);
      const { slopePctPerBar, rSquared } = linearRegressionStats(vals);
      assert.ok(slopePctPerBar > 0, 'Expected positive regression slope');
      assertAlmostEqual(rSquared, 1.0, 8, 'r2');
    },
  },
  {
    name: 'test_full_snapshot_integrity',
    fn: () => {
      const candles: Candle[] = [];
      let price = 2600.0;
      for (let i = 0; i < 120; i++) {
        const drift = i < 70 ? 0.8 : -0.4;
        const wave = Math.sin(i * 0.4) * 3.5;
        const o = price;
        const c = price + drift + wave * 0.25;
        const h = Math.max(o, c) + 2.5;
        const l = Math.min(o, c) - 2.2;
        candles.push({ time: 1700000000 + i * 900, open: o, high: h, low: l, close: c, volume: 120 + i });
        price = c;
      }
      const snap = computeSnapshot(candles);
      assert.equal(snap.engineRuntime, 'typescript-native');
      assert.notEqual(snap.rsi14, null);
      assert.notEqual(snap.atr14, null);
      assert.notEqual(snap.adx14.adx, null);
      assert.ok(
        ['TRENDING_BULL', 'TRENDING_BEAR', 'RANGING_LOW_VOL', 'RANGING_HIGH_VOL', 'TRANSITIONAL_CHOP'].includes(
          snap.regime
        )
      );
      assert.ok(
        snap.detailedRegime &&
          [
            'TRENDING_BULLISH',
            'TRENDING_BEARISH',
            'SIDEWAYS',
            'HIGH_VOLATILITY',
            'LOW_VOLATILITY',
            'VOLATILITY_EXPANSION',
            'VOLATILITY_CONTRACTION',
            'UNCERTAIN_TRANSITIONING',
          ].includes(snap.detailedRegime)
      );
      assert.equal(snap.vwap.valid, true);
      assert.ok(snap.keyLevels && snap.keyLevels.pdh !== null);
      assert.ok(snap.smc.dealingRange !== null && snap.smc.dealingRange !== undefined);
    },
  },
  {
    name: 'test_outside_bar_and_momentum_candle',
    fn: () => {
      const bars: Candle[] = [
        { time: 1, open: 100, high: 101, low: 99, close: 100.5, volume: 10 },
        { time: 2, open: 100.5, high: 101.2, low: 99.8, close: 100.1, volume: 10 },
        { time: 3, open: 99.6, high: 103.5, low: 99.4, close: 103.3, volume: 30 },
      ];
      const res = detectCandlestickPatterns(bars, 1.5);
      const names = res.detected.map((d) => d.name);
      assert.ok(names.includes('Bullish Outside Bar'));
      assert.ok(names.includes('Bullish Momentum Candle'));
    },
  },
  {
    name: 'test_failed_bull_breakout_detection',
    fn: () => {
      const candles: Candle[] = Array.from({ length: 40 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 100.0,
        high: 101.0,
        low: 99.0,
        close: 100.2,
        volume: 100,
      }));
      candles.push({
        time: 1700000000 + 40 * 3600,
        open: 100.3,
        high: 102.4,
        low: 100.0,
        close: 100.5,
        volume: 220,
      });
      const snap = computeSnapshot(candles, false);
      assert.equal(snap.breakout.status, 'FAILED_BULL_BREAKOUT');
      assert.equal(snap.breakout.failedBreakout, 'FAILED_BULL_BREAKOUT');
      assert.equal(snap.breakout.candleClosedBeyond, false);
    },
  },
  {
    name: 'test_inverse_fvg_detection',
    fn: () => {
      const base = 100.0;
      const candles: Candle[] = Array.from({ length: 32 }, (_, i) => ({
        time: 1700000000 + i * 900,
        open: base,
        high: base + 0.5,
        low: base - 0.5,
        close: base + 0.1,
        volume: 50,
      }));
      candles.push({ time: 1700000000 + 32 * 900, open: 100.0, high: 100.5, low: 99.8, close: 100.4, volume: 60 });
      candles.push({ time: 1700000000 + 33 * 900, open: 100.5, high: 104.2, low: 100.5, close: 104.0, volume: 180 });
      candles.push({ time: 1700000000 + 34 * 900, open: 103.8, high: 104.5, low: 103.0, close: 103.4, volume: 90 });
      candles.push({ time: 1700000000 + 35 * 900, open: 103.2, high: 103.3, low: 99.0, close: 99.4, volume: 210 });
      const snap = computeSnapshot(candles, false);
      const ifvgs = snap.smc.inverseFairValueGaps ?? [];
      assert.ok(ifvgs.some((f) => f.type === 'BEARISH'));
    },
  },
  {
    name: 'test_dealing_range_ote_ordering',
    fn: () => {
      const candles: Candle[] = Array.from({ length: 50 }, (_, i) => {
        const p = 100.0 + (i < 25 ? i : 50 - i);
        return { time: 1700000000 + i * 900, open: p, high: p + 1, low: p - 1, close: p, volume: 50 };
      });
      const snap = computeSnapshot(candles, false);
      const dr = snap.smc.dealingRange;
      assert.ok(dr !== null && dr !== undefined);
      assert.ok(dr.low < dr.oteBullLow);
      assert.ok(dr.oteBullLow < dr.oteBullHigh);
      assert.ok(dr.oteBullHigh < dr.equilibrium);
      assert.ok(dr.equilibrium < dr.oteBearLow);
      assert.ok(dr.oteBearLow < dr.high);
    },
  },
  {
    name: 'test_pdh_pdl_and_pwh_pwl',
    fn: () => {
      const candles: Candle[] = [];
      const daySec = 86400;
      const start = 1700000000 - (1700000000 % daySec);
      for (let d = 0; d < 12; d++) {
        for (let h = 0; h < 4; h++) {
          const p = 2000.0 + d * 10.0 + h;
          candles.push({
            time: start + d * daySec + h * 14400,
            open: p,
            high: p + 5.0,
            low: p - 5.0,
            close: p + 1.0,
            volume: 100,
          });
        }
      }
      const snap = computeSnapshot(candles, false);
      const kl = snap.keyLevels;
      assert.ok(kl !== undefined);
      assert.notEqual(kl.pdh, null);
      assert.notEqual(kl.pdl, null);
      assert.ok(kl.pdh! > kl.pdl!);
      assert.notEqual(kl.pwh, null);
      assert.notEqual(kl.pwl, null);
    },
  },
  {
    name: 'test_insufficient_candles_rejected',
    fn: () => {
      const shortBars: Candle[] = Array.from({ length: 20 }, (_, i) => ({
        time: 1700000000 + i * 900,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 10,
      }));
      assert.throws(() => computeSnapshot(shortBars), /At least 30 candles/);
    },
  },
  {
    name: 'test_batch_snapshots_non_lookahead_causality',
    fn: () => {
      const candles: Candle[] = Array.from({ length: 80 }, (_, i) => {
        const p = 2600 + i * 0.6 + Math.sin(i * 0.3) * 2.0;
        return { time: 1700000000 + i * 900, open: p, high: p + 2, low: p - 2, close: p + 0.3, volume: 100 };
      });
      const batch = computeBatchSnapshots(candles, [55, 65]);
      // Modifying future candles[60..] must NOT alter snapshot[55]
      const altered = candles.map((c, idx) =>
        idx >= 60 ? { ...c, high: c.high + 50, close: c.close + 50 } : c
      );
      const batchAltered = computeBatchSnapshots(altered, [55]);
      assert.equal(batch['55'].lastClose, batchAltered['55'].lastClose);
      assert.equal(batch['55'].rsi14, batchAltered['55'].rsi14);
      assert.equal(batch['55'].adx14.adx, batchAltered['55'].adx14.adx);
    },
  },
  {
    name: 'test_strategy_chop_gates_no_trade_and_actionable_has_valid_levels',
    fn: () => {
      // Sideways tight chop must yield WAIT / NO_TRADE (never random BUY/SELL)
      const chopBars: Candle[] = Array.from({ length: 80 }, (_, i) => {
        const base = 2650 + (i % 2 === 0 ? 0.35 : -0.35);
        return {
          time: 1700000000 + i * 900,
          open: base,
          high: base + 0.9,
          low: base - 0.9,
          close: base + (i % 2 === 0 ? -0.2 : 0.2),
          volume: 80,
        };
      });
      const chopSnap = computeSnapshot(chopBars, false);
      const nowIso = new Date().toISOString();
      const dummyMeta: MarketDataMeta = {
        symbol: 'XAUUSD',
        timeframe: '15m',
        provider: 'Yahoo Finance',
        providerId: 'yahoo',
        mappedSymbol: 'GC=F',
        exchangeName: 'COMEX',
        timezone: 'UTC',
        currency: 'USD',
        bid: null,
        ask: null,
        spread: null,
        fetchedAt: nowIso,
        providerTimestamp: nowIso,
        localTimestamp: nowIso,
        lastCandleTime: nowIso,
        candleCount: chopBars.length,
        dataDelaySeconds: 600,
        dataAgeSeconds: 15,
        connectionStatus: 'CONNECTED',
        freshnessStatus: 'FRESH',
        isProxy: true,
        hasRealVolume: true,
        pricingDisclaimer: 'Test meta',
      };
      const chopConsensus = runConsensusEngine({
        symbol: 'XAUUSD',
        timeframe: '15m',
        meta: dummyMeta,
        snap: chopSnap,
        htfTimeframe: '1h',
        htfSnap: chopSnap,
        now: new Date('2025-02-04T14:00:00Z'), // London/NY overlap
      });
      assert.equal(chopConsensus.signal.direction, 'WAIT');
      assert.ok(
        ['NO_TRADE', 'NO TRADE', 'WAIT', 'WAIT FOR BUY CONFIRMATION', 'WAIT FOR SELL CONFIRMATION'].includes(
          chopConsensus.verdict
        ),
        `Expected non-actionable verdict on sideways chop, got ${chopConsensus.verdict}`
      );
      assert.equal(chopConsensus.engines.length, 6);
      // Historical probability must remain uncalibrated null when n < 15
      assert.equal(chopConsensus.signal.directionalProbability, null);
      if (chopConsensus.signal.signalQuality) {
        assert.equal(chopConsensus.signal.signalQuality.historicalProbability.value, null);
      }
    },
  },
  {
    name: 'test_secret_redaction',
    fn: () => {
      const leaked = 'Request failed for https://api.twelvedata.com/time_series?symbol=XAU/USD&apikey=secret_123456 with Bearer tok_987654';
      const cleaned = redactSecrets(leaked);
      assert.ok(!cleaned.includes('secret_123456'));
      assert.ok(!cleaned.includes('tok_987654'));
      assert.ok(cleaned.includes('[REDACTED]'));
    },
  },
  {
    name: 'test_seven_engines_execution_and_level_invariants',
    fn: () => {
      // Construct an uptrend with breakout -> shallow pullback -> bullish close
      const upBars: Candle[] = Array.from({ length: 90 }, (_, i) => {
        const trend = i < 70 ? 2600 + i * 0.6 : i < 82 ? 2642 + (i - 70) * 1.1 : i < 86 ? 2655 - (i - 82) * 0.9 : 2652 + (i - 85) * 1.4;
        return {
          time: 1700000000 + i * 900,
          open: trend - 0.5,
          high: trend + 1.2,
          low: trend - 1.1,
          close: trend + 0.6,
          volume: 120 + i * 2,
        };
      });
      const upSnap = computeSnapshot(upBars, false);
      const nowIso = new Date().toISOString();
      const dummyMeta: MarketDataMeta = {
        symbol: 'XAUUSD',
        timeframe: '15m',
        provider: 'Yahoo Finance',
        providerId: 'yahoo',
        mappedSymbol: 'GC=F',
        exchangeName: 'COMEX',
        timezone: 'UTC',
        currency: 'USD',
        bid: null,
        ask: null,
        spread: null,
        fetchedAt: nowIso,
        providerTimestamp: nowIso,
        localTimestamp: nowIso,
        lastCandleTime: nowIso,
        candleCount: upBars.length,
        dataDelaySeconds: 600,
        dataAgeSeconds: 15,
        connectionStatus: 'CONNECTED',
        freshnessStatus: 'FRESH',
        isProxy: true,
        hasRealVolume: true,
        pricingDisclaimer: 'Test meta',
      };
      const ctx = {
        symbol: 'XAUUSD',
        timeframe: '15m' as const,
        meta: dummyMeta,
        snap: upSnap,
        htfTimeframe: '1h' as const,
        htfSnap: upSnap,
        now: new Date('2025-02-04T14:00:00Z'),
      };

      for (const eid of ENGINE_IDS) {
        const sig = runSingleEngine(eid, ctx);
        assert.equal(sig.executionStatus, 'OK', `Engine ${eid} failed executionStatus check`);
        assert.equal(sig.executionError, undefined);
        assert.equal(sig.asset, 'XAUUSD');
        assert.equal(sig.timeframe, '15m');
        if (sig.direction === 'BUY') {
          assert.ok(sig.entryPrice !== null && sig.stopLoss !== null && sig.takeProfit1 !== null);
          assert.ok(sig.stopLoss < sig.entryPrice && sig.entryPrice < sig.takeProfit1);
        } else if (sig.direction === 'SELL') {
          assert.ok(sig.entryPrice !== null && sig.stopLoss !== null && sig.takeProfit1 !== null);
          assert.ok(sig.stopLoss > sig.entryPrice && sig.entryPrice > sig.takeProfit1);
        } else {
          assert.equal(sig.entryPrice, null);
          assert.equal(sig.stopLoss, null);
        }
      }

      const consensus = runConsensusEngine(ctx);
      assert.equal(consensus.engines.length, 6);
      assert.equal(consensus.signal.executionStatus, 'OK');
      assert.equal(consensus.agreement.totalEngines, 6);
      assert.ok(['BUY', 'SELL', 'WAIT'].includes(consensus.signal.direction));
      if (consensus.signal.direction === 'BUY') {
        assert.ok(
          consensus.signal.stopLoss! < consensus.signal.entryPrice! &&
            consensus.signal.entryPrice! < consensus.signal.takeProfit1! &&
            consensus.signal.takeProfit1! < consensus.signal.takeProfit2! &&
            consensus.signal.takeProfit2! < consensus.signal.takeProfit3!
        );
      } else if (consensus.signal.direction === 'SELL') {
        assert.ok(
          consensus.signal.stopLoss! > consensus.signal.entryPrice! &&
            consensus.signal.entryPrice! > consensus.signal.takeProfit1! &&
            consensus.signal.takeProfit1! > consensus.signal.takeProfit2! &&
            consensus.signal.takeProfit2! > consensus.signal.takeProfit3!
        );
      }
    },
  },
  {
    name: 'test_per_engine_error_isolation_and_consensus_guard',
    fn: () => {
      const bars: Candle[] = Array.from({ length: 70 }, (_, i) => ({
        time: 1700000000 + i * 900,
        open: 1.08 + i * 0.0004,
        high: 1.081 + i * 0.0004,
        low: 1.079 + i * 0.0004,
        close: 1.0805 + i * 0.0004,
        volume: 100,
      }));
      const snap = computeSnapshot(bars, false);
      const nowIso = new Date().toISOString();
      const dummyMeta: MarketDataMeta = {
        symbol: 'EURUSD',
        timeframe: '15m',
        provider: 'Twelve Data',
        providerId: 'twelvedata',
        mappedSymbol: 'EUR/USD',
        exchangeName: 'FX',
        timezone: 'UTC',
        currency: 'USD',
        bid: 1.108,
        ask: 1.1082,
        spread: 0.0002,
        fetchedAt: nowIso,
        providerTimestamp: nowIso,
        localTimestamp: nowIso,
        lastCandleTime: nowIso,
        candleCount: bars.length,
        dataDelaySeconds: 15,
        dataAgeSeconds: 15,
        connectionStatus: 'CONNECTED',
        freshnessStatus: 'FRESH',
        isProxy: false,
        hasRealVolume: false,
        pricingDisclaimer: 'Test meta',
      };
      const ctx = {
        symbol: 'EURUSD',
        timeframe: '15m' as const,
        meta: dummyMeta,
        snap,
        htfTimeframe: '1h' as const,
        htfSnap: snap,
        now: new Date('2025-02-04T14:00:00Z'),
      };
      const baseline = ENGINE_IDS.map((id) => runSingleEngine(id, ctx));

      // 1 isolated error still lets the remaining 5 engines vote cleanly
      const oneFailed = baseline.map((e, idx) =>
        idx === 0 ? { ...e, direction: 'WAIT' as const, executionStatus: 'ERROR' as const, executionError: 'Simulated single-engine failure' } : e
      );
      const partialRes = runConsensusEngine(ctx, oneFailed);
      assert.equal(partialRes.signal.executionStatus, 'OK');
      assert.equal(partialRes.engines[0].executionStatus, 'ERROR');

      // 4 isolated errors (< 3 healthy engines) must block consensus cleanly to NO TRADE
      const fourFailed = baseline.map((e, idx) =>
        idx < 4 ? { ...e, direction: 'WAIT' as const, executionStatus: 'ERROR' as const, executionError: 'Simulated cascade failure' } : e
      );
      const blockedRes = runConsensusEngine(ctx, fourFailed);
      assert.equal(blockedRes.verdict, 'WAIT');
      assert.equal(blockedRes.signal.tradeDecision, 'NO TRADE');
      assert.equal(blockedRes.signal.direction, 'WAIT');
      assert.equal(blockedRes.signal.executionStatus, 'ERROR');
    },
  },
  {
    name: 'test_risk_management_sizing_and_guardrails',
    fn: () => {
      // Valid EURUSD BUY position sizing (1% of $10,000 = $100 risk across 20 pips @ $10/pip = 0.50 lots)
      const validBuy = calculateRisk({
        symbol: 'EURUSD',
        direction: 'BUY',
        accountBalance: 10000,
        riskPerTradePct: 1.0,
        entryPrice: 1.0850,
        stopLoss: 1.0830,
        takeProfit1: 1.0890,
        leverage: 30,
        maxDailyLossPct: 3.0,
        dailyLossCurrentPct: 0.5,
        maxOpenRiskPct: 4.0,
        consecutiveLossesCurrent: 0,
        maxConsecutiveLosses: 3,
        openPositions: [],
      });
      assert.equal(validBuy.valid, true);
      assert.equal(validBuy.blockedByGuardrail, false);
      assertAlmostEqual(validBuy.recommendedLots, 0.50, 2, 'EURUSD lots');
      assertAlmostEqual(validBuy.rewardToRiskTp1, 2.0, 2, 'EURUSD TP1 RR');

      // Invalid BUY stop loss on wrong side (>= entry)
      const invalidSl = calculateRisk({
        symbol: 'XAUUSD',
        direction: 'BUY',
        accountBalance: 10000,
        riskPerTradePct: 0.5,
        entryPrice: 2650,
        stopLoss: 2660,
        takeProfit1: 2670,
        leverage: 20,
        maxDailyLossPct: 3.0,
        dailyLossCurrentPct: 0,
        maxOpenRiskPct: 3.0,
        consecutiveLossesCurrent: 0,
        maxConsecutiveLosses: 3,
        openPositions: [],
      });
      assert.equal(invalidSl.valid, false);
      assert.ok(invalidSl.errors.length > 0);
      assert.equal(invalidSl.recommendedLots, 0);

      // Daily loss limit & consecutive loss circuit breaker & duplicate exposure alert
      const halted = calculateRisk({
        symbol: 'EURUSD',
        direction: 'BUY',
        accountBalance: 10000,
        riskPerTradePct: 1.0,
        entryPrice: 1.0850,
        stopLoss: 1.0830,
        takeProfit1: 1.0890,
        leverage: 30,
        maxDailyLossPct: 3.0,
        dailyLossCurrentPct: 3.1,
        maxOpenRiskPct: 2.0,
        consecutiveLossesCurrent: 3,
        maxConsecutiveLosses: 3,
        openPositions: [{ symbol: 'EURUSD', direction: 'BUY', riskPct: 1.5 }],
      });
      assert.equal(halted.blockedByGuardrail, true);
      assert.ok(halted.guardrailReasons.length >= 3);
      assert.equal(halted.correlationAlerts[0]?.effectiveOverlap, 'DUPLICATE_EXPOSURE');
    },
  },
  {
    name: 'test_image_validation_and_magic_bytes',
    fn: () => {
      const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0]);
      const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
      const webpBuf = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);
      const fakeBuf = Buffer.from('<html>not an image payload</html>');

      assert.equal(validateImageMagicBytes(pngBuf, 'image/png').ok, true);
      assert.equal(validateImageMagicBytes(jpgBuf, 'image/jpg').normalizedMime, 'image/jpeg');
      assert.equal(validateImageMagicBytes(webpBuf, 'image/webp').ok, true);
      assert.equal(validateImageMagicBytes(Buffer.alloc(0), 'image/png').ok, false);
      assert.equal(validateImageMagicBytes(fakeBuf, 'image/png').ok, false);
    },
  },
  {
    name: 'test_signal_lifecycle_state_and_stale_revalidation',
    fn: () => {
      const bars: Candle[] = Array.from({ length: 85 }, (_, i) => {
        const trend = i < 65 ? 2600 + i * 0.6 : i < 78 ? 2640 + (i - 65) * 1.1 : 2652 + (i - 78) * 1.2;
        return {
          time: 1700000000 + i * 900,
          open: trend - 0.4,
          high: trend + 1.1,
          low: trend - 1.0,
          close: trend + 0.5,
          volume: 150,
        };
      });
      const snap = computeSnapshot(bars, false);
      const staleTime = new Date('2025-02-01T00:00:00Z').toISOString();
      const staleMeta: MarketDataMeta = {
        symbol: 'XAUUSD',
        timeframe: '15m',
        provider: 'Twelve Data',
        providerId: 'twelvedata',
        mappedSymbol: 'XAU/USD',
        exchangeName: 'FX Spot',
        timezone: 'UTC',
        currency: 'USD',
        bid: 2659.5,
        ask: 2660.1,
        spread: 0.6,
        fetchedAt: staleTime,
        providerTimestamp: staleTime,
        localTimestamp: new Date('2025-02-04T14:00:00Z').toISOString(),
        lastCandleTime: staleTime,
        candleCount: bars.length,
        dataDelaySeconds: 15,
        dataAgeSeconds: 300000,
        connectionStatus: 'DELAYED',
        freshnessStatus: 'STALE',
        isProxy: false,
        hasRealVolume: false,
        pricingDisclaimer: 'Stale test fixture',
      };
      const staleRes = runConsensusEngine({
        symbol: 'XAUUSD',
        timeframe: '15m',
        meta: staleMeta,
        snap,
        htfTimeframe: '1h',
        htfSnap: snap,
        now: new Date('2025-02-04T14:00:00Z'),
      });
      assert.equal(staleRes.signal.direction, 'WAIT');
      assert.equal(staleRes.signal.tradeDecision, 'NO TRADE');
      assert.equal(staleRes.signal.signalState, 'SIGNAL EXPIRED');
      assert.equal(staleRes.signal.entryPrice, null);
    },
  },
];

export function runAllQuantTests(): {
  passed: boolean;
  totalTests: number;
  durationSec: number;
  output: string;
} {
  const startNs = process.hrtime.bigint();
  const lines: string[] = [];
  let failures = 0;

  for (const tc of TEST_CASES) {
    try {
      tc.fn();
      lines.push(`${tc.name} (TypeScript Quantitative Suite) ... ok`);
    } catch (err) {
      failures += 1;
      const msg = err instanceof Error ? err.stack || err.message : String(err);
      lines.push(`${tc.name} (TypeScript Quantitative Suite) ... FAIL\n  ${msg}`);
    }
  }

  const elapsedSec = Number(process.hrtime.bigint() - startNs) / 1e9;
  const roundedSec = Number(elapsedSec.toFixed(3));
  lines.push('----------------------------------------------------------------------');
  lines.push(`Ran ${TEST_CASES.length} tests in ${roundedSec}s`);
  lines.push('');
  lines.push(failures === 0 ? 'OK' : `FAILED (failures=${failures})`);

  return {
    passed: failures === 0,
    totalTests: TEST_CASES.length,
    durationSec: roundedSec,
    output: lines.join('\n'),
  };
}

const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const res = runAllQuantTests();
  console.log(res.output);
  process.exit(res.passed ? 0 : 1);
}
