import { spawn } from 'node:child_process';
import path from 'node:path';
import type { Candle, QuantSnapshot } from '../shared/types.ts';

const QUANT_DIR = path.resolve(process.cwd(), 'quant_engine');
const QUANT_CLI = path.resolve(QUANT_DIR, 'cli.py');

function runPythonJson<T>(payload: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [QUANT_CLI], {
      cwd: QUANT_DIR,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error(`Python quantitative service timed out after ${timeoutMs}ms.`));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new Error(`Failed to invoke python3 quantitative service: ${err.message}`));
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code !== 0) {
        reject(new Error(`Python quantitative service exited (${code}): ${stderr.slice(0, 400)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as T);
      } catch (err) {
        reject(new Error(`Invalid JSON from Python quantitative service: ${(err as Error).message}`));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function computeQuantSnapshot(
  candles: Candle[],
  includeSeries = true
): Promise<QuantSnapshot> {
  if (candles.length < 30) {
    throw new Error(`Insufficient candles (${candles.length}); at least 30 required for calculation.`);
  }
  return runPythonJson<QuantSnapshot>({
    command: 'snapshot',
    candles,
    includeSeries,
  });
}

export async function computeBatchSnapshots(
  candles: Candle[],
  indices: number[]
): Promise<Record<string, QuantSnapshot>> {
  return runPythonJson<Record<string, QuantSnapshot>>(
    {
      command: 'batch_snapshots',
      candles,
      indices,
    },
    30000
  );
}

export function runQuantUnitTests(): Promise<{
  passed: boolean;
  totalTests: number;
  durationSec: number | null;
  output: string;
}> {
  return new Promise((resolve) => {
    const child = spawn('python3', ['-m', 'unittest', 'discover', '-s', QUANT_DIR, '-v'], {
      cwd: process.cwd(),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let combined = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ passed: false, totalTests: 0, durationSec: null, output: 'Unit test run timed out.' });
    }, 15000);

    child.stdout.on('data', (d: Buffer) => {
      combined += d.toString('utf8');
    });
    child.stderr.on('data', (d: Buffer) => {
      combined += d.toString('utf8');
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const match = combined.match(/Ran (\d+) tests? in ([0-9.]+)s/);
      resolve({
        passed: code === 0,
        totalTests: match ? Number(match[1]) : 0,
        durationSec: match ? Number(match[2]) : null,
        output: combined.trim(),
      });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ passed: false, totalTests: 0, durationSec: null, output: err.message });
    });
  });
}
