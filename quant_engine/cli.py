"""CLI bridge for safe stdin/stdout JSON communication with Express backend."""

import json
import sys
from indicators import compute_snapshot


def main() -> None:
    raw = sys.stdin.read()
    payload = json.loads(raw)
    cmd = payload.get("command", "snapshot")
    if cmd == "snapshot":
        candles = payload["candles"]
        include_series = bool(payload.get("includeSeries", True))
        res = compute_snapshot(candles, include_series=include_series)
        sys.stdout.write(json.dumps(res))
    elif cmd == "batch_snapshots":
        # Non-lookahead sequential snapshot generation for historical backtesting
        candles = payload["candles"]
        indices = payload["indices"]
        out = {}
        for idx in indices:
            # Slice strictly up to and including idx — zero future candles visible!
            sub = candles[: idx + 1]
            out[str(idx)] = compute_snapshot(sub, include_series=False)
        sys.stdout.write(json.dumps(out))
    else:
        raise ValueError(f"Unknown command: {cmd}")


if __name__ == "__main__":
    main()
