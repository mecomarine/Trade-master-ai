import type { Candle, DetailedMarketRegime, MarketRegime, QuantSnapshot } from '../shared/types.ts';

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function smaSeries(values: readonly number[], period: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n < period) return out;
  let windowSum = 0;
  for (let i = 0; i < period; i++) {
    windowSum += values[i];
  }
  out[period - 1] = windowSum / period;
  for (let i = period; i < n; i++) {
    windowSum += values[i] - values[i - period];
    out[i] = windowSum / period;
  }
  return out;
}

export function emaSeries(values: readonly number[], period: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n < period) return out;
  const k = 2.0 / (period + 1.0);
  let seed = 0;
  for (let i = 0; i < period; i++) {
    seed += values[i];
  }
  seed /= period;
  out[period - 1] = seed;
  let prev = seed;
  for (let i = period; i < n; i++) {
    prev = (values[i] - prev) * k + prev;
    out[i] = prev;
  }
  return out;
}

export function rsiWilderSeries(closes: readonly number[], period = 14): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n <= period) return out;

  let gains = 0.0;
  let losses = 0.0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += -diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100.0 : 100.0 - 100.0 / (1.0 + avgGain / avgLoss);

  for (let i = period + 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0.0;
    const loss = diff < 0 ? -diff : 0.0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    if (avgLoss === 0 && avgGain === 0) {
      out[i] = 50.0;
    } else if (avgLoss === 0) {
      out[i] = 100.0;
    } else {
      const rs = avgGain / avgLoss;
      out[i] = 100.0 - 100.0 / (1.0 + rs);
    }
  }
  return out;
}

export function macdSeries(
  closes: readonly number[],
  fast = 12,
  slow = 26,
  signal = 9
): {
  line: Array<number | null>;
  signalLine: Array<number | null>;
  histogram: Array<number | null>;
} {
  const n = closes.length;
  const emaFast = emaSeries(closes, fast);
  const emaSlow = emaSeries(closes, slow);
  const line: Array<number | null> = new Array(n).fill(null);
  const validIndices: number[] = [];
  const validVals: number[] = [];

  for (let i = 0; i < n; i++) {
    const f = emaFast[i];
    const s = emaSlow[i];
    if (f !== null && s !== null) {
      const val = f - s;
      line[i] = val;
      validIndices.push(i);
      validVals.push(val);
    }
  }

  const sigCompact = emaSeries(validVals, signal);
  const signalLine: Array<number | null> = new Array(n).fill(null);
  const histogram: Array<number | null> = new Array(n).fill(null);

  for (let k = 0; k < validIndices.length; k++) {
    const idx = validIndices[k];
    const sVal = sigCompact[k];
    signalLine[idx] = sVal;
    const lVal = line[idx];
    if (sVal !== null && lVal !== null) {
      histogram[idx] = lVal - sVal;
    }
  }

  return { line, signalLine, histogram };
}

export function trueRangeSeries(
  highs: readonly number[],
  lows: readonly number[],
  closes: readonly number[]
): number[] {
  const n = closes.length;
  if (n === 0) return [];
  const tr: number[] = [highs[0] - lows[0]];
  for (let i = 1; i < n; i++) {
    const hl = highs[i] - lows[i];
    const hc = Math.abs(highs[i] - closes[i - 1]);
    const lc = Math.abs(lows[i] - closes[i - 1]);
    tr.push(Math.max(hl, hc, lc));
  }
  return tr;
}

export function atrWilderSeries(
  highs: readonly number[],
  lows: readonly number[],
  closes: readonly number[],
  period = 14
): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n < period) return out;
  const tr = trueRangeSeries(highs, lows, closes);
  let sumFirst = 0;
  for (let i = 0; i < period; i++) {
    sumFirst += tr[i];
  }
  const firstAtr = sumFirst / period;
  out[period - 1] = firstAtr;
  let prev = firstAtr;
  for (let i = period; i < n; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

export function adxWilderSeries(
  highs: readonly number[],
  lows: readonly number[],
  closes: readonly number[],
  period = 14
): {
  adx: Array<number | null>;
  plusDi: Array<number | null>;
  minusDi: Array<number | null>;
} {
  const n = closes.length;
  const adx: Array<number | null> = new Array(n).fill(null);
  const plusDi: Array<number | null> = new Array(n).fill(null);
  const minusDi: Array<number | null> = new Array(n).fill(null);
  if (n < period * 2) return { adx, plusDi, minusDi };

  const tr = trueRangeSeries(highs, lows, closes);
  const plusDm = new Array<number>(n).fill(0.0);
  const minusDm = new Array<number>(n).fill(0.0);

  for (let i = 1; i < n; i++) {
    const up = highs[i] - highs[i - 1];
    const down = lows[i - 1] - lows[i];
    plusDm[i] = up > down && up > 0 ? up : 0.0;
    minusDm[i] = down > up && down > 0 ? down : 0.0;
  }

  let trS = 0;
  let pdmS = 0;
  let mdmS = 0;
  for (let i = 1; i <= period; i++) {
    trS += tr[i];
    pdmS += plusDm[i];
    mdmS += minusDm[i];
  }

  const dxVals: number[] = [];
  for (let i = period; i < n; i++) {
    if (i > period) {
      trS = trS - trS / period + tr[i];
      pdmS = pdmS - pdmS / period + plusDm[i];
      mdmS = mdmS - mdmS / period + minusDm[i];
    }
    const pdi = trS > 0 ? (100.0 * pdmS) / trS : 0.0;
    const mdi = trS > 0 ? (100.0 * mdmS) / trS : 0.0;
    plusDi[i] = pdi;
    minusDi[i] = mdi;
    const denom = pdi + mdi;
    const dx = denom > 0 ? (100.0 * Math.abs(pdi - mdi)) / denom : 0.0;
    dxVals.push(dx);
    if (dxVals.length === period) {
      adx[i] = dxVals.reduce((a, b) => a + b, 0) / period;
    } else if (dxVals.length > period && adx[i - 1] !== null) {
      adx[i] = (adx[i - 1]! * (period - 1) + dx) / period;
    }
  }

  return { adx, plusDi, minusDi };
}

export function bollingerBandsSeries(
  closes: readonly number[],
  period = 20,
  mult = 2.0
): {
  upper: Array<number | null>;
  middle: Array<number | null>;
  lower: Array<number | null>;
} {
  const n = closes.length;
  const upper: Array<number | null> = new Array(n).fill(null);
  const middle: Array<number | null> = new Array(n).fill(null);
  const lower: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n < period) return { upper, middle, lower };

  for (let i = period - 1; i < n; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += closes[j];
    }
    const mean = sum / period;
    let varSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = closes[j] - mean;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / period);
    middle[i] = mean;
    upper[i] = mean + mult * std;
    lower[i] = mean - mult * std;
  }

  return { upper, middle, lower };
}

export function stochasticSeries(
  highs: readonly number[],
  lows: readonly number[],
  closes: readonly number[],
  kPeriod = 14,
  smoothK = 3,
  dPeriod = 3
): {
  k: Array<number | null>;
  d: Array<number | null>;
} {
  const n = closes.length;
  const rawK: Array<number | null> = new Array(n).fill(null);
  for (let i = kPeriod - 1; i < n; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (highs[j] > hh) hh = highs[j];
      if (lows[j] < ll) ll = lows[j];
    }
    const rng = hh - ll;
    rawK[i] = rng === 0 ? 50.0 : ((closes[i] - ll) / rng) * 100.0;
  }

  const kVals: Array<number | null> = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (i >= kPeriod - 1 + smoothK - 1) {
      const win: number[] = [];
      for (let j = i - smoothK + 1; j <= i; j++) {
        if (rawK[j] !== null) win.push(rawK[j]!);
      }
      if (win.length === smoothK) {
        kVals[i] = win.reduce((a, b) => a + b, 0) / smoothK;
      }
    }
  }

  const dVals: Array<number | null> = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (i >= kPeriod - 1 + smoothK - 1 + dPeriod - 1) {
      const win: number[] = [];
      for (let j = i - dPeriod + 1; j <= i; j++) {
        if (kVals[j] !== null) win.push(kVals[j]!);
      }
      if (win.length === dPeriod) {
        dVals[i] = win.reduce((a, b) => a + b, 0) / dPeriod;
      }
    }
  }

  return { k: kVals, d: dVals };
}

export function calculateVwap(candles: readonly Candle[]): QuantSnapshot['vwap'] {
  if (!candles.length) {
    return { value: null, valid: false, note: 'No candles provided.' };
  }
  const lastDay = Math.floor(Math.trunc(candles[candles.length - 1].time) / 86400);
  let session = candles.filter((c) => Math.floor(Math.trunc(c.time) / 86400) === lastDay);
  if (session.length < 3) {
    session = candles.slice(-24);
  }

  let cumPv = 0.0;
  let cumV = 0.0;
  let nonzeroBars = 0;
  for (const c of session) {
    const v = Number(c.volume || 0);
    if (v > 0) {
      nonzeroBars++;
      const tp = (c.high + c.low + c.close) / 3.0;
      cumPv += tp * v;
      cumV += v;
    }
  }

  if (cumV <= 0 || nonzeroBars < Math.max(2, Math.floor(session.length / 3))) {
    return {
      value: null,
      valid: false,
      note: 'VWAP omitted: feed provides insufficient centralized exchange volume for this instrument.',
    };
  }

  return {
    value: roundTo(cumPv / cumV, 6),
    valid: true,
    note: `UTC session-anchored VWAP over ${nonzeroBars} bars with non-zero reported volume.`,
  };
}

export function calculatePivots(high: number, low: number, close: number) {
  const p = (high + low + close) / 3.0;
  const r1 = 2.0 * p - low;
  const s1 = 2.0 * p - high;
  const r2 = p + (high - low);
  const s2 = p - (high - low);
  const r3 = high + 2.0 * (p - low);
  const s3 = low - 2.0 * (high - p);
  return { p, r1, r2, r3, s1, s2, s3 };
}

export function calculateFibonacci(
  swingHigh: number,
  swingLow: number,
  direction: 'UPSWING' | 'DOWNSWING'
): NonNullable<QuantSnapshot['fibonacci']> {
  const diff = swingHigh - swingLow;
  if (direction === 'UPSWING') {
    return {
      direction,
      swingHigh,
      swingLow,
      retracements: {
        '0.236': swingHigh - 0.236 * diff,
        '0.382': swingHigh - 0.382 * diff,
        '0.5': swingHigh - 0.5 * diff,
        '0.618': swingHigh - 0.618 * diff,
        '0.786': swingHigh - 0.786 * diff,
      },
      extensions: {
        '1.272': swingLow + 1.272 * diff,
        '1.618': swingLow + 1.618 * diff,
        '2.0': swingLow + 2.0 * diff,
      },
    };
  }
  return {
    direction,
    swingHigh,
    swingLow,
    retracements: {
      '0.236': swingLow + 0.236 * diff,
      '0.382': swingLow + 0.382 * diff,
      '0.5': swingLow + 0.5 * diff,
      '0.618': swingLow + 0.618 * diff,
      '0.786': swingLow + 0.786 * diff,
    },
    extensions: {
      '1.272': swingHigh - 1.272 * diff,
      '1.618': swingHigh - 1.618 * diff,
      '2.0': swingHigh - 2.0 * diff,
    },
  };
}

export function detectSwings(
  candles: readonly Candle[],
  left = 3,
  right = 3
): QuantSnapshot['swings'] {
  const n = candles.length;
  const swings: QuantSnapshot['swings'] = [];
  if (n < left + right + 1) return swings;

  for (let i = left; i < n - right; i++) {
    const hi = candles[i].high;
    const lo = candles[i].low;
    let isHi = true;
    let isLo = true;

    for (let j = i - left; j < i; j++) {
      if (!(hi > candles[j].high)) isHi = false;
      if (!(lo < candles[j].low)) isLo = false;
      if (!isHi && !isLo) break;
    }
    if (isHi || isLo) {
      for (let j = i + 1; j <= i + right; j++) {
        if (!(hi >= candles[j].high)) isHi = false;
        if (!(lo <= candles[j].low)) isLo = false;
        if (!isHi && !isLo) break;
      }
    }

    if (isHi) {
      swings.push({ index: i, time: Math.trunc(candles[i].time), price: hi, type: 'HIGH' });
    }
    if (isLo) {
      swings.push({ index: i, time: Math.trunc(candles[i].time), price: lo, type: 'LOW' });
    }
  }
  return swings;
}

export function clusterSupportResistance(
  swings: QuantSnapshot['swings'],
  atr: number,
  lastClose: number
): QuantSnapshot['supportResistance'] {
  const tol = Math.max(atr * 0.4, lastClose * 0.0005);
  const clusters: Array<{
    prices: number[];
    level: number;
    zoneLow: number;
    zoneHigh: number;
    touches: number;
    lastTouchIndex: number;
  }> = [];

  for (const s of swings.slice(-60)) {
    const p = s.price;
    const matched = clusters.find((cl) => Math.abs(p - cl.level) <= tol);
    if (matched) {
      matched.prices.push(p);
      matched.level = matched.prices.reduce((a, b) => a + b, 0) / matched.prices.length;
      matched.zoneLow = Math.min(...matched.prices) - tol * 0.25;
      matched.zoneHigh = Math.max(...matched.prices) + tol * 0.25;
      matched.touches += 1;
      matched.lastTouchIndex = Math.max(matched.lastTouchIndex, s.index);
    } else {
      clusters.push({
        prices: [p],
        level: p,
        zoneLow: p - tol * 0.25,
        zoneHigh: p + tol * 0.25,
        touches: 1,
        lastTouchIndex: s.index,
      });
    }
  }

  const results: QuantSnapshot['supportResistance'] = clusters.map((cl) => ({
    type: cl.level >= lastClose ? 'RESISTANCE' : 'SUPPORT',
    level: cl.level,
    zoneLow: cl.zoneLow,
    zoneHigh: cl.zoneHigh,
    touches: cl.touches,
    lastTouchIndex: cl.lastTouchIndex,
  }));

  const supports = results
    .filter((r) => r.type === 'SUPPORT')
    .sort((a, b) => {
      if (b.touches !== a.touches) return b.touches - a.touches;
      return Math.abs(lastClose - a.level) - Math.abs(lastClose - b.level);
    })
    .slice(0, 4);

  const resistances = results
    .filter((r) => r.type === 'RESISTANCE')
    .sort((a, b) => {
      if (b.touches !== a.touches) return b.touches - a.touches;
      return Math.abs(lastClose - a.level) - Math.abs(lastClose - b.level);
    })
    .slice(0, 4);

  return [...supports, ...resistances].sort((a, b) => a.level - b.level);
}

export function linearRegressionStats(values: readonly number[]): {
  slopePctPerBar: number;
  rSquared: number;
} {
  const n = values.length;
  if (n < 3) return { slopePctPerBar: 0.0, rSquared: 0.0 };
  const meanX = (n - 1) / 2.0;
  const meanY = values.reduce((a, b) => a + b, 0) / n;
  if (meanY === 0) return { slopePctPerBar: 0.0, rSquared: 0.0 };

  let num = 0.0;
  let denX = 0.0;
  let denY = 0.0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    const dy = values[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0) return { slopePctPerBar: 0.0, rSquared: 0.0 };
  const slope = num / denX;
  const r2 = denY > 0 ? (num * num) / (denX * denY) : 0.0;
  return { slopePctPerBar: (slope / meanY) * 100.0, rSquared: r2 };
}

export function detectCandlestickPatterns(
  candles: readonly Candle[],
  atr: number
): QuantSnapshot['candlesticks'] {
  const n = candles.length;
  const detected: QuantSnapshot['candlesticks']['detected'] = [];
  if (n < 3) {
    return { detected: [], upperWickRatio: 0.0, lowerWickRatio: 0.0, bodyRatio: 0.0 };
  }

  const metrics = (c: Candle) => {
    const { open: o, high: h, low: l, close: cl } = c;
    const rng = Math.max(h - l, 1e-12);
    const body = Math.abs(cl - o);
    const upper = h - Math.max(o, cl);
    const lower = Math.min(o, cl) - l;
    return { rng, body, upper, lower, bull: cl >= o };
  };

  const c0 = candles[n - 1];
  const c1 = candles[n - 2];
  const c2 = candles[n - 3];
  const m0 = metrics(c0);
  const m1 = metrics(c1);
  const m2 = metrics(c2);

  // Pin Bar / Hammer
  if (m0.lower >= m0.body * 2.0 && m0.upper <= m0.rng * 0.25 && m0.rng >= atr * 0.5) {
    detected.push({
      name: 'Bullish Hammer / Rejection Pin',
      bias: 'BULLISH',
      barOffset: 0,
      strength: 0.8,
    });
  }
  if (m0.upper >= m0.body * 2.0 && m0.lower <= m0.rng * 0.25 && m0.rng >= atr * 0.5) {
    detected.push({
      name: 'Shooting Star / Upper Rejection',
      bias: 'BEARISH',
      barOffset: 0,
      strength: 0.8,
    });
  }

  // Engulfing
  if (m0.bull && !m1.bull && c0.close > c1.open && c0.open <= c1.close && m0.body > m1.body * 1.05) {
    detected.push({ name: 'Bullish Engulfing', bias: 'BULLISH', barOffset: 0, strength: 0.9 });
  }
  if (!m0.bull && m1.bull && c0.close < c1.open && c0.open >= c1.close && m0.body > m1.body * 1.05) {
    detected.push({ name: 'Bearish Engulfing', bias: 'BEARISH', barOffset: 0, strength: 0.9 });
  }

  // Doji
  if (m0.body <= m0.rng * 0.12 && m0.rng > atr * 0.25) {
    detected.push({ name: 'Doji Indecision', bias: 'NEUTRAL', barOffset: 0, strength: 0.5 });
  }

  // Marubozu
  if (m0.body >= m0.rng * 0.8 && m0.rng >= atr * 0.9) {
    detected.push({
      name: m0.bull ? 'Bullish Marubozu' : 'Bearish Marubozu',
      bias: m0.bull ? 'BULLISH' : 'BEARISH',
      barOffset: 0,
      strength: 0.85,
    });
  }

  // Inside bar
  if (c0.high < c1.high && c0.low > c1.low) {
    detected.push({ name: 'Inside Bar Compression', bias: 'NEUTRAL', barOffset: 0, strength: 0.45 });
  }

  // Outside bar (range engulfs prior bar high & low)
  if (c0.high > c1.high && c0.low < c1.low && m0.rng >= atr * 0.7) {
    detected.push({
      name: m0.bull ? 'Bullish Outside Bar' : 'Bearish Outside Bar',
      bias: m0.bull ? 'BULLISH' : 'BEARISH',
      barOffset: 0,
      strength: 0.78,
    });
  }

  // Momentum / Displacement candle
  if (m0.body >= atr * 1.25 && m0.body >= m0.rng * 0.65) {
    detected.push({
      name: m0.bull ? 'Bullish Momentum Candle' : 'Bearish Momentum Candle',
      bias: m0.bull ? 'BULLISH' : 'BEARISH',
      barOffset: 0,
      strength: 0.82,
    });
  }

  // Morning / Evening Star
  if (!m2.bull && m2.body > atr * 0.6 && m1.body < m2.body * 0.4 && m0.bull && c0.close > (c2.open + c2.close) / 2.0) {
    detected.push({ name: 'Morning Star', bias: 'BULLISH', barOffset: 0, strength: 0.92 });
  }
  if (m2.bull && m2.body > atr * 0.6 && m1.body < m2.body * 0.4 && !m0.bull && c0.close < (c2.open + c2.close) / 2.0) {
    detected.push({ name: 'Evening Star', bias: 'BEARISH', barOffset: 0, strength: 0.92 });
  }

  return {
    detected,
    upperWickRatio: roundTo(m0.upper / m0.rng, 3),
    lowerWickRatio: roundTo(m0.lower / m0.rng, 3),
    bodyRatio: roundTo(m0.body / m0.rng, 3),
  };
}

export function detectChartPatterns(
  swings: QuantSnapshot['swings'],
  atr: number,
  lastClose: number
): QuantSnapshot['chartPatterns'] {
  const patterns: QuantSnapshot['chartPatterns'] = [];
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');

  if (highs.length >= 2 && lows.length >= 2) {
    const h1 = highs[highs.length - 2];
    const h2 = highs[highs.length - 1];
    const l1 = lows[lows.length - 2];
    const l2 = lows[lows.length - 1];
    const tol = Math.max(atr * 0.45, lastClose * 0.0012);

    if (Math.abs(h2.price - h1.price) <= tol && h2.index - h1.index >= 5) {
      patterns.push({
        name: 'Double Top / Equal High Resistance',
        bias: 'BEARISH',
        description: `Two swing highs clustered near ${((h1.price + h2.price) / 2.0).toFixed(4)} separated by ${h2.index - h1.index} bars.`,
        keyLevel: (h1.price + h2.price) / 2.0,
      });
    }
    if (Math.abs(l2.price - l1.price) <= tol && l2.index - l1.index >= 5) {
      patterns.push({
        name: 'Double Bottom / Equal Low Support',
        bias: 'BULLISH',
        description: `Two swing lows clustered near ${((l1.price + l2.price) / 2.0).toFixed(4)} separated by ${l2.index - l1.index} bars.`,
        keyLevel: (l1.price + l2.price) / 2.0,
      });
    }

    if (Math.abs(h2.price - h1.price) <= tol && l2.price > l1.price + tol * 0.8) {
      patterns.push({
        name: 'Ascending Triangle',
        bias: 'BULLISH',
        description: 'Flat resistance with rising higher lows compressing toward apex.',
        keyLevel: Math.max(h1.price, h2.price),
      });
    } else if (Math.abs(l2.price - l1.price) <= tol && h2.price < h1.price - tol * 0.8) {
      patterns.push({
        name: 'Descending Triangle',
        bias: 'BEARISH',
        description: 'Flat support with declining lower highs compressing toward breakdown.',
        keyLevel: Math.min(l1.price, l2.price),
      });
    } else if (h2.price < h1.price - tol * 0.5 && l2.price > l1.price + tol * 0.5) {
      patterns.push({
        name: 'Symmetrical Compression Triangle',
        bias: 'NEUTRAL',
        description: 'Lower high + higher low volatility contraction; await confirmed break.',
        keyLevel: (h2.price + l2.price) / 2.0,
      });
    } else if (h2.price > h1.price + tol * 0.5 && l2.price > l1.price + tol * 0.5) {
      patterns.push({
        name: 'Ascending Channel (HH/HL)',
        bias: 'BULLISH',
        description: 'Rising swing structure maintaining higher highs and higher lows.',
        keyLevel: l2.price,
      });
    } else if (h2.price < h1.price - tol * 0.5 && l2.price < l1.price - tol * 0.5) {
      patterns.push({
        name: 'Descending Channel (LH/LL)',
        bias: 'BEARISH',
        description: 'Declining swing structure maintaining lower highs and lower lows.',
        keyLevel: h2.price,
      });
    }
  }
  return patterns.slice(0, 4);
}

export function detectSmc(
  candles: readonly Candle[],
  swings: QuantSnapshot['swings'],
  atr: number
): QuantSnapshot['smc'] {
  const n = candles.length;
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');
  const lastClose = candles[n - 1].close;

  // BOS / CHoCH
  let lastEvent: QuantSnapshot['smc']['lastEvent'] = 'NONE';
  let lastEventLevel: number | null = null;
  let lastEventTime: number | null = null;
  let prevBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';

  if (highs.length >= 2 && lows.length >= 2) {
    if (
      highs[highs.length - 1].price > highs[highs.length - 2].price &&
      lows[lows.length - 1].price >= lows[lows.length - 2].price
    ) {
      prevBias = 'BULLISH';
    } else if (
      lows[lows.length - 1].price < lows[lows.length - 2].price &&
      highs[highs.length - 1].price <= highs[highs.length - 2].price
    ) {
      prevBias = 'BEARISH';
    }
  }

  if (highs.length && lows.length) {
    const refHi = highs[highs.length - 1];
    const refLo = lows[lows.length - 1];
    for (let i = Math.max(refHi.index, refLo.index) + 1; i < n; i++) {
      const cl = candles[i].close;
      if (cl > refHi.price) {
        lastEvent = prevBias === 'BEARISH' ? 'BULLISH_CHOCH' : 'BULLISH_BOS';
        lastEventLevel = refHi.price;
        lastEventTime = Math.trunc(candles[i].time);
      } else if (cl < refLo.price) {
        lastEvent = prevBias === 'BULLISH' ? 'BEARISH_CHOCH' : 'BEARISH_BOS';
        lastEventLevel = refLo.price;
        lastEventTime = Math.trunc(candles[i].time);
      }
    }
  }

  // Fair Value Gaps (last 60 bars)
  const fvgs: NonNullable<QuantSnapshot['smc']['fairValueGaps']> = [];
  const startI = Math.max(2, n - 60);
  const minGap = atr * 0.2;
  for (let i = startI; i < n; i++) {
    const cPrev2 = candles[i - 2];
    const cCurr = candles[i];
    if (cCurr.low - cPrev2.high > minGap) {
      const gLow = cPrev2.high;
      const gHigh = cCurr.low;
      const mid = (gLow + gHigh) / 2.0;
      let mitigated = false;
      for (let k = i + 1; k < n; k++) {
        if (candles[k].low <= mid) {
          mitigated = true;
          break;
        }
      }
      fvgs.push({
        type: 'BULLISH',
        index: i - 1,
        time: Math.trunc(candles[i - 1].time),
        gapLow: gLow,
        gapHigh: gHigh,
        midpoint: mid,
        sizeAtr: roundTo((gHigh - gLow) / Math.max(atr, 1e-9), 2),
        mitigated,
      });
    } else if (cPrev2.low - cCurr.high > minGap) {
      const gLow = cCurr.high;
      const gHigh = cPrev2.low;
      const mid = (gLow + gHigh) / 2.0;
      let mitigated = false;
      for (let k = i + 1; k < n; k++) {
        if (candles[k].high >= mid) {
          mitigated = true;
          break;
        }
      }
      fvgs.push({
        type: 'BEARISH',
        index: i - 1,
        time: Math.trunc(candles[i - 1].time),
        gapLow: gLow,
        gapHigh: gHigh,
        midpoint: mid,
        sizeAtr: roundTo((gHigh - gLow) / Math.max(atr, 1e-9), 2),
        mitigated,
      });
    }
  }

  // Order Blocks (last opposing candle before >= 1.35 ATR impulsive move)
  const orderBlocks: QuantSnapshot['smc']['orderBlocks'] = [];
  const obStart = Math.max(1, n - 70);
  for (let i = obStart; i < n - 1; i++) {
    const cOb = candles[i];
    const cImp = candles[i + 1];
    const obO = cOb.open;
    const obC = cOb.close;
    const impMove = cImp.close - cImp.open;

    if (obC < obO && impMove >= atr * 1.35) {
      const zLow = cOb.low;
      const zHigh = cOb.open;
      let mitigated = false;
      for (let k = i + 2; k < n; k++) {
        if (candles[k].close < zLow) {
          mitigated = true;
          break;
        }
      }
      orderBlocks.push({
        type: 'BULLISH',
        index: i,
        time: Math.trunc(cOb.time),
        zoneLow: zLow,
        zoneHigh: zHigh,
        displacementAtr: roundTo(impMove / Math.max(atr, 1e-9), 2),
        mitigated,
      });
    } else if (obC > obO && -impMove >= atr * 1.35) {
      const zLow = cOb.open;
      const zHigh = cOb.high;
      let mitigated = false;
      for (let k = i + 2; k < n; k++) {
        if (candles[k].close > zHigh) {
          mitigated = true;
          break;
        }
      }
      orderBlocks.push({
        type: 'BEARISH',
        index: i,
        time: Math.trunc(cOb.time),
        zoneLow: zLow,
        zoneHigh: zHigh,
        displacementAtr: roundTo(-impMove / Math.max(atr, 1e-9), 2),
        mitigated,
      });
    }
  }

  // Liquidity pools & sweeps
  const pools: QuantSnapshot['smc']['liquidityPools'] = [];
  const tol = Math.max(atr * 0.25, lastClose * 0.0004);
  let recentSweep: QuantSnapshot['smc']['recentSweep'] = {
    type: 'NONE',
    level: null,
    barsAgo: null,
  };

  for (const s of highs.slice(-6)) {
    const same = highs.slice(-12).filter((h) => Math.abs(h.price - s.price) <= tol);
    let sweptIdx: number | null = null;
    for (let k = s.index + 1; k < n; k++) {
      if (candles[k].high > s.price && candles[k].close < s.price) {
        sweptIdx = k;
      }
    }
    pools.push({
      type: 'BSL',
      level: s.price,
      touches: same.length,
      swept: sweptIdx !== null,
      sweepIndex: sweptIdx,
      label: same.length >= 2 ? 'Equal Highs BSL' : 'Swing High BSL',
    });
    if (sweptIdx !== null && n - 1 - sweptIdx <= 5) {
      recentSweep = {
        type: 'BSL_SWEEP_BEARISH',
        level: s.price,
        barsAgo: n - 1 - sweptIdx,
      };
    }
  }

  for (const s of lows.slice(-6)) {
    const same = lows.slice(-12).filter((l) => Math.abs(l.price - s.price) <= tol);
    let sweptIdx: number | null = null;
    for (let k = s.index + 1; k < n; k++) {
      if (candles[k].low < s.price && candles[k].close > s.price) {
        sweptIdx = k;
      }
    }
    pools.push({
      type: 'SSL',
      level: s.price,
      touches: same.length,
      swept: sweptIdx !== null,
      sweepIndex: sweptIdx,
      label: same.length >= 2 ? 'Equal Lows SSL' : 'Swing Low SSL',
    });
    if (sweptIdx !== null && n - 1 - sweptIdx <= 5) {
      if (recentSweep.barsAgo === null || n - 1 - sweptIdx < recentSweep.barsAgo) {
        recentSweep = {
          type: 'SSL_SWEEP_BULLISH',
          level: s.price,
          barsAgo: n - 1 - sweptIdx,
        };
      }
    }
  }

  const dedupPools: QuantSnapshot['smc']['liquidityPools'] = [];
  for (const p of pools) {
    if (!dedupPools.some((d) => d.type === p.type && Math.abs(d.level - p.level) <= tol)) {
      dedupPools.push(p);
    }
  }

  // Inverse Fair Value Gaps (IFVG)
  const ifvgs: NonNullable<QuantSnapshot['smc']['inverseFairValueGaps']> = [];
  for (const f of fvgs) {
    const fIdx = f.index + 1;
    if (f.type === 'BULLISH') {
      let invK: number | null = null;
      for (let k = fIdx + 1; k < n; k++) {
        if (candles[k].close < f.gapLow) {
          invK = k;
          break;
        }
      }
      if (invK !== null) {
        let invalidatedBack = false;
        for (let m = invK + 1; m < n; m++) {
          if (candles[m].close > f.gapHigh) {
            invalidatedBack = true;
            break;
          }
        }
        if (!invalidatedBack) {
          ifvgs.push({
            type: 'BEARISH',
            index: f.index,
            time: f.time,
            gapLow: f.gapLow,
            gapHigh: f.gapHigh,
            midpoint: f.midpoint,
            invertedAtIndex: invK,
          });
        }
      }
    } else {
      let invK: number | null = null;
      for (let k = fIdx + 1; k < n; k++) {
        if (candles[k].close > f.gapHigh) {
          invK = k;
          break;
        }
      }
      if (invK !== null) {
        let invalidatedBack = false;
        for (let m = invK + 1; m < n; m++) {
          if (candles[m].close < f.gapLow) {
            invalidatedBack = true;
            break;
          }
        }
        if (!invalidatedBack) {
          ifvgs.push({
            type: 'BULLISH',
            index: f.index,
            time: f.time,
            gapLow: f.gapLow,
            gapHigh: f.gapHigh,
            midpoint: f.midpoint,
            invertedAtIndex: invK,
          });
        }
      }
    }
  }

  // Breaker & Mitigation Blocks
  const breakerBlocks: NonNullable<QuantSnapshot['smc']['breakerBlocks']> = [];
  const mitigationBlocks: NonNullable<QuantSnapshot['smc']['mitigationBlocks']> = [];
  for (const ob of orderBlocks) {
    if (!ob.mitigated) continue;
    if (ob.type === 'BULLISH' && lastClose < ob.zoneLow) {
      const sweptPrior = dedupPools.some((p) => p.type === 'BSL' && p.swept);
      if (sweptPrior) {
        breakerBlocks.push({
          type: 'BEARISH',
          index: ob.index,
          time: ob.time,
          zoneLow: ob.zoneLow,
          zoneHigh: ob.zoneHigh,
          originType: 'BULLISH_OB_FAILED',
        });
      } else {
        mitigationBlocks.push({
          type: 'BEARISH',
          index: ob.index,
          time: ob.time,
          zoneLow: ob.zoneLow,
          zoneHigh: ob.zoneHigh,
        });
      }
    } else if (ob.type === 'BEARISH' && lastClose > ob.zoneHigh) {
      const sweptPrior = dedupPools.some((p) => p.type === 'SSL' && p.swept);
      if (sweptPrior) {
        breakerBlocks.push({
          type: 'BULLISH',
          index: ob.index,
          time: ob.time,
          zoneLow: ob.zoneLow,
          zoneHigh: ob.zoneHigh,
          originType: 'BEARISH_OB_FAILED',
        });
      } else {
        mitigationBlocks.push({
          type: 'BULLISH',
          index: ob.index,
          time: ob.time,
          zoneLow: ob.zoneLow,
          zoneHigh: ob.zoneHigh,
        });
      }
    }
  }

  const eqHighs = dedupPools
    .filter((p) => p.type === 'BSL' && p.touches >= 2)
    .map((p) => roundTo(p.level, 6));
  const eqLows = dedupPools
    .filter((p) => p.type === 'SSL' && p.touches >= 2)
    .map((p) => roundTo(p.level, 6));

  // Displacement
  const cLast = candles[n - 1];
  const lRng = Math.max(cLast.high - cLast.low, 1e-12);
  const lBody = Math.abs(cLast.close - cLast.open);
  const bodyAtr = lBody / Math.max(atr, 1e-9);
  const closePosPct = ((cLast.close - cLast.low) / lRng) * 100.0;
  let dispDir: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  if (bodyAtr >= 1.35 && lBody / lRng >= 0.65) {
    if (cLast.close > cLast.open && closePosPct >= 75.0) dispDir = 'BULLISH';
    else if (cLast.close < cLast.open && closePosPct <= 25.0) dispDir = 'BEARISH';
  }
  const displacement = {
    detected: dispDir !== 'NONE',
    direction: dispDir,
    bodyAtr: roundTo(bodyAtr, 2),
    closePositionPct: roundTo(closePosPct, 1),
  };

  // Inducement (IDM)
  let inducement: NonNullable<QuantSnapshot['smc']['inducement']> = {
    type: 'NONE',
    level: null,
    swept: false,
    note: 'No active internal inducement ahead of OB.',
  };
  const activeObs = orderBlocks.filter((ob) => !ob.mitigated);
  const bullObs = activeObs.filter((ob) => ob.type === 'BULLISH' && ob.zoneHigh < lastClose);
  const bearObs = activeObs.filter((ob) => ob.type === 'BEARISH' && ob.zoneLow > lastClose);

  if (bullObs.length && lows.length) {
    const obRef = bullObs[bullObs.length - 1];
    const internalLows = lows.filter(
      (s) => s.index > obRef.index && obRef.zoneHigh < s.price && s.price < lastClose
    );
    if (internalLows.length) {
      const idm = internalLows[internalLows.length - 1];
      let swept = false;
      for (let k = idm.index + 1; k < n; k++) {
        if (candles[k].low < idm.price) {
          swept = true;
          break;
        }
      }
      inducement = {
        type: 'BULLISH_IDM',
        level: idm.price,
        swept,
        note: `Internal swing low inducement at ${Number(idm.price.toPrecision(5))} above bullish OB (${swept ? 'swept' : 'resting'}).`,
      };
    }
  } else if (bearObs.length && highs.length) {
    const obRef = bearObs[bearObs.length - 1];
    const internalHighs = highs.filter(
      (s) => s.index > obRef.index && lastClose < s.price && s.price < obRef.zoneLow
    );
    if (internalHighs.length) {
      const idm = internalHighs[internalHighs.length - 1];
      let swept = false;
      for (let k = idm.index + 1; k < n; k++) {
        if (candles[k].high > idm.price) {
          swept = true;
          break;
        }
      }
      inducement = {
        type: 'BEARISH_IDM',
        level: idm.price,
        swept,
        note: `Internal swing high inducement at ${Number(idm.price.toPrecision(5))} below bearish OB (${swept ? 'swept' : 'resting'}).`,
      };
    }
  }

  // Premium / Discount & Dealing Range (OTE) over recent 50 bars
  const look = candles.slice(-Math.min(50, n));
  const rngHi = Math.max(...look.map((c) => c.high));
  const rngLo = Math.min(...look.map((c) => c.low));
  let premDisc: QuantSnapshot['smc']['premiumDiscount'] = null;
  let dealingRange: QuantSnapshot['smc']['dealingRange'] = null;

  if (rngHi > rngLo) {
    const span = rngHi - rngLo;
    const pct = ((lastClose - rngLo) / span) * 100.0;
    const zone = pct >= 60 ? 'PREMIUM' : pct <= 40 ? 'DISCOUNT' : 'EQUILIBRIUM';
    premDisc = {
      zone,
      pctInRange: roundTo(pct, 1),
      rangeHigh: rngHi,
      rangeLow: rngLo,
    };
    dealingRange = {
      high: rngHi,
      low: rngLo,
      equilibrium: rngLo + span * 0.5,
      oteBullLow: rngHi - span * 0.786,
      oteBullHigh: rngHi - span * 0.618,
      oteBearLow: rngLo + span * 0.618,
      oteBearHigh: rngLo + span * 0.786,
    };
  }

  return {
    lastEvent,
    lastEventLevel,
    lastEventTime,
    orderBlocks: activeObs.slice(-6),
    breakerBlocks: breakerBlocks.slice(-4),
    mitigationBlocks: mitigationBlocks.slice(-4),
    fairValueGaps: fvgs.filter((f) => !f.mitigated).slice(-8),
    inverseFairValueGaps: ifvgs.slice(-4),
    liquidityPools: dedupPools.slice(-8),
    equalHighs: eqHighs.slice(-4),
    equalLows: eqLows.slice(-4),
    recentSweep,
    displacement,
    inducement,
    dealingRange,
    premiumDiscount: premDisc,
  };
}

export function computeSnapshot(candles: readonly Candle[], includeSeries = true): QuantSnapshot {
  const n = candles.length;
  if (n < 30) {
    throw new Error(`At least 30 candles required for quantitative snapshot; received ${n}.`);
  }

  const times = candles.map((c) => Math.trunc(c.time));
  const highs = candles.map((c) => Number(c.high));
  const lows = candles.map((c) => Number(c.low));
  const closes = candles.map((c) => Number(c.close));
  const lastClose = closes[n - 1];

  const e9 = emaSeries(closes, 9);
  const e20 = emaSeries(closes, 20);
  const e21 = emaSeries(closes, 21);
  const e50 = emaSeries(closes, 50);
  const e100 = emaSeries(closes, 100);
  const e200 = emaSeries(closes, 200);

  const s20 = smaSeries(closes, 20);
  const s50 = smaSeries(closes, 50);
  const s200 = smaSeries(closes, 200);

  const rsi = rsiWilderSeries(closes, 14);
  const { line: macdL, signalLine: macdS, histogram: macdH } = macdSeries(closes, 12, 26, 9);
  const atrS = atrWilderSeries(highs, lows, closes, 14);
  const { adx: adxS, plusDi: pdiS, minusDi: mdiS } = adxWilderSeries(highs, lows, closes, 14);
  const { upper: bbU, middle: bbM, lower: bbL } = bollingerBandsSeries(closes, 20, 2.0);
  const { k: stochK, d: stochD } = stochasticSeries(highs, lows, closes, 14, 3, 3);

  const atrLast = atrS[n - 1];
  const atrVal = atrLast !== null ? atrLast : Math.max(highs[n - 1] - lows[n - 1], lastClose * 0.001);
  const atrPct = lastClose > 0 ? (atrVal / lastClose) * 100.0 : 0.0;
  const validAtrs = atrS.slice(-Math.min(100, n)).filter((x): x is number => x !== null);
  const atrRank = validAtrs.length
    ? (validAtrs.filter((x) => x <= atrVal).length / validAtrs.length) * 100.0
    : 50.0;

  // Bollinger metrics & squeeze
  let bwPct: number | null = null;
  let pctB: number | null = null;
  let squeeze = false;
  const bbuLast = bbU[n - 1];
  const bbmLast = bbM[n - 1];
  const bblLast = bbL[n - 1];
  if (bbuLast !== null && bblLast !== null && bbmLast !== null && bbmLast !== 0) {
    bwPct = ((bbuLast - bblLast) / bbmLast) * 100.0;
    const denom = bbuLast - bblLast;
    pctB = denom > 0 ? (lastClose - bblLast) / denom : 0.5;
    const bws: number[] = [];
    for (let i = Math.max(0, n - 60); i < n; i++) {
      const u = bbU[i];
      const l = bbL[i];
      const m = bbM[i];
      if (u !== null && l !== null && m !== null && m !== 0) {
        bws.push(((u - l) / m) * 100.0);
      }
    }
    if (bws.length >= 15) {
      const sortedBw = [...bws].sort((a, b) => a - b);
      const p20 = sortedBw[Math.floor(sortedBw.length * 0.2)];
      squeeze = bwPct <= p20;
    }
  }

  // MACD crossover
  let macdCross: QuantSnapshot['macd']['crossover'] = 'NONE';
  const mhCurr = macdH[n - 1];
  const mhPrev = macdH[n - 2];
  if (mhCurr !== null && mhPrev !== null) {
    if (mhPrev <= 0 && mhCurr > 0) macdCross = 'BULLISH_CROSS';
    else if (mhPrev >= 0 && mhCurr < 0) macdCross = 'BEARISH_CROSS';
  }

  // Swings & RSI divergence
  const swings = detectSwings(candles, 3, 3);
  let rsiDiv: QuantSnapshot['rsiDivergence'] = 'NONE';
  const swHi = swings.filter((s) => s.type === 'HIGH');
  const swLo = swings.filter((s) => s.type === 'LOW');
  if (swHi.length >= 2) {
    const r1 = rsi[swHi[swHi.length - 2].index];
    const r2 = rsi[swHi[swHi.length - 1].index];
    if (
      r1 !== null &&
      r2 !== null &&
      swHi[swHi.length - 1].price > swHi[swHi.length - 2].price &&
      r2 < r1 - 2.0
    ) {
      rsiDiv = 'BEARISH';
    }
  }
  if (swLo.length >= 2) {
    const r1 = rsi[swLo[swLo.length - 2].index];
    const r2 = rsi[swLo[swLo.length - 1].index];
    if (
      r1 !== null &&
      r2 !== null &&
      swLo[swLo.length - 1].price < swLo[swLo.length - 2].price &&
      r2 > r1 + 2.0
    ) {
      rsiDiv = 'BULLISH';
    }
  }

  // Fibonacci from recent 60-bar major swing high & low
  const fibWin = candles.slice(-Math.min(60, n));
  let hiIdx = 0;
  let loIdx = 0;
  for (let i = 1; i < fibWin.length; i++) {
    if (fibWin[i].high > fibWin[hiIdx].high) hiIdx = i;
    if (fibWin[i].low < fibWin[loIdx].low) loIdx = i;
  }
  const fibHi = fibWin[hiIdx].high;
  const fibLo = fibWin[loIdx].low;
  const fib =
    fibHi > fibLo ? calculateFibonacci(fibHi, fibLo, hiIdx > loIdx ? 'UPSWING' : 'DOWNSWING') : null;

  // Floor pivots from previous UTC day (or prior 24 bars)
  const lastDay = Math.floor(times[n - 1] / 86400);
  let prevDayBars = candles.filter((c) => Math.floor(Math.trunc(c.time) / 86400) === lastDay - 1);
  if (prevDayBars.length === 0) {
    prevDayBars = candles.slice(-Math.min(25, n), -1);
  }
  const pivots = prevDayBars.length
    ? calculatePivots(
        Math.max(...prevDayBars.map((c) => c.high)),
        Math.min(...prevDayBars.map((c) => c.low)),
        prevDayBars[prevDayBars.length - 1].close
      )
    : null;

  const sr = clusterSupportResistance(swings, atrVal, lastClose);

  // Trend & structure sequence
  const { slopePctPerBar: slopePct, rSquared: r2 } = linearRegressionStats(
    closes.slice(-Math.min(30, n))
  );
  const seqParts: string[] = [];
  if (swHi.length >= 2) {
    seqParts.push(swHi[swHi.length - 1].price > swHi[swHi.length - 2].price ? 'HH' : 'LH');
  }
  if (swLo.length >= 2) {
    seqParts.push(swLo[swLo.length - 1].price > swLo[swLo.length - 2].price ? 'HL' : 'LL');
  }
  const seqStr = seqParts.length ? seqParts.join('/') : 'INSUFFICIENT';

  let emaAlign: QuantSnapshot['trend']['emaAlignment'] = 'MIXED';
  const e20Last = e20[n - 1];
  const e50Last = e50[n - 1];
  const e200Last = e200[n - 1];
  if (e20Last !== null && e50Last !== null) {
    if (e200Last !== null) {
      if (lastClose > e20Last && e20Last > e50Last && e50Last > e200Last) {
        emaAlign = 'BULLISH_STACK';
      } else if (lastClose < e20Last && e20Last < e50Last && e50Last < e200Last) {
        emaAlign = 'BEARISH_STACK';
      }
    } else {
      if (lastClose > e20Last && e20Last > e50Last) {
        emaAlign = 'BULLISH_STACK';
      } else if (lastClose < e20Last && e20Last < e50Last) {
        emaAlign = 'BEARISH_STACK';
      }
    }
  }

  let trendDir: QuantSnapshot['trend']['direction'] = 'SIDEWAYS';
  if ((emaAlign === 'BULLISH_STACK' || seqStr === 'HH/HL') && slopePct > 0.005) {
    trendDir = 'BULLISH';
  } else if ((emaAlign === 'BEARISH_STACK' || seqStr === 'LH/LL') && slopePct < -0.005) {
    trendDir = 'BEARISH';
  } else if (e20Last !== null && e50Last !== null) {
    if (e20Last > e50Last && lastClose > e20Last && slopePct > 0) {
      trendDir = 'BULLISH';
    } else if (e20Last < e50Last && lastClose < e20Last && slopePct < 0) {
      trendDir = 'BEARISH';
    }
  }

  // Volatility stats
  const logRets: number[] = [];
  for (let i = Math.max(1, n - 20); i < n; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      logRets.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  let retStd = 0.0;
  if (logRets.length >= 2) {
    const mR = logRets.reduce((a, b) => a + b, 0) / logRets.length;
    const varR = logRets.reduce((a, b) => a + (b - mR) ** 2, 0) / (logRets.length - 1);
    retStd = Math.sqrt(varR) * 100.0;
  }
  const barSec = n >= 2 ? Math.max(60, times[n - 1] - times[n - 2]) : 900;
  const barsPerYear = (252 * 24 * 3600) / barSec;
  const annVol = retStd * Math.sqrt(barsPerYear);
  const volState: QuantSnapshot['volatility']['state'] =
    atrRank < 25 ? 'LOW' : atrRank < 72 ? 'NORMAL' : atrRank < 92 ? 'HIGH' : 'EXTREME';
  const rangeToAtr = (highs[n - 1] - lows[n - 1]) / Math.max(atrVal, 1e-9);

  // PDH/PDL & PWH/PWL
  const pdh = prevDayBars.length ? Math.max(...prevDayBars.map((c) => c.high)) : null;
  const pdl = prevDayBars.length ? Math.min(...prevDayBars.map((c) => c.low)) : null;
  const lastWeek = Math.floor(times[n - 1] / (7 * 86400));
  const prevWeekBars = candles.filter((c) => Math.floor(Math.trunc(c.time) / (7 * 86400)) === lastWeek - 1);
  const pwh = prevWeekBars.length ? Math.max(...prevWeekBars.map((c) => c.high)) : null;
  const pwl = prevWeekBars.length ? Math.min(...prevWeekBars.map((c) => c.low)) : null;

  // Donchian 20-bar breakout, retest, failed breakout & consolidation (strictly causal)
  const donHi = n >= 21 ? Math.max(...highs.slice(-21, -1)) : null;
  const donLo = n >= 21 ? Math.min(...lows.slice(-21, -1)) : null;
  let brkStatus: QuantSnapshot['breakout']['status'] = 'NONE';
  let brkLevel: number | null = null;
  let candleClosedBeyond = false;
  let failedBrk: NonNullable<QuantSnapshot['breakout']['failedBreakout']> = 'NONE';

  if (donHi !== null && donLo !== null) {
    if (lastClose > donHi) {
      brkStatus = 'BULLISH_BREAKOUT';
      brkLevel = donHi;
      candleClosedBeyond = true;
    } else if (lastClose < donLo) {
      brkStatus = 'BEARISH_BREAKOUT';
      brkLevel = donLo;
      candleClosedBeyond = true;
    } else if (highs[n - 1] > donHi && lastClose <= donHi) {
      brkStatus = 'FAILED_BULL_BREAKOUT';
      brkLevel = donHi;
      failedBrk = 'FAILED_BULL_BREAKOUT';
    } else if (lows[n - 1] < donLo && lastClose >= donLo) {
      brkStatus = 'FAILED_BEAR_BREAKOUT';
      brkLevel = donLo;
      failedBrk = 'FAILED_BEAR_BREAKOUT';
    } else if (n >= 24) {
      const priorHi = Math.max(...highs.slice(-24, -4));
      const priorLo = Math.min(...lows.slice(-24, -4));
      if (Math.max(...closes.slice(-4, -1)) > priorHi && lows[n - 1] <= priorHi + atrVal * 0.25 && lastClose >= priorHi) {
        brkStatus = 'BULLISH_RETEST';
        brkLevel = priorHi;
      } else if (Math.min(...closes.slice(-4, -1)) < priorLo && highs[n - 1] >= priorLo - atrVal * 0.25 && lastClose <= priorLo) {
        brkStatus = 'BEARISH_RETEST';
        brkLevel = priorLo;
      } else if (squeeze && donHi - donLo <= atrVal * 4.5) {
        brkStatus = 'CONSOLIDATION';
        brkLevel = (donHi + donLo) / 2.0;
      }
    }
  }

  // Regime classification
  const adxVal = adxS[n - 1] ?? 0.0;
  let regime: MarketRegime;
  if (adxVal >= 23 && trendDir === 'BULLISH') {
    regime = 'TRENDING_BULL';
  } else if (adxVal >= 23 && trendDir === 'BEARISH') {
    regime = 'TRENDING_BEAR';
  } else if (adxVal < 18 && (volState === 'LOW' || squeeze)) {
    regime = 'RANGING_LOW_VOL';
  } else if (adxVal < 18 && (volState === 'HIGH' || volState === 'EXTREME')) {
    regime = 'RANGING_HIGH_VOL';
  } else {
    regime = 'TRANSITIONAL_CHOP';
  }

  const atrPrev5 = n >= 6 && atrS[n - 6] !== null ? atrS[n - 6]! : atrVal;
  const volExpanding = atrPrev5 > 0 && atrVal >= atrPrev5 * 1.18;
  const volContracting = atrPrev5 > 0 && atrVal <= atrPrev5 * 0.85;

  const regimeTags: DetailedMarketRegime[] = [];
  if (adxVal >= 23 && trendDir === 'BULLISH') regimeTags.push('TRENDING_BULLISH');
  else if (adxVal >= 23 && trendDir === 'BEARISH') regimeTags.push('TRENDING_BEARISH');
  else if (adxVal < 18) regimeTags.push('SIDEWAYS');
  else regimeTags.push('UNCERTAIN_TRANSITIONING');

  if (volState === 'HIGH' || volState === 'EXTREME') regimeTags.push('HIGH_VOLATILITY');
  else if (volState === 'LOW') regimeTags.push('LOW_VOLATILITY');

  if (volExpanding) regimeTags.push('VOLATILITY_EXPANSION');
  else if (volContracting || squeeze) regimeTags.push('VOLATILITY_CONTRACTION');

  let detailedRegime: DetailedMarketRegime;
  if (adxVal >= 23 && trendDir === 'BULLISH') detailedRegime = 'TRENDING_BULLISH';
  else if (adxVal >= 23 && trendDir === 'BEARISH') detailedRegime = 'TRENDING_BEARISH';
  else if (volExpanding && (volState === 'HIGH' || volState === 'EXTREME')) detailedRegime = 'VOLATILITY_EXPANSION';
  else if (volContracting || squeeze) detailedRegime = 'VOLATILITY_CONTRACTION';
  else if (volState === 'HIGH' || volState === 'EXTREME') detailedRegime = 'HIGH_VOLATILITY';
  else if (volState === 'LOW' && adxVal < 18) detailedRegime = 'LOW_VOLATILITY';
  else if (adxVal < 18) detailedRegime = 'SIDEWAYS';
  else detailedRegime = 'UNCERTAIN_TRANSITIONING';

  const cPatterns = detectCandlestickPatterns(candles, atrVal);
  const chartPats = detectChartPatterns(swings, atrVal, lastClose);
  const smc = detectSmc(candles, swings, atrVal);
  const vwap = calculateVwap(candles);

  const ema20Ser: Array<{ time: number; value: number }> = [];
  const ema50Ser: Array<{ time: number; value: number }> = [];
  const ema200Ser: Array<{ time: number; value: number }> = [];
  const bbSer: Array<{ time: number; upper: number; middle: number; lower: number }> = [];

  if (includeSeries) {
    for (let i = 0; i < n; i++) {
      const t = times[i];
      if (e20[i] !== null) ema20Ser.push({ time: t, value: roundTo(e20[i]!, 6) });
      if (e50[i] !== null) ema50Ser.push({ time: t, value: roundTo(e50[i]!, 6) });
      if (e200[i] !== null) ema200Ser.push({ time: t, value: roundTo(e200[i]!, 6) });
      if (bbU[i] !== null && bbM[i] !== null && bbL[i] !== null) {
        bbSer.push({
          time: t,
          upper: roundTo(bbU[i]!, 6),
          middle: roundTo(bbM[i]!, 6),
          lower: roundTo(bbL[i]!, 6),
        });
      }
    }
  }

  return {
    engineRuntime: 'typescript-native',
    candleCount: n,
    lastClose,
    lastTime: times[n - 1],
    ema: {
      '9': e9[n - 1],
      '20': e20[n - 1],
      '21': e21[n - 1],
      '50': e50[n - 1],
      '100': e100[n - 1],
      '200': e200[n - 1],
    },
    emaPrev: {
      '9': n >= 2 ? e9[n - 2] : null,
      '20': n >= 2 ? e20[n - 2] : null,
      '50': n >= 2 ? e50[n - 2] : null,
    },
    emaSeries: { ema20: ema20Ser, ema50: ema50Ser, ema200: ema200Ser },
    sma: { '20': s20[n - 1], '50': s50[n - 1], '200': s200[n - 1] },
    rsi14: rsi[n - 1] !== null ? roundTo(rsi[n - 1]!, 2) : null,
    rsiPrev: n >= 2 && rsi[n - 2] !== null ? roundTo(rsi[n - 2]!, 2) : null,
    rsiDivergence: rsiDiv,
    macd: {
      line: macdL[n - 1],
      signal: macdS[n - 1],
      histogram: macdH[n - 1],
      prevHistogram: n >= 2 ? macdH[n - 2] : null,
      crossover: macdCross,
    },
    atr14: atrVal,
    atrPct: roundTo(atrPct, 4),
    atrPercentile: roundTo(atrRank, 1),
    adx14: {
      adx: adxS[n - 1] !== null ? roundTo(adxS[n - 1]!, 2) : null,
      plusDi: pdiS[n - 1] !== null ? roundTo(pdiS[n - 1]!, 2) : null,
      minusDi: mdiS[n - 1] !== null ? roundTo(mdiS[n - 1]!, 2) : null,
    },
    bollinger: {
      upper: bbU[n - 1],
      middle: bbM[n - 1],
      lower: bbL[n - 1],
      bandwidthPct: bwPct !== null ? roundTo(bwPct, 4) : null,
      percentB: pctB !== null ? roundTo(pctB, 4) : null,
      squeeze,
      series: bbSer,
    },
    stochastic: {
      k: stochK[n - 1] !== null ? roundTo(stochK[n - 1]!, 2) : null,
      d: stochD[n - 1] !== null ? roundTo(stochD[n - 1]!, 2) : null,
      prevK: n >= 2 && stochK[n - 2] !== null ? roundTo(stochK[n - 2]!, 2) : null,
      prevD: n >= 2 && stochD[n - 2] !== null ? roundTo(stochD[n - 2]!, 2) : null,
    },
    vwap,
    fibonacci: fib,
    pivots,
    swings: swings.slice(-24),
    supportResistance: sr,
    trend: {
      direction: trendDir,
      structureSequence: seqStr,
      emaAlignment: emaAlign,
      linRegSlopePctPerBar: roundTo(slopePct, 5),
      linRegR2: roundTo(r2, 4),
    },
    volatility: {
      state: volState,
      rollingReturnStdPct: roundTo(retStd, 4),
      annualizedVolPct: roundTo(annVol, 2),
      rangeToAtrRatio: roundTo(rangeToAtr, 2),
    },
    candlesticks: cPatterns,
    breakout: {
      status: brkStatus,
      donchianHigh20: donHi,
      donchianLow20: donLo,
      level: brkLevel,
      expansionRatio: roundTo(rangeToAtr, 2),
      candleClosedBeyond,
      failedBreakout: failedBrk,
    },
    regime,
    detailedRegime,
    regimeTags,
    keyLevels: {
      pdh,
      pdl,
      pwh,
      pwl,
      dynamicEma20: e20[n - 1],
      dynamicEma50: e50[n - 1],
      dynamicEma100: e100[n - 1],
      dynamicEma200: e200[n - 1],
    },
    chartPatterns: chartPats,
    smc,
  };
}

export function computeBatchSnapshots(
  candles: readonly Candle[],
  indices: readonly number[]
): Record<string, QuantSnapshot> {
  const out: Record<string, QuantSnapshot> = {};
  for (const idx of indices) {
    if (idx >= 29 && idx < candles.length) {
      out[String(idx)] = computeSnapshot(candles.slice(0, idx + 1), false);
    }
  }
  return out;
}
