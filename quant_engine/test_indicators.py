"""
Unit tests verifying mathematical accuracy for every quantitative indicator in TRADEMASTER AI.
Run: python3 -m unittest discover -s quant_engine -v
"""

import math
import unittest
from indicators import (
    adx_wilder_series,
    atr_wilder_series,
    bollinger_bands_series,
    calculate_fibonacci,
    calculate_pivots,
    calculate_vwap,
    compute_snapshot,
    detect_candlestick_patterns,
    detect_swings,
    ema_series,
    linear_regression_stats,
    macd_series,
    rsi_wilder_series,
    sma_series,
    stochastic_series,
    true_range_series,
)


class TestQuantitativeIndicators(unittest.TestCase):
    def test_sma_exact(self):
        vals = [10, 20, 30, 40, 50]
        res = sma_series(vals, 3)
        self.assertEqual(res[:2], [None, None])
        self.assertAlmostEqual(res[2], 20.0, places=6)
        self.assertAlmostEqual(res[3], 30.0, places=6)
        self.assertAlmostEqual(res[4], 40.0, places=6)

    def test_ema_exact(self):
        vals = [22.27, 22.19, 22.08, 22.17, 22.18, 22.13, 22.23, 22.43, 22.24, 22.29, 22.15]
        res = ema_series(vals, 10)
        seed = sum(vals[:10]) / 10.0
        k = 2.0 / 11.0
        expected_10 = (vals[10] - seed) * k + seed
        self.assertAlmostEqual(res[9], seed, places=6)
        self.assertAlmostEqual(res[10], expected_10, places=6)

    def test_rsi_bounds_and_monotonic(self):
        up = [100.0 + i for i in range(30)]
        down = [130.0 - i for i in range(30)]
        flat = [100.0] * 30
        self.assertAlmostEqual(rsi_wilder_series(up, 14)[-1], 100.0, places=6)
        self.assertAlmostEqual(rsi_wilder_series(down, 14)[-1], 0.0, places=6)
        self.assertAlmostEqual(rsi_wilder_series(flat, 14)[-1], 100.0 if False else 50.0, places=6)

    def test_macd_identity(self):
        vals = [100.0 + math.sin(i * 0.2) * 5.0 + i * 0.15 for i in range(60)]
        line, sig, hist = macd_series(vals, 12, 26, 9)
        e12 = ema_series(vals, 12)
        e26 = ema_series(vals, 26)
        self.assertAlmostEqual(line[-1], e12[-1] - e26[-1], places=8)
        self.assertAlmostEqual(hist[-1], line[-1] - sig[-1], places=8)

    def test_true_range_and_atr(self):
        highs = [12, 15, 14, 16, 18]
        lows = [10, 11, 9, 13, 14]
        closes = [11, 14, 10, 15, 17]
        tr = true_range_series(highs, lows, closes)
        # Bar 0: 12-10=2, Bar 1: max(4, |15-11|=4, |11-11|=0)=4, Bar 2: max(5, 0, 5)=5, Bar 3: max(3, 6, 3)=6
        self.assertEqual(tr[:4], [2, 4, 5, 6])
        atr = atr_wilder_series(highs, lows, closes, 3)
        self.assertAlmostEqual(atr[2], (2 + 4 + 5) / 3.0, places=6)
        self.assertAlmostEqual(atr[3], (atr[2] * 2 + 6) / 3.0, places=6)

    def test_adx_trending_vs_flat(self):
        n = 50
        trend_h = [100 + i * 1.5 + 0.5 for i in range(n)]
        trend_l = [100 + i * 1.5 - 0.5 for i in range(n)]
        trend_c = [100 + i * 1.5 for i in range(n)]
        adx, pdi, mdi = adx_wilder_series(trend_h, trend_l, trend_c, 14)
        self.assertIsNotNone(adx[-1])
        self.assertGreater(adx[-1], 40.0)
        self.assertGreater(pdi[-1], mdi[-1])

    def test_bollinger_bands_exact(self):
        vals = [10.0, 12.0, 14.0, 16.0, 18.0]
        u, m, l = bollinger_bands_series(vals, 5, 2.0)
        self.assertAlmostEqual(m[-1], 14.0, places=6)
        expected_std = math.sqrt(8.0)
        self.assertAlmostEqual(u[-1], 14.0 + 2.0 * expected_std, places=6)
        self.assertAlmostEqual(l[-1], 14.0 - 2.0 * expected_std, places=6)

    def test_stochastic_exact_extremes(self):
        n = 25
        h = [100 + i for i in range(n)]
        l = [99 + i for i in range(n)]
        c = [100 + i for i in range(n)]
        k, d = stochastic_series(h, l, c, 14, 3, 3)
        self.assertAlmostEqual(k[-1], 100.0, places=6)
        self.assertAlmostEqual(d[-1], 100.0, places=6)

    def test_vwap_valid_and_missing_volume(self):
        bars = [
            {"time": 1700000000 + i * 900, "open": 100, "high": 102, "low": 98, "close": 100, "volume": 10}
            for i in range(4)
        ]
        res = calculate_vwap(bars)
        self.assertTrue(res["valid"])
        self.assertAlmostEqual(res["value"], 100.0, places=6)

        no_vol = [{**b, "volume": 0} for b in bars]
        self.assertFalse(calculate_vwap(no_vol)["valid"])

    def test_pivots_exact(self):
        p = calculate_pivots(2100.0, 2000.0, 2050.0)
        self.assertAlmostEqual(p["p"], 2050.0, places=6)
        self.assertAlmostEqual(p["r1"], 2100.0, places=6)
        self.assertAlmostEqual(p["s1"], 2000.0, places=6)
        self.assertAlmostEqual(p["r2"], 2150.0, places=6)
        self.assertAlmostEqual(p["s2"], 1950.0, places=6)

    def test_fibonacci_exact(self):
        fib = calculate_fibonacci(200.0, 100.0, "UPSWING")
        self.assertAlmostEqual(fib["retracements"]["0.5"], 150.0, places=6)
        self.assertAlmostEqual(fib["retracements"]["0.618"], 138.2, places=6)
        self.assertAlmostEqual(fib["extensions"]["1.618"], 261.8, places=6)

    def test_swings_non_repainting_boundary(self):
        candles = []
        prices = [10, 11, 12, 15, 12, 11, 10, 9, 10, 11, 12]
        for i, p in enumerate(prices):
            candles.append({"time": 1000 + i * 60, "open": p, "high": p + 0.5, "low": p - 0.5, "close": p, "volume": 100})
        sw = detect_swings(candles, 3, 3)
        self.assertEqual(len([s for s in sw if s["type"] == "HIGH" and s["index"] == 3]), 1)
        # No swing index may exceed len - right - 1
        for s in sw:
            self.assertLessEqual(s["index"], len(candles) - 4)

    def test_candlestick_engulfing_and_pin(self):
        bars = [
            {"time": 1, "open": 105, "high": 106, "low": 103, "close": 104, "volume": 10},
            {"time": 2, "open": 104, "high": 104.5, "low": 101.5, "close": 102, "volume": 10},
            {"time": 3, "open": 101.8, "high": 105.5, "low": 101.5, "close": 105.2, "volume": 15},
        ]
        res = detect_candlestick_patterns(bars, atr=2.0)
        names = [d["name"] for d in res["detected"]]
        self.assertIn("Bullish Engulfing", names)

    def test_linear_regression(self):
        vals = [100.0 + 2.0 * i for i in range(10)]
        slope_pct, r2 = linear_regression_stats(vals)
        self.assertGreater(slope_pct, 0)
        self.assertAlmostEqual(r2, 1.0, places=8)

    def test_full_snapshot_integrity(self):
        candles = []
        price = 2600.0
        for i in range(120):
            drift = 0.8 if i < 70 else -0.4
            wave = math.sin(i * 0.4) * 3.5
            o = price
            c = price + drift + wave * 0.25
            h = max(o, c) + 2.5
            l = min(o, c) - 2.2
            candles.append({"time": 1700000000 + i * 900, "open": o, "high": h, "low": l, "close": c, "volume": 120 + i})
            price = c
        snap = compute_snapshot(candles)
        self.assertEqual(snap["engineRuntime"], "python-3.11")
        self.assertIsNotNone(snap["rsi14"])
        self.assertIsNotNone(snap["atr14"])
        self.assertIsNotNone(snap["adx14"]["adx"])
        self.assertIn(snap["regime"], {"TRENDING_BULL", "TRENDING_BEAR", "RANGING_LOW_VOL", "RANGING_HIGH_VOL", "TRANSITIONAL_CHOP"})
        self.assertIn(
            snap["detailedRegime"],
            {
                "TRENDING_BULLISH",
                "TRENDING_BEARISH",
                "SIDEWAYS",
                "HIGH_VOLATILITY",
                "LOW_VOLATILITY",
                "VOLATILITY_EXPANSION",
                "VOLATILITY_CONTRACTION",
                "UNCERTAIN_TRANSITIONING",
            },
        )
        self.assertTrue(snap["vwap"]["valid"])
        self.assertIsNotNone(snap["keyLevels"]["pdh"])
        self.assertIsNotNone(snap["smc"]["dealingRange"])

    def test_outside_bar_and_momentum_candle(self):
        bars = [
            {"time": 1, "open": 100, "high": 101, "low": 99, "close": 100.5, "volume": 10},
            {"time": 2, "open": 100.5, "high": 101.2, "low": 99.8, "close": 100.1, "volume": 10},
            {"time": 3, "open": 99.6, "high": 103.5, "low": 99.4, "close": 103.3, "volume": 30},
        ]
        res = detect_candlestick_patterns(bars, atr=1.5)
        names = [d["name"] for d in res["detected"]]
        self.assertIn("Bullish Outside Bar", names)
        self.assertIn("Bullish Momentum Candle", names)

    def test_failed_bull_breakout_detection(self):
        candles = []
        for i in range(40):
            candles.append({
                "time": 1700000000 + i * 3600,
                "open": 100.0,
                "high": 101.0,
                "low": 99.0,
                "close": 100.2,
                "volume": 100,
            })
        # Final bar wicks above 101.0 Donchian high then closes back inside at 100.5
        candles.append({
            "time": 1700000000 + 40 * 3600,
            "open": 100.3,
            "high": 102.4,
            "low": 100.0,
            "close": 100.5,
            "volume": 220,
        })
        snap = compute_snapshot(candles, include_series=False)
        self.assertEqual(snap["breakout"]["status"], "FAILED_BULL_BREAKOUT")
        self.assertEqual(snap["breakout"]["failedBreakout"], "FAILED_BULL_BREAKOUT")
        self.assertFalse(snap["breakout"]["candleClosedBeyond"])

    def test_inverse_fvg_detection(self):
        candles = []
        base = 100.0
        for i in range(32):
            candles.append({
                "time": 1700000000 + i * 900,
                "open": base,
                "high": base + 0.5,
                "low": base - 0.5,
                "close": base + 0.1,
                "volume": 50,
            })
        # Create clear bullish FVG: bar 32 high=100.5, bar 33 impulse up, bar 34 low=103.0
        candles.append({"time": 1700000000 + 32 * 900, "open": 100.0, "high": 100.5, "low": 99.8, "close": 100.4, "volume": 60})
        candles.append({"time": 1700000000 + 33 * 900, "open": 100.5, "high": 104.2, "low": 100.5, "close": 104.0, "volume": 180})
        candles.append({"time": 1700000000 + 34 * 900, "open": 103.8, "high": 104.5, "low": 103.0, "close": 103.4, "volume": 90})
        # Close decisively below bullish FVG low (100.5) to invert into BEARISH IFVG
        candles.append({"time": 1700000000 + 35 * 900, "open": 103.2, "high": 103.3, "low": 99.0, "close": 99.4, "volume": 210})
        snap = compute_snapshot(candles, include_series=False)
        ifvgs = snap["smc"]["inverseFairValueGaps"]
        self.assertTrue(any(f["type"] == "BEARISH" for f in ifvgs))

    def test_dealing_range_ote_ordering(self):
        candles = []
        for i in range(50):
            p = 100.0 + (i if i < 25 else 50 - i)
            candles.append({"time": 1700000000 + i * 900, "open": p, "high": p + 1, "low": p - 1, "close": p, "volume": 50})
        snap = compute_snapshot(candles, include_series=False)
        dr = snap["smc"]["dealingRange"]
        self.assertIsNotNone(dr)
        self.assertLess(dr["low"], dr["oteBullLow"])
        self.assertLess(dr["oteBullLow"], dr["oteBullHigh"])
        self.assertLess(dr["oteBullHigh"], dr["equilibrium"])
        self.assertLess(dr["equilibrium"], dr["oteBearLow"])
        self.assertLess(dr["oteBearLow"], dr["high"])

    def test_pdh_pdl_and_pwh_pwl(self):
        candles = []
        day_sec = 86400
        start = 1700000000 - (1700000000 % day_sec)
        for d in range(12):
            for h in range(4):
                p = 2000.0 + d * 10.0 + h
                candles.append({
                    "time": start + d * day_sec + h * 14400,
                    "open": p,
                    "high": p + 5.0,
                    "low": p - 5.0,
                    "close": p + 1.0,
                    "volume": 100,
                })
        snap = compute_snapshot(candles, include_series=False)
        kl = snap["keyLevels"]
        self.assertIsNotNone(kl["pdh"])
        self.assertIsNotNone(kl["pdl"])
        self.assertGreater(kl["pdh"], kl["pdl"])
        self.assertIsNotNone(kl["pwh"])
        self.assertIsNotNone(kl["pwl"])


if __name__ == "__main__":
    unittest.main()
