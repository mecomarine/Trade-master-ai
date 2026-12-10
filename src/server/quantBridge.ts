import type { Candle, QuantSnapshot } from '../shared/types.ts';
import { computeBatchSnapshots as computeBatchSnapshotsSync, computeSnapshot } from './quantIndicators.ts';
import { runAllQuantTests } from './quantIndicators.test.ts';

export async function computeQuantSnapshot(
  candles: Candle[],
  includeSeries = true
): Promise<QuantSnapshot> {
  if (!Array.isArray(candles) || candles.length < 30) {
    throw new Error(
      `Insufficient candles (${Array.isArray(candles) ? candles.length : 0}); at least 30 required for calculation.`
    );
  }
  return computeSnapshot(candles, includeSeries);
}

export async function computeBatchSnapshots(
  candles: Candle[],
  indices: number[]
): Promise<Record<string, QuantSnapshot>> {
  return computeBatchSnapshotsSync(candles, indices);
}

export async function runQuantUnitTests(): Promise<{
  passed: boolean;
  totalTests: number;
  durationSec: number | null;
  output: string;
}> {
  return runAllQuantTests();
}

export function checkQuantEngineHealth(): {
  operational: boolean;
  runtime: string;
  latencyMs: number;
  checkedAt: string;
  error?: string;
} {
  const start = Date.now();
  try {
    const sampleBars: Candle[] = Array.from({ length: 45 }, (_, i) => {
      const p = 2600 + i * 0.5 + Math.sin(i * 0.35) * 1.8;
      return {
        time: 1700000000 + i * 900,
        open: p,
        high: p + 1.5,
        low: p - 1.5,
        close: p + 0.2,
        volume: 100 + i,
      };
    });
    const snap = computeSnapshot(sampleBars, false);
    const ok =
      snap.engineRuntime === 'typescript-native' &&
      snap.rsi14 !== null &&
      snap.atr14 !== null &&
      snap.adx14.adx !== null;
    return {
      operational: ok,
      runtime: 'typescript-native (in-process Node.js)',
      latencyMs: Date.now() - start,
      checkedAt: new Date().toISOString(),
      ...(ok ? {} : { error: 'Self-check snapshot produced missing core indicators.' }),
    };
  } catch (err) {
    return {
      operational: false,
      runtime: 'typescript-native (in-process Node.js)',
      latencyMs: Date.now() - start,
      checkedAt: new Date().toISOString(),
      error: (err as Error).message,
    };
  }
}
