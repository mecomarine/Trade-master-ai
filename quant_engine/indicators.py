"""
TRADEMASTER AI — Independent Quantitative Analysis Service (Python 3.11)
Pure standard-library mathematical implementations using textbook definitions.
No look-ahead bias: all rolling/fractal calculations respect chronological order.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Sequence, Tuple


def sma_series(values: Sequence[float], period: int) -> List[Optional[float]]:
    n = len(values)
    out: List[Optional[float]] = [None] * n
    if period <= 0 or n < period:
        return out
    window_sum = sum(values[:period])
    out[period - 1] = window_sum / period
    for i in range(period, n):
        window_sum += values[i] - values[i - period]
        out[i] = window_sum / period
    return out


def ema_series(values: Sequence[float], period: int) -> List[Optional[float]]:
    """Standard EMA seeded with initial SMA(period), multiplier k = 2 / (period + 1)."""
    n = len(values)
    out: List[Optional[float]] = [None] * n
    if period <= 0 or n < period:
        return out
    k = 2.0 / (period + 1.0)
    seed = sum(values[:period]) / period
    out[period - 1] = seed
    prev = seed
    for i in range(period, n):
        prev = (values[i] - prev) * k + prev
        out[i] = prev
    return out


def rsi_wilder_series(closes: Sequence[float], period: int = 14) -> List[Optional[float]]:
    """Welles Wilder's RSI using RMA smoothing."""
    n = len(closes)
    out: List[Optional[float]] = [None] * n
    if period <= 0 or n <= period:
        return out
    gains = 0.0
    losses = 0.0
    for i in range(1, period + 1):
        diff = closes[i] - closes[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses += -diff
    avg_gain = gains / period
    avg_loss = losses / period
    out[period] = 100.0 if avg_loss == 0 else 100.0 - (100.0 / (1.0 + avg_gain / avg_loss))
    for i in range(period + 1, n):
        diff = closes[i] - closes[i - 1]
        gain = diff if diff > 0 else 0.0
        loss = -diff if diff < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        if avg_loss == 0 and avg_gain == 0:
            out[i] = 50.0
        elif avg_loss == 0:
            out[i] = 100.0
        else:
            rs = avg_gain / avg_loss
            out[i] = 100.0 - (100.0 / (1.0 + rs))
    return out


def macd_series(
    closes: Sequence[float], fast: int = 12, slow: int = 26, signal: int = 9
) -> Tuple[List[Optional[float]], List[Optional[float]], List[Optional[float]]]:
    n = len(closes)
    ema_fast = ema_series(closes, fast)
    ema_slow = ema_series(closes, slow)
    line: List[Optional[float]] = [None] * n
    valid_indices: List[int] = []
    valid_vals: List[float] = []
    for i in range(n):
        if ema_fast[i] is not None and ema_slow[i] is not None:
            val = ema_fast[i] - ema_slow[i]  # type: ignore[operator]
            line[i] = val
            valid_indices.append(i)
            valid_vals.append(val)
    sig_compact = ema_series(valid_vals, signal)
    sig_line: List[Optional[float]] = [None] * n
    hist: List[Optional[float]] = [None] * n
    for idx, s_val in zip(valid_indices, sig_compact):
        sig_line[idx] = s_val
        if s_val is not None and line[idx] is not None:
            hist[idx] = line[idx] - s_val  # type: ignore[operator]
    return line, sig_line, hist


def true_range_series(
    highs: Sequence[float], lows: Sequence[float], closes: Sequence[float]
) -> List[float]:
    n = len(closes)
    if n == 0:
        return []
    tr = [highs[0] - lows[0]]
    for i in range(1, n):
        hl = highs[i] - lows[i]
        hc = abs(highs[i] - closes[i - 1])
        lc = abs(lows[i] - closes[i - 1])
        tr.append(max(hl, hc, lc))
    return tr


def atr_wilder_series(
    highs: Sequence[float], lows: Sequence[float], closes: Sequence[float], period: int = 14
) -> List[Optional[float]]:
    n = len(closes)
    out: List[Optional[float]] = [None] * n
    if period <= 0 or n < period:
        return out
    tr = true_range_series(highs, lows, closes)
    first_atr = sum(tr[:period]) / period
    out[period - 1] = first_atr
    prev = first_atr
    for i in range(period, n):
        prev = (prev * (period - 1) + tr[i]) / period
        out[i] = prev
    return out


def adx_wilder_series(
    highs: Sequence[float], lows: Sequence[float], closes: Sequence[float], period: int = 14
) -> Tuple[List[Optional[float]], List[Optional[float]], List[Optional[float]]]:
    n = len(closes)
    adx: List[Optional[float]] = [None] * n
    plus_di: List[Optional[float]] = [None] * n
    minus_di: List[Optional[float]] = [None] * n
    if n < period * 2:
        return adx, plus_di, minus_di

    tr = true_range_series(highs, lows, closes)
    plus_dm = [0.0] * n
    minus_dm = [0.0] * n
    for i in range(1, n):
        up = highs[i] - highs[i - 1]
        down = lows[i - 1] - lows[i]
        plus_dm[i] = up if (up > down and up > 0) else 0.0
        minus_dm[i] = down if (down > up and down > 0) else 0.0

    tr_s = sum(tr[1 : period + 1])
    pdm_s = sum(plus_dm[1 : period + 1])
    mdm_s = sum(minus_dm[1 : period + 1])

    dx_vals: List[float] = []
    for i in range(period, n):
        if i > period:
            tr_s = tr_s - (tr_s / period) + tr[i]
            pdm_s = pdm_s - (pdm_s / period) + plus_dm[i]
            mdm_s = mdm_s - (mdm_s / period) + minus_dm[i]
        pdi = (100.0 * pdm_s / tr_s) if tr_s > 0 else 0.0
        mdi = (100.0 * mdm_s / tr_s) if tr_s > 0 else 0.0
        plus_di[i] = pdi
        minus_di[i] = mdi
        denom = pdi + mdi
        dx = (100.0 * abs(pdi - mdi) / denom) if denom > 0 else 0.0
        dx_vals.append(dx)
        if len(dx_vals) == period:
            adx[i] = sum(dx_vals) / period
        elif len(dx_vals) > period and adx[i - 1] is not None:
            adx[i] = (adx[i - 1] * (period - 1) + dx) / period  # type: ignore[operator]
    return adx, plus_di, minus_di


def bollinger_bands_series(
    closes: Sequence[float], period: int = 20, mult: float = 2.0
) -> Tuple[List[Optional[float]], List[Optional[float]], List[Optional[float]]]:
    """Bollinger Bands using population standard deviation (ddof=0)."""
    n = len(closes)
    upper: List[Optional[float]] = [None] * n
    middle: List[Optional[float]] = [None] * n
    lower: List[Optional[float]] = [None] * n
    if period <= 0 or n < period:
        return upper, middle, lower
    for i in range(period - 1, n):
        win = closes[i - period + 1 : i + 1]
        mean = sum(win) / period
        var = sum((x - mean) ** 2 for x in win) / period
        std = math.sqrt(var)
        middle[i] = mean
        upper[i] = mean + mult * std
        lower[i] = mean - mult * std
    return upper, middle, lower


def stochastic_series(
    highs: Sequence[float],
    lows: Sequence[float],
    closes: Sequence[float],
    k_period: int = 14,
    smooth_k: int = 3,
    d_period: int = 3,
) -> Tuple[List[Optional[float]], List[Optional[float]]]:
    n = len(closes)
    raw_k: List[Optional[float]] = [None] * n
    for i in range(k_period - 1, n):
        hh = max(highs[i - k_period + 1 : i + 1])
        ll = min(lows[i - k_period + 1 : i + 1])
        rng = hh - ll
        raw_k[i] = 50.0 if rng == 0 else ((closes[i] - ll) / rng) * 100.0

    # Smooth K
    k_vals: List[Optional[float]] = [None] * n
    for i in range(n):
        if i >= k_period - 1 + smooth_k - 1:
            win = [raw_k[j] for j in range(i - smooth_k + 1, i + 1) if raw_k[j] is not None]
            if len(win) == smooth_k:
                k_vals[i] = sum(win) / smooth_k

    # Signal D
    d_vals: List[Optional[float]] = [None] * n
    for i in range(n):
        if i >= k_period - 1 + smooth_k - 1 + d_period - 1:
            win = [k_vals[j] for j in range(i - d_period + 1, i + 1) if k_vals[j] is not None]
            if len(win) == d_period:
                d_vals[i] = sum(win) / d_period
    return k_vals, d_vals


def calculate_vwap(candles: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    if not candles:
        return {"value": None, "valid": False, "note": "No candles provided."}
    # Session-anchored to latest UTC day (or all candles if daily/weekly)
    last_day = int(candles[-1]["time"]) // 86400
    session = [c for c in candles if int(c["time"]) // 86400 == last_day]
    if len(session) < 3:
        session = list(candles[-24:])
    cum_pv = 0.0
    cum_v = 0.0
    nonzero_bars = 0
    for c in session:
        v = float(c.get("volume", 0) or 0)
        if v > 0:
            nonzero_bars += 1
            tp = (float(c["high"]) + float(c["low"]) + float(c["close"])) / 3.0
            cum_pv += tp * v
            cum_v += v
    if cum_v <= 0 or nonzero_bars < max(2, len(session) // 3):
        return {
            "value": None,
            "valid": False,
            "note": "VWAP omitted: feed provides insufficient centralized exchange volume for this instrument.",
        }
    return {
        "value": round(cum_pv / cum_v, 6),
        "valid": True,
        "note": f"UTC session-anchored VWAP over {nonzero_bars} bars with non-zero reported volume.",
    }


def calculate_pivots(high: float, low: float, close: float) -> Dict[str, float]:
    p = (high + low + close) / 3.0
    r1 = 2.0 * p - low
    s1 = 2.0 * p - high
    r2 = p + (high - low)
    s2 = p - (high - low)
    r3 = high + 2.0 * (p - low)
    s3 = low - 2.0 * (high - p)
    return {"p": p, "r1": r1, "r2": r2, "r3": r3, "s1": s1, "s2": s2, "s3": s3}


def calculate_fibonacci(swing_high: float, swing_low: float, direction: str) -> Dict[str, Any]:
    diff = swing_high - swing_low
    if direction == "UPSWING":
        retr = {
            "0.236": swing_high - 0.236 * diff,
            "0.382": swing_high - 0.382 * diff,
            "0.5": swing_high - 0.5 * diff,
            "0.618": swing_high - 0.618 * diff,
            "0.786": swing_high - 0.786 * diff,
        }
        ext = {
            "1.272": swing_low + 1.272 * diff,
            "1.618": swing_low + 1.618 * diff,
            "2.0": swing_low + 2.0 * diff,
        }
    else:
        retr = {
            "0.236": swing_low + 0.236 * diff,
            "0.382": swing_low + 0.382 * diff,
            "0.5": swing_low + 0.5 * diff,
            "0.618": swing_low + 0.618 * diff,
            "0.786": swing_low + 0.786 * diff,
        }
        ext = {
            "1.272": swing_high - 1.272 * diff,
            "1.618": swing_high - 1.618 * diff,
            "2.0": swing_high - 2.0 * diff,
        }
    return {
        "direction": direction,
        "swingHigh": swing_high,
        "swingLow": swing_low,
        "retracements": retr,
        "extensions": ext,
    }


def detect_swings(
    candles: Sequence[Dict[str, Any]], left: int = 3, right: int = 3
) -> List[Dict[str, Any]]:
    """Confirmed non-repainting fractal swing points (stops at n - right)."""
    n = len(candles)
    swings: List[Dict[str, Any]] = []
    if n < left + right + 1:
        return swings
    for i in range(left, n - right):
        hi = float(candles[i]["high"])
        lo = float(candles[i]["low"])
        is_hi = all(hi > float(candles[j]["high"]) for j in range(i - left, i)) and all(
            hi >= float(candles[j]["high"]) for j in range(i + 1, i + right + 1)
        )
        is_lo = all(lo < float(candles[j]["low"]) for j in range(i - left, i)) and all(
            lo <= float(candles[j]["low"]) for j in range(i + 1, i + right + 1)
        )
        if is_hi:
            swings.append({"index": i, "time": int(candles[i]["time"]), "price": hi, "type": "HIGH"})
        if is_lo:
            swings.append({"index": i, "time": int(candles[i]["time"]), "price": lo, "type": "LOW"})
    return swings


def cluster_support_resistance(
    swings: Sequence[Dict[str, Any]], atr: float, last_close: float
) -> List[Dict[str, Any]]:
    tol = max(atr * 0.4, last_close * 0.0005)
    clusters: List[Dict[str, Any]] = []
    for s in swings[-60:]:
        p = float(s["price"])
        matched = None
        for cl in clusters:
            if abs(p - cl["level"]) <= tol:
                matched = cl
                break
        if matched is not None:
            matched["prices"].append(p)
            matched["level"] = sum(matched["prices"]) / len(matched["prices"])
            matched["zoneLow"] = min(matched["prices"]) - tol * 0.25
            matched["zoneHigh"] = max(matched["prices"]) + tol * 0.25
            matched["touches"] += 1
            matched["lastTouchIndex"] = max(matched["lastTouchIndex"], s["index"])
        else:
            clusters.append(
                {
                    "prices": [p],
                    "level": p,
                    "zoneLow": p - tol * 0.25,
                    "zoneHigh": p + tol * 0.25,
                    "touches": 1,
                    "lastTouchIndex": s["index"],
                }
            )
    results: List[Dict[str, Any]] = []
    for cl in clusters:
        ztype = "RESISTANCE" if cl["level"] >= last_close else "SUPPORT"
        results.append(
            {
                "type": ztype,
                "level": cl["level"],
                "zoneLow": cl["zoneLow"],
                "zoneHigh": cl["zoneHigh"],
                "touches": cl["touches"],
                "lastTouchIndex": cl["lastTouchIndex"],
            }
        )
    # Sort by proximity & touches
    supports = sorted(
        [r for r in results if r["type"] == "SUPPORT"],
        key=lambda r: (-r["touches"], abs(last_close - r["level"])),
    )[:4]
    resistances = sorted(
        [r for r in results if r["type"] == "RESISTANCE"],
        key=lambda r: (-r["touches"], abs(last_close - r["level"])),
    )[:4]
    return sorted(supports + resistances, key=lambda r: r["level"])


def linear_regression_stats(values: Sequence[float]) -> Tuple[float, float]:
    """Returns (slope_pct_per_bar, r_squared)."""
    n = len(values)
    if n < 3:
        return 0.0, 0.0
    mean_x = (n - 1) / 2.0
    mean_y = sum(values) / n
    if mean_y == 0:
        return 0.0, 0.0
    num = 0.0
    den_x = 0.0
    den_y = 0.0
    for i, y in enumerate(values):
        dx = i - mean_x
        dy = y - mean_y
        num += dx * dy
        den_x += dx * dx
        den_y += dy * dy
    if den_x == 0:
        return 0.0, 0.0
    slope = num / den_x
    r2 = (num * num) / (den_x * den_y) if den_y > 0 else 0.0
    return (slope / mean_y) * 100.0, r2


def detect_candlestick_patterns(candles: Sequence[Dict[str, Any]], atr: float) -> Dict[str, Any]:
    n = len(candles)
    detected: List[Dict[str, Any]] = []
    if n < 3:
        return {"detected": [], "upperWickRatio": 0.0, "lowerWickRatio": 0.0, "bodyRatio": 0.0}

    def metrics(c: Dict[str, Any]) -> Tuple[float, float, float, float, bool]:
        o, h, l, cl = float(c["open"]), float(c["high"]), float(c["low"]), float(c["close"])
        rng = max(h - l, 1e-12)
        body = abs(cl - o)
        upper = h - max(o, cl)
        lower = min(o, cl) - l
        return rng, body, upper, lower, cl >= o

    c0 = candles[-1]
    c1 = candles[-2]
    c2 = candles[-3]
    r0, b0, u0, l0, bull0 = metrics(c0)
    r1, b1, u1, l1, bull1 = metrics(c1)
    r2, b2, u2, l2, bull2 = metrics(c2)

    # Pin Bar / Hammer
    if l0 >= b0 * 2.0 and u0 <= r0 * 0.25 and r0 >= atr * 0.5:
        detected.append({"name": "Bullish Hammer / Rejection Pin", "bias": "BULLISH", "barOffset": 0, "strength": 0.8})
    if u0 >= b0 * 2.0 and l0 <= r0 * 0.25 and r0 >= atr * 0.5:
        detected.append({"name": "Shooting Star / Upper Rejection", "bias": "BEARISH", "barOffset": 0, "strength": 0.8})

    # Engulfing
    if bull0 and not bull1 and float(c0["close"]) > float(c1["open"]) and float(c0["open"]) <= float(c1["close"]) and b0 > b1 * 1.05:
        detected.append({"name": "Bullish Engulfing", "bias": "BULLISH", "barOffset": 0, "strength": 0.9})
    if not bull0 and bull1 and float(c0["close"]) < float(c1["open"]) and float(c0["open"]) >= float(c1["close"]) and b0 > b1 * 1.05:
        detected.append({"name": "Bearish Engulfing", "bias": "BEARISH", "barOffset": 0, "strength": 0.9})

    # Doji
    if b0 <= r0 * 0.12 and r0 > atr * 0.25:
        detected.append({"name": "Doji Indecision", "bias": "NEUTRAL", "barOffset": 0, "strength": 0.5})

    # Marubozu
    if b0 >= r0 * 0.8 and r0 >= atr * 0.9:
        detected.append({
            "name": "Bullish Marubozu" if bull0 else "Bearish Marubozu",
            "bias": "BULLISH" if bull0 else "BEARISH",
            "barOffset": 0,
            "strength": 0.85,
        })

    # Inside bar
    if float(c0["high"]) < float(c1["high"]) and float(c0["low"]) > float(c1["low"]):
        detected.append({"name": "Inside Bar Compression", "bias": "NEUTRAL", "barOffset": 0, "strength": 0.45})

    # Outside bar (range engulfs prior bar high & low)
    if float(c0["high"]) > float(c1["high"]) and float(c0["low"]) < float(c1["low"]) and r0 >= atr * 0.7:
        detected.append({
            "name": "Bullish Outside Bar" if bull0 else "Bearish Outside Bar",
            "bias": "BULLISH" if bull0 else "BEARISH",
            "barOffset": 0,
            "strength": 0.78,
        })

    # Momentum / Displacement candle
    if b0 >= atr * 1.25 and b0 >= r0 * 0.65:
        detected.append({
            "name": "Bullish Momentum Candle" if bull0 else "Bearish Momentum Candle",
            "bias": "BULLISH" if bull0 else "BEARISH",
            "barOffset": 0,
            "strength": 0.82,
        })

    # Morning / Evening Star
    if (not bull2 and b2 > atr * 0.6) and (b1 < b2 * 0.4) and (bull0 and float(c0["close"]) > (float(c2["open"]) + float(c2["close"])) / 2.0):
        detected.append({"name": "Morning Star", "bias": "BULLISH", "barOffset": 0, "strength": 0.92})
    if (bull2 and b2 > atr * 0.6) and (b1 < b2 * 0.4) and (not bull0 and float(c0["close"]) < (float(c2["open"]) + float(c2["close"])) / 2.0):
        detected.append({"name": "Evening Star", "bias": "BEARISH", "barOffset": 0, "strength": 0.92})

    return {
        "detected": detected,
        "upperWickRatio": round(u0 / r0, 3),
        "lowerWickRatio": round(l0 / r0, 3),
        "bodyRatio": round(b0 / r0, 3),
    }


def detect_chart_patterns(
    swings: Sequence[Dict[str, Any]], atr: float, last_close: float
) -> List[Dict[str, Any]]:
    patterns: List[Dict[str, Any]] = []
    highs = [s for s in swings if s["type"] == "HIGH"]
    lows = [s for s in swings if s["type"] == "LOW"]
    if len(highs) >= 2 and len(lows) >= 2:
        h1, h2 = highs[-2], highs[-1]
        l1, l2 = lows[-2], lows[-1]
        tol = max(atr * 0.45, last_close * 0.0012)
        if abs(h2["price"] - h1["price"]) <= tol and (h2["index"] - h1["index"]) >= 5:
            patterns.append({
                "name": "Double Top / Equal High Resistance",
                "bias": "BEARISH",
                "description": f"Two swing highs clustered near {((h1['price']+h2['price'])/2):.4f} separated by {h2['index']-h1['index']} bars.",
                "keyLevel": (h1["price"] + h2["price"]) / 2.0,
            })
        if abs(l2["price"] - l1["price"]) <= tol and (l2["index"] - l1["index"]) >= 5:
            patterns.append({
                "name": "Double Bottom / Equal Low Support",
                "bias": "BULLISH",
                "description": f"Two swing lows clustered near {((l1['price']+l2['price'])/2):.4f} separated by {l2['index']-l1['index']} bars.",
                "keyLevel": (l1["price"] + l2["price"]) / 2.0,
            })
        # Triangles
        if abs(h2["price"] - h1["price"]) <= tol and l2["price"] > l1["price"] + tol * 0.8:
            patterns.append({
                "name": "Ascending Triangle",
                "bias": "BULLISH",
                "description": "Flat resistance with rising higher lows compressing toward apex.",
                "keyLevel": max(h1["price"], h2["price"]),
            })
        elif abs(l2["price"] - l1["price"]) <= tol and h2["price"] < h1["price"] - tol * 0.8:
            patterns.append({
                "name": "Descending Triangle",
                "bias": "BEARISH",
                "description": "Flat support with declining lower highs compressing toward breakdown.",
                "keyLevel": min(l1["price"], l2["price"]),
            })
        elif h2["price"] < h1["price"] - tol * 0.5 and l2["price"] > l1["price"] + tol * 0.5:
            patterns.append({
                "name": "Symmetrical Compression Triangle",
                "bias": "NEUTRAL",
                "description": "Lower high + higher low volatility contraction; await confirmed break.",
                "keyLevel": (h2["price"] + l2["price"]) / 2.0,
            })
        elif h2["price"] > h1["price"] + tol * 0.5 and l2["price"] > l1["price"] + tol * 0.5:
            patterns.append({
                "name": "Ascending Channel (HH/HL)",
                "bias": "BULLISH",
                "description": "Rising swing structure maintaining higher highs and higher lows.",
                "keyLevel": l2["price"],
            })
        elif h2["price"] < h1["price"] - tol * 0.5 and l2["price"] < l1["price"] - tol * 0.5:
            patterns.append({
                "name": "Descending Channel (LH/LL)",
                "bias": "BEARISH",
                "description": "Declining swing structure maintaining lower highs and lower lows.",
                "keyLevel": h2["price"],
            })
    return patterns[:4]


def detect_smc(
    candles: Sequence[Dict[str, Any]], swings: Sequence[Dict[str, Any]], atr: float
) -> Dict[str, Any]:
    n = len(candles)
    highs = [s for s in swings if s["type"] == "HIGH"]
    lows = [s for s in swings if s["type"] == "LOW"]
    last_close = float(candles[-1]["close"])

    # Determine BOS / CHoCH from latest close relative to prior confirmed swing
    last_event = "NONE"
    last_event_level: Optional[float] = None
    last_event_time: Optional[int] = None
    prev_bias = "NEUTRAL"
    if len(highs) >= 2 and len(lows) >= 2:
        if highs[-1]["price"] > highs[-2]["price"] and lows[-1]["price"] >= lows[-2]["price"]:
            prev_bias = "BULLISH"
        elif lows[-1]["price"] < lows[-2]["price"] and highs[-1]["price"] <= highs[-2]["price"]:
            prev_bias = "BEARISH"

    if highs and lows:
        ref_hi = highs[-1]
        ref_lo = lows[-1]
        for i in range(max(ref_hi["index"], ref_lo["index"]) + 1, n):
            cl = float(candles[i]["close"])
            if cl > ref_hi["price"]:
                last_event = "BULLISH_CHOCH" if prev_bias == "BEARISH" else "BULLISH_BOS"
                last_event_level = ref_hi["price"]
                last_event_time = int(candles[i]["time"])
            elif cl < ref_lo["price"]:
                last_event = "BEARISH_CHOCH" if prev_bias == "BULLISH" else "BEARISH_BOS"
                last_event_level = ref_lo["price"]
                last_event_time = int(candles[i]["time"])

    # Fair Value Gaps (last 60 bars)
    fvgs: List[Dict[str, Any]] = []
    start_i = max(2, n - 60)
    min_gap = atr * 0.2
    for i in range(start_i, n):
        c_prev2 = candles[i - 2]
        c_curr = candles[i]
        # Bullish FVG: low[i] > high[i-2]
        if float(c_curr["low"]) - float(c_prev2["high"]) > min_gap:
            g_low = float(c_prev2["high"])
            g_high = float(c_curr["low"])
            mid = (g_low + g_high) / 2.0
            mitigated = any(float(candles[k]["low"]) <= mid for k in range(i + 1, n))
            fvgs.append({
                "type": "BULLISH",
                "index": i - 1,
                "time": int(candles[i - 1]["time"]),
                "gapLow": g_low,
                "gapHigh": g_high,
                "midpoint": mid,
                "sizeAtr": round((g_high - g_low) / max(atr, 1e-9), 2),
                "mitigated": mitigated,
            })
        # Bearish FVG: high[i] < low[i-2]
        elif float(c_prev2["low"]) - float(c_curr["high"]) > min_gap:
            g_low = float(c_curr["high"])
            g_high = float(c_prev2["low"])
            mid = (g_low + g_high) / 2.0
            mitigated = any(float(candles[k]["high"]) >= mid for k in range(i + 1, n))
            fvgs.append({
                "type": "BEARISH",
                "index": i - 1,
                "time": int(candles[i - 1]["time"]),
                "gapLow": g_low,
                "gapHigh": g_high,
                "midpoint": mid,
                "sizeAtr": round((g_high - g_low) / max(atr, 1e-9), 2),
                "mitigated": mitigated,
            })

    # Order Blocks (last opposing candle before >= 1.4 ATR impulsive move)
    order_blocks: List[Dict[str, Any]] = []
    ob_start = max(1, n - 70)
    for i in range(ob_start, n - 1):
        c_ob = candles[i]
        c_imp = candles[i + 1]
        ob_o, ob_c = float(c_ob["open"]), float(c_ob["close"])
        imp_move = float(c_imp["close"]) - float(c_imp["open"])
        if ob_c < ob_o and imp_move >= atr * 1.35:
            z_low, z_high = float(c_ob["low"]), float(c_ob["open"])
            mitigated = any(float(candles[k]["close"]) < z_low for k in range(i + 2, n))
            order_blocks.append({
                "type": "BULLISH",
                "index": i,
                "time": int(c_ob["time"]),
                "zoneLow": z_low,
                "zoneHigh": z_high,
                "displacementAtr": round(imp_move / max(atr, 1e-9), 2),
                "mitigated": mitigated,
            })
        elif ob_c > ob_o and -imp_move >= atr * 1.35:
            z_low, z_high = float(c_ob["open"]), float(c_ob["high"])
            mitigated = any(float(candles[k]["close"]) > z_high for k in range(i + 2, n))
            order_blocks.append({
                "type": "BEARISH",
                "index": i,
                "time": int(c_ob["time"]),
                "zoneLow": z_low,
                "zoneHigh": z_high,
                "displacementAtr": round((-imp_move) / max(atr, 1e-9), 2),
                "mitigated": mitigated,
            })

    # Liquidity pools & sweeps
    pools: List[Dict[str, Any]] = []
    tol = max(atr * 0.25, last_close * 0.0004)
    recent_sweep: Dict[str, Any] = {"type": "NONE", "level": None, "barsAgo": None}

    for s in highs[-6:]:
        same = [h for h in highs[-12:] if abs(h["price"] - s["price"]) <= tol]
        swept_idx = None
        for k in range(s["index"] + 1, n):
            if float(candles[k]["high"]) > s["price"] and float(candles[k]["close"]) < s["price"]:
                swept_idx = k
        pools.append({
            "type": "BSL",
            "level": s["price"],
            "touches": len(same),
            "swept": swept_idx is not None,
            "sweepIndex": swept_idx,
            "label": "Equal Highs BSL" if len(same) >= 2 else "Swing High BSL",
        })
        if swept_idx is not None and (n - 1 - swept_idx) <= 5:
            recent_sweep = {
                "type": "BSL_SWEEP_BEARISH",
                "level": s["price"],
                "barsAgo": n - 1 - swept_idx,
            }

    for s in lows[-6:]:
        same = [l for l in lows[-12:] if abs(l["price"] - s["price"]) <= tol]
        swept_idx = None
        for k in range(s["index"] + 1, n):
            if float(candles[k]["low"]) < s["price"] and float(candles[k]["close"]) > s["price"]:
                swept_idx = k
        pools.append({
            "type": "SSL",
            "level": s["price"],
            "touches": len(same),
            "swept": swept_idx is not None,
            "sweepIndex": swept_idx,
            "label": "Equal Lows SSL" if len(same) >= 2 else "Swing Low SSL",
        })
        if swept_idx is not None and (n - 1 - swept_idx) <= 5:
            if recent_sweep["barsAgo"] is None or (n - 1 - swept_idx) < recent_sweep["barsAgo"]:
                recent_sweep = {
                    "type": "SSL_SWEEP_BULLISH",
                    "level": s["price"],
                    "barsAgo": n - 1 - swept_idx,
                }

    # Deduplicate close pools
    dedup_pools: List[Dict[str, Any]] = []
    for p in pools:
        if not any(d["type"] == p["type"] and abs(d["level"] - p["level"]) <= tol for d in dedup_pools):
            dedup_pools.append(p)

    # Inverse Fair Value Gaps (IFVG): prior FVG closed decisively through and flipped polarity
    ifvgs: List[Dict[str, Any]] = []
    for f in fvgs:
        f_idx = f["index"] + 1
        if f["type"] == "BULLISH":
            inv_k = next((k for k in range(f_idx + 1, n) if float(candles[k]["close"]) < f["gapLow"]), None)
            if inv_k is not None and not any(float(candles[m]["close"]) > f["gapHigh"] for m in range(inv_k + 1, n)):
                ifvgs.append({
                    "type": "BEARISH",
                    "index": f["index"],
                    "time": f["time"],
                    "gapLow": f["gapLow"],
                    "gapHigh": f["gapHigh"],
                    "midpoint": f["midpoint"],
                    "invertedAtIndex": inv_k,
                })
        else:
            inv_k = next((k for k in range(f_idx + 1, n) if float(candles[k]["close"]) > f["gapHigh"]), None)
            if inv_k is not None and not any(float(candles[m]["close"]) < f["gapLow"] for m in range(inv_k + 1, n)):
                ifvgs.append({
                    "type": "BULLISH",
                    "index": f["index"],
                    "time": f["time"],
                    "gapLow": f["gapLow"],
                    "gapHigh": f["gapHigh"],
                    "midpoint": f["midpoint"],
                    "invertedAtIndex": inv_k,
                })

    # Breaker Blocks (failed order block swept/broken through with opposite polarity)
    # Mitigation Blocks (failed minor swing block without prior liquidity sweep)
    breaker_blocks: List[Dict[str, Any]] = []
    mitigation_blocks: List[Dict[str, Any]] = []
    for ob in order_blocks:
        if not ob["mitigated"]:
            continue
        if ob["type"] == "BULLISH" and last_close < ob["zoneLow"]:
            # Check if a prior high was swept before failing -> Breaker, else Mitigation
            swept_prior = any(p["type"] == "BSL" and p["swept"] for p in dedup_pools)
            if swept_prior:
                breaker_blocks.append({
                    "type": "BEARISH",
                    "index": ob["index"],
                    "time": ob["time"],
                    "zoneLow": ob["zoneLow"],
                    "zoneHigh": ob["zoneHigh"],
                    "originType": "BULLISH_OB_FAILED",
                })
            else:
                mitigation_blocks.append({
                    "type": "BEARISH",
                    "index": ob["index"],
                    "time": ob["time"],
                    "zoneLow": ob["zoneLow"],
                    "zoneHigh": ob["zoneHigh"],
                })
        elif ob["type"] == "BEARISH" and last_close > ob["zoneHigh"]:
            swept_prior = any(p["type"] == "SSL" and p["swept"] for p in dedup_pools)
            if swept_prior:
                breaker_blocks.append({
                    "type": "BULLISH",
                    "index": ob["index"],
                    "time": ob["time"],
                    "zoneLow": ob["zoneLow"],
                    "zoneHigh": ob["zoneHigh"],
                    "originType": "BEARISH_OB_FAILED",
                })
            else:
                mitigation_blocks.append({
                    "type": "BULLISH",
                    "index": ob["index"],
                    "time": ob["time"],
                    "zoneLow": ob["zoneLow"],
                    "zoneHigh": ob["zoneHigh"],
                })

    # Explicit Equal Highs (EQH) & Equal Lows (EQL)
    eq_highs = [round(p["level"], 6) for p in dedup_pools if p["type"] == "BSL" and p["touches"] >= 2]
    eq_lows = [round(p["level"], 6) for p in dedup_pools if p["type"] == "SSL" and p["touches"] >= 2]

    # Displacement check on latest 2 bars
    c_last = candles[-1]
    l_open, l_high, l_low, l_close = float(c_last["open"]), float(c_last["high"]), float(c_last["low"]), float(c_last["close"])
    l_rng = max(l_high - l_low, 1e-12)
    l_body = abs(l_close - l_open)
    body_atr = l_body / max(atr, 1e-9)
    close_pos_pct = ((l_close - l_low) / l_rng) * 100.0
    disp_dir = "NONE"
    if body_atr >= 1.35 and (l_body / l_rng) >= 0.65:
        if l_close > l_open and close_pos_pct >= 75.0:
            disp_dir = "BULLISH"
        elif l_close < l_open and close_pos_pct <= 25.0:
            disp_dir = "BEARISH"
    displacement = {
        "detected": disp_dir != "NONE",
        "direction": disp_dir,
        "bodyAtr": round(body_atr, 2),
        "closePositionPct": round(close_pos_pct, 1),
    }

    # Inducement (IDM): internal minor swing lying ahead of an unmitigated OB
    inducement: Dict[str, Any] = {"type": "NONE", "level": None, "swept": False, "note": "No active internal inducement ahead of OB."}
    active_obs = [ob for ob in order_blocks if not ob["mitigated"]]
    bull_obs = [ob for ob in active_obs if ob["type"] == "BULLISH" and ob["zoneHigh"] < last_close]
    bear_obs = [ob for ob in active_obs if ob["type"] == "BEARISH" and ob["zoneLow"] > last_close]
    if bull_obs and lows:
        ob_ref = bull_obs[-1]
        internal_lows = [s for s in lows if s["index"] > ob_ref["index"] and ob_ref["zoneHigh"] < s["price"] < last_close]
        if internal_lows:
            idm = internal_lows[-1]
            swept = any(float(candles[k]["low"]) < idm["price"] for k in range(idm["index"] + 1, n))
            inducement = {
                "type": "BULLISH_IDM",
                "level": idm["price"],
                "swept": swept,
                "note": f"Internal swing low inducement at {idm['price']:.5g} above bullish OB ({'swept' if swept else 'resting'}).",
            }
    elif bear_obs and highs:
        ob_ref = bear_obs[-1]
        internal_highs = [s for s in highs if s["index"] > ob_ref["index"] and last_close < s["price"] < ob_ref["zoneLow"]]
        if internal_highs:
            idm = internal_highs[-1]
            swept = any(float(candles[k]["high"]) > idm["price"] for k in range(idm["index"] + 1, n))
            inducement = {
                "type": "BEARISH_IDM",
                "level": idm["price"],
                "swept": swept,
                "note": f"Internal swing high inducement at {idm['price']:.5g} below bearish OB ({'swept' if swept else 'resting'}).",
            }

    # Premium / Discount & Dealing Range (with OTE 61.8% - 78.6%) over recent 50 bars
    look = candles[-min(50, n):]
    rng_hi = max(float(c["high"]) for c in look)
    rng_lo = min(float(c["low"]) for c in look)
    prem_disc = None
    dealing_range = None
    if rng_hi > rng_lo:
        span = rng_hi - rng_lo
        pct = ((last_close - rng_lo) / span) * 100.0
        zone = "PREMIUM" if pct >= 60 else ("DISCOUNT" if pct <= 40 else "EQUILIBRIUM")
        prem_disc = {"zone": zone, "pctInRange": round(pct, 1), "rangeHigh": rng_hi, "rangeLow": rng_lo}
        dealing_range = {
            "high": rng_hi,
            "low": rng_lo,
            "equilibrium": rng_lo + span * 0.5,
            "oteBullLow": rng_hi - span * 0.786,
            "oteBullHigh": rng_hi - span * 0.618,
            "oteBearLow": rng_lo + span * 0.618,
            "oteBearHigh": rng_lo + span * 0.786,
        }

    return {
        "lastEvent": last_event,
        "lastEventLevel": last_event_level,
        "lastEventTime": last_event_time,
        "orderBlocks": active_obs[-6:],
        "breakerBlocks": breaker_blocks[-4:],
        "mitigationBlocks": mitigation_blocks[-4:],
        "fairValueGaps": [f for f in fvgs if not f["mitigated"]][-8:],
        "inverseFairValueGaps": ifvgs[-4:],
        "liquidityPools": dedup_pools[-8:],
        "equalHighs": eq_highs[-4:],
        "equalLows": eq_lows[-4:],
        "recentSweep": recent_sweep,
        "displacement": displacement,
        "inducement": inducement,
        "dealingRange": dealing_range,
        "premiumDiscount": prem_disc,
    }


def compute_snapshot(candles: Sequence[Dict[str, Any]], include_series: bool = True) -> Dict[str, Any]:
    n = len(candles)
    if n < 30:
        raise ValueError(f"At least 30 candles required for quantitative snapshot; received {n}.")

    times = [int(c["time"]) for c in candles]
    highs = [float(c["high"]) for c in candles]
    lows = [float(c["low"]) for c in candles]
    closes = [float(c["close"]) for c in candles]
    last_close = closes[-1]

    e9 = ema_series(closes, 9)
    e20 = ema_series(closes, 20)
    e21 = ema_series(closes, 21)
    e50 = ema_series(closes, 50)
    e100 = ema_series(closes, 100)
    e200 = ema_series(closes, 200)

    s20 = sma_series(closes, 20)
    s50 = sma_series(closes, 50)
    s200 = sma_series(closes, 200)

    rsi = rsi_wilder_series(closes, 14)
    macd_l, macd_s, macd_h = macd_series(closes, 12, 26, 9)
    atr_s = atr_wilder_series(highs, lows, closes, 14)
    adx_s, pdi_s, mdi_s = adx_wilder_series(highs, lows, closes, 14)
    bb_u, bb_m, bb_l = bollinger_bands_series(closes, 20, 2.0)
    stoch_k, stoch_d = stochastic_series(highs, lows, closes, 14, 3, 3)

    atr_val = atr_s[-1] if atr_s[-1] is not None else max((highs[-1] - lows[-1]), last_close * 0.001)
    atr_pct = (atr_val / last_close) * 100.0 if last_close > 0 else 0.0
    valid_atrs = [x for x in atr_s[-min(100, n):] if x is not None]
    atr_rank = (sum(1 for x in valid_atrs if x <= atr_val) / len(valid_atrs) * 100.0) if valid_atrs else 50.0

    # Bollinger metrics & squeeze
    bw_pct: Optional[float] = None
    pct_b: Optional[float] = None
    squeeze = False
    if bb_u[-1] is not None and bb_l[-1] is not None and bb_m[-1] not in (None, 0):
        bw_pct = ((bb_u[-1] - bb_l[-1]) / bb_m[-1]) * 100.0  # type: ignore[operator]
        denom = bb_u[-1] - bb_l[-1]  # type: ignore[operator]
        pct_b = (last_close - bb_l[-1]) / denom if denom > 0 else 0.5  # type: ignore[operator]
        bws = [
            ((bb_u[i] - bb_l[i]) / bb_m[i]) * 100.0  # type: ignore[operator]
            for i in range(max(0, n - 60), n)
            if bb_u[i] is not None and bb_l[i] is not None and bb_m[i] not in (None, 0)
        ]
        if len(bws) >= 15:
            sorted_bw = sorted(bws)
            p20 = sorted_bw[int(len(sorted_bw) * 0.2)]
            squeeze = bw_pct <= p20

    # MACD crossover
    macd_cross = "NONE"
    if macd_h[-1] is not None and macd_h[-2] is not None:
        if macd_h[-2] <= 0 < macd_h[-1]:
            macd_cross = "BULLISH_CROSS"
        elif macd_h[-2] >= 0 > macd_h[-1]:
            macd_cross = "BEARISH_CROSS"

    # Swings & RSI divergence
    swings = detect_swings(candles, 3, 3)
    rsi_div = "NONE"
    sw_hi = [s for s in swings if s["type"] == "HIGH"]
    sw_lo = [s for s in swings if s["type"] == "LOW"]
    if len(sw_hi) >= 2:
        r1, r2 = rsi[sw_hi[-2]["index"]], rsi[sw_hi[-1]["index"]]
        if r1 is not None and r2 is not None and sw_hi[-1]["price"] > sw_hi[-2]["price"] and r2 < r1 - 2.0:
            rsi_div = "BEARISH"
    if len(sw_lo) >= 2:
        r1, r2 = rsi[sw_lo[-2]["index"]], rsi[sw_lo[-1]["index"]]
        if r1 is not None and r2 is not None and sw_lo[-1]["price"] < sw_lo[-2]["price"] and r2 > r1 + 2.0:
            rsi_div = "BULLISH"

    # Fibonacci from recent 60-bar major swing high & low
    fib_win = candles[-min(60, n):]
    hi_idx = max(range(len(fib_win)), key=lambda i: float(fib_win[i]["high"]))
    lo_idx = min(range(len(fib_win)), key=lambda i: float(fib_win[i]["low"]))
    fib_hi = float(fib_win[hi_idx]["high"])
    fib_lo = float(fib_win[lo_idx]["low"])
    fib = calculate_fibonacci(fib_hi, fib_lo, "UPSWING" if hi_idx > lo_idx else "DOWNSWING") if fib_hi > fib_lo else None

    # Floor pivots from previous UTC day (or prior 24 bars)
    last_day = times[-1] // 86400
    prev_day_bars = [c for c in candles if int(c["time"]) // 86400 == last_day - 1]
    if not prev_day_bars:
        prev_day_bars = list(candles[-min(25, n):-1])
    pivots = None
    if prev_day_bars:
        pivots = calculate_pivots(
            max(float(c["high"]) for c in prev_day_bars),
            min(float(c["low"]) for c in prev_day_bars),
            float(prev_day_bars[-1]["close"]),
        )

    sr = cluster_support_resistance(swings, atr_val, last_close)

    # Trend & structure sequence
    slope_pct, r2 = linear_regression_stats(closes[-min(30, n):])
    seq_parts: List[str] = []
    if len(sw_hi) >= 2:
        seq_parts.append("HH" if sw_hi[-1]["price"] > sw_hi[-2]["price"] else "LH")
    if len(sw_lo) >= 2:
        seq_parts.append("HL" if sw_lo[-1]["price"] > sw_lo[-2]["price"] else "LL")
    seq_str = "/".join(seq_parts) if seq_parts else "INSUFFICIENT"

    ema_align = "MIXED"
    if e20[-1] is not None and e50[-1] is not None:
        if e200[-1] is not None:
            if last_close > e20[-1] > e50[-1] > e200[-1]:  # type: ignore[operator]
                ema_align = "BULLISH_STACK"
            elif last_close < e20[-1] < e50[-1] < e200[-1]:  # type: ignore[operator]
                ema_align = "BEARISH_STACK"
        else:
            if last_close > e20[-1] > e50[-1]:  # type: ignore[operator]
                ema_align = "BULLISH_STACK"
            elif last_close < e20[-1] < e50[-1]:  # type: ignore[operator]
                ema_align = "BEARISH_STACK"

    trend_dir = "SIDEWAYS"
    if (ema_align == "BULLISH_STACK" or seq_str == "HH/HL") and slope_pct > 0.005:
        trend_dir = "BULLISH"
    elif (ema_align == "BEARISH_STACK" or seq_str == "LH/LL") and slope_pct < -0.005:
        trend_dir = "BEARISH"
    elif e20[-1] is not None and e50[-1] is not None:
        if e20[-1] > e50[-1] and last_close > e20[-1] and slope_pct > 0:  # type: ignore[operator]
            trend_dir = "BULLISH"
        elif e20[-1] < e50[-1] and last_close < e20[-1] and slope_pct < 0:  # type: ignore[operator]
            trend_dir = "BEARISH"

    # Volatility stats
    log_rets: List[float] = []
    for i in range(max(1, n - 20), n):
        if closes[i - 1] > 0 and closes[i] > 0:
            log_rets.append(math.log(closes[i] / closes[i - 1]))
    ret_std = 0.0
    if len(log_rets) >= 2:
        m_r = sum(log_rets) / len(log_rets)
        ret_std = math.sqrt(sum((x - m_r) ** 2 for x in log_rets) / (len(log_rets) - 1)) * 100.0
    bar_sec = max(60, times[-1] - times[-2]) if n >= 2 else 900
    bars_per_year = (252 * 24 * 3600) / bar_sec
    ann_vol = ret_std * math.sqrt(bars_per_year)
    vol_state = "LOW" if atr_rank < 25 else ("NORMAL" if atr_rank < 72 else ("HIGH" if atr_rank < 92 else "EXTREME"))
    range_to_atr = (highs[-1] - lows[-1]) / max(atr_val, 1e-9)

    # Previous-Day High/Low (PDH/PDL) & Previous-Week High/Low (PWH/PWL)
    pdh = max(float(c["high"]) for c in prev_day_bars) if prev_day_bars else None
    pdl = min(float(c["low"]) for c in prev_day_bars) if prev_day_bars else None
    last_week = times[-1] // (7 * 86400)
    prev_week_bars = [c for c in candles if int(c["time"]) // (7 * 86400) == last_week - 1]
    pwh = max(float(c["high"]) for c in prev_week_bars) if prev_week_bars else None
    pwl = min(float(c["low"]) for c in prev_week_bars) if prev_week_bars else None

    # Donchian 20-bar breakout, retest, failed breakout & consolidation (strictly causal)
    don_hi = max(highs[-21:-1]) if n >= 21 else None
    don_lo = min(lows[-21:-1]) if n >= 21 else None
    brk_status = "NONE"
    brk_level: Optional[float] = None
    candle_closed_beyond = False
    failed_brk = "NONE"
    if don_hi is not None and don_lo is not None:
        if last_close > don_hi:
            brk_status = "BULLISH_BREAKOUT"
            brk_level = don_hi
            candle_closed_beyond = True
        elif last_close < don_lo:
            brk_status = "BEARISH_BREAKOUT"
            brk_level = don_lo
            candle_closed_beyond = True
        elif highs[-1] > don_hi and last_close <= don_hi:
            brk_status = "FAILED_BULL_BREAKOUT"
            brk_level = don_hi
            failed_brk = "FAILED_BULL_BREAKOUT"
        elif lows[-1] < don_lo and last_close >= don_lo:
            brk_status = "FAILED_BEAR_BREAKOUT"
            brk_level = don_lo
            failed_brk = "FAILED_BEAR_BREAKOUT"
        elif n >= 24:
            prior_hi = max(highs[-24:-4])
            prior_lo = min(lows[-24:-4])
            if max(closes[-4:-1]) > prior_hi and lows[-1] <= prior_hi + atr_val * 0.25 and last_close >= prior_hi:
                brk_status = "BULLISH_RETEST"
                brk_level = prior_hi
            elif min(closes[-4:-1]) < prior_lo and highs[-1] >= prior_lo - atr_val * 0.25 and last_close <= prior_lo:
                brk_status = "BEARISH_RETEST"
                brk_level = prior_lo
            elif squeeze and (don_hi - don_lo) <= atr_val * 4.5:
                brk_status = "CONSOLIDATION"
                brk_level = (don_hi + don_lo) / 2.0

    # Regime classification (backward-compatible 5-state + full 8-state detailed regime)
    adx_val = adx_s[-1] or 0.0
    if adx_val >= 23 and trend_dir == "BULLISH":
        regime = "TRENDING_BULL"
    elif adx_val >= 23 and trend_dir == "BEARISH":
        regime = "TRENDING_BEAR"
    elif adx_val < 18 and (vol_state == "LOW" or squeeze):
        regime = "RANGING_LOW_VOL"
    elif adx_val < 18 and vol_state in ("HIGH", "EXTREME"):
        regime = "RANGING_HIGH_VOL"
    else:
        regime = "TRANSITIONAL_CHOP"

    atr_prev5 = atr_s[-6] if n >= 6 and atr_s[-6] is not None else atr_val
    vol_expanding = atr_prev5 > 0 and atr_val >= atr_prev5 * 1.18
    vol_contracting = atr_prev5 > 0 and atr_val <= atr_prev5 * 0.85

    regime_tags: List[str] = []
    if adx_val >= 23 and trend_dir == "BULLISH":
        regime_tags.append("TRENDING_BULLISH")
    elif adx_val >= 23 and trend_dir == "BEARISH":
        regime_tags.append("TRENDING_BEARISH")
    elif adx_val < 18:
        regime_tags.append("SIDEWAYS")
    else:
        regime_tags.append("UNCERTAIN_TRANSITIONING")

    if vol_state in ("HIGH", "EXTREME"):
        regime_tags.append("HIGH_VOLATILITY")
    elif vol_state == "LOW":
        regime_tags.append("LOW_VOLATILITY")
    if vol_expanding:
        regime_tags.append("VOLATILITY_EXPANSION")
    elif vol_contracting or squeeze:
        regime_tags.append("VOLATILITY_CONTRACTION")

    if adx_val >= 23 and trend_dir == "BULLISH":
        detailed_regime = "TRENDING_BULLISH"
    elif adx_val >= 23 and trend_dir == "BEARISH":
        detailed_regime = "TRENDING_BEARISH"
    elif vol_expanding and vol_state in ("HIGH", "EXTREME"):
        detailed_regime = "VOLATILITY_EXPANSION"
    elif vol_contracting or squeeze:
        detailed_regime = "VOLATILITY_CONTRACTION"
    elif vol_state in ("HIGH", "EXTREME"):
        detailed_regime = "HIGH_VOLATILITY"
    elif vol_state == "LOW" and adx_val < 18:
        detailed_regime = "LOW_VOLATILITY"
    elif adx_val < 18:
        detailed_regime = "SIDEWAYS"
    else:
        detailed_regime = "UNCERTAIN_TRANSITIONING"

    c_patterns = detect_candlestick_patterns(candles, atr_val)
    chart_pats = detect_chart_patterns(swings, atr_val, last_close)
    smc = detect_smc(candles, swings, atr_val)
    vwap = calculate_vwap(candles)

    ema20_ser: List[Dict[str, Any]] = []
    ema50_ser: List[Dict[str, Any]] = []
    ema200_ser: List[Dict[str, Any]] = []
    bb_ser: List[Dict[str, Any]] = []
    if include_series:
        for i in range(n):
            t = times[i]
            if e20[i] is not None:
                ema20_ser.append({"time": t, "value": round(e20[i], 6)})  # type: ignore[arg-type]
            if e50[i] is not None:
                ema50_ser.append({"time": t, "value": round(e50[i], 6)})  # type: ignore[arg-type]
            if e200[i] is not None:
                ema200_ser.append({"time": t, "value": round(e200[i], 6)})  # type: ignore[arg-type]
            if bb_u[i] is not None and bb_m[i] is not None and bb_l[i] is not None:
                bb_ser.append({
                    "time": t,
                    "upper": round(bb_u[i], 6),  # type: ignore[arg-type]
                    "middle": round(bb_m[i], 6),  # type: ignore[arg-type]
                    "lower": round(bb_l[i], 6),  # type: ignore[arg-type]
                })

    return {
        "engineRuntime": "python-3.11",
        "candleCount": n,
        "lastClose": last_close,
        "lastTime": times[-1],
        "ema": {
            "9": e9[-1],
            "20": e20[-1],
            "21": e21[-1],
            "50": e50[-1],
            "100": e100[-1],
            "200": e200[-1],
        },
        "emaPrev": {
            "9": e9[-2] if n >= 2 else None,
            "20": e20[-2] if n >= 2 else None,
            "50": e50[-2] if n >= 2 else None,
        },
        "emaSeries": {"ema20": ema20_ser, "ema50": ema50_ser, "ema200": ema200_ser},
        "sma": {"20": s20[-1], "50": s50[-1], "200": s200[-1]},
        "rsi14": round(rsi[-1], 2) if rsi[-1] is not None else None,
        "rsiPrev": round(rsi[-2], 2) if n >= 2 and rsi[-2] is not None else None,
        "rsiDivergence": rsi_div,
        "macd": {
            "line": macd_l[-1],
            "signal": macd_s[-1],
            "histogram": macd_h[-1],
            "prevHistogram": macd_h[-2] if n >= 2 else None,
            "crossover": macd_cross,
        },
        "atr14": atr_val,
        "atrPct": round(atr_pct, 4),
        "atrPercentile": round(atr_rank, 1),
        "adx14": {
            "adx": round(adx_s[-1], 2) if adx_s[-1] is not None else None,
            "plusDi": round(pdi_s[-1], 2) if pdi_s[-1] is not None else None,
            "minusDi": round(mdi_s[-1], 2) if mdi_s[-1] is not None else None,
        },
        "bollinger": {
            "upper": bb_u[-1],
            "middle": bb_m[-1],
            "lower": bb_l[-1],
            "bandwidthPct": round(bw_pct, 4) if bw_pct is not None else None,
            "percentB": round(pct_b, 4) if pct_b is not None else None,
            "squeeze": squeeze,
            "series": bb_ser,
        },
        "stochastic": {
            "k": round(stoch_k[-1], 2) if stoch_k[-1] is not None else None,
            "d": round(stoch_d[-1], 2) if stoch_d[-1] is not None else None,
            "prevK": round(stoch_k[-2], 2) if n >= 2 and stoch_k[-2] is not None else None,
            "prevD": round(stoch_d[-2], 2) if n >= 2 and stoch_d[-2] is not None else None,
        },
        "vwap": vwap,
        "fibonacci": fib,
        "pivots": pivots,
        "swings": swings[-24:],
        "supportResistance": sr,
        "trend": {
            "direction": trend_dir,
            "structureSequence": seq_str,
            "emaAlignment": ema_align,
            "linRegSlopePctPerBar": round(slope_pct, 5),
            "linRegR2": round(r2, 4),
        },
        "volatility": {
            "state": vol_state,
            "rollingReturnStdPct": round(ret_std, 4),
            "annualizedVolPct": round(ann_vol, 2),
            "rangeToAtrRatio": round(range_to_atr, 2),
        },
        "candlesticks": c_patterns,
        "breakout": {
            "status": brk_status,
            "donchianHigh20": don_hi,
            "donchianLow20": don_lo,
            "level": brk_level,
            "expansionRatio": round(range_to_atr, 2),
            "candleClosedBeyond": candle_closed_beyond,
            "failedBreakout": failed_brk,
        },
        "regime": regime,
        "detailedRegime": detailed_regime,
        "regimeTags": regime_tags,
        "keyLevels": {
            "pdh": pdh,
            "pdl": pdl,
            "pwh": pwh,
            "pwl": pwl,
            "dynamicEma20": e20[-1],
            "dynamicEma50": e50[-1],
            "dynamicEma100": e100[-1],
            "dynamicEma200": e200[-1],
        },
        "chartPatterns": chart_pats,
        "smc": smc,
    }
