"""
Optional standalone FastAPI microservice wrapper for quant_engine/indicators.py.
In the integrated Cloud Run deployment, server.ts invokes quant_engine/cli.py
directly over stdin/stdout with zero network hop. For external microservice
deployment: uvicorn quant_engine.fastapi_app:app --host 0.0.0.0 --port 8000
"""

from typing import Any, Dict, List
from indicators import compute_snapshot

try:
    from fastapi import FastAPI, HTTPException
    from pydantic import BaseModel, Field

    class CandleIn(BaseModel):
        time: int
        open: float
        high: float
        low: float
        close: float
        volume: float = 0.0

    class SnapshotRequest(BaseModel):
        candles: List[CandleIn] = Field(..., min_length=30, max_length=5000)
        includeSeries: bool = True

    app = FastAPI(title="TRADEMASTER AI Quantitative Engine", version="1.0.0")

    @app.get("/health")
    def health() -> Dict[str, str]:
        return {"status": "ok", "runtime": "python-3.11"}

    @app.post("/snapshot")
    def snapshot(req: SnapshotRequest) -> Dict[str, Any]:
        try:
            raw = [c.model_dump() for c in req.candles]
            return compute_snapshot(raw, include_series=req.includeSeries)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
except ImportError:
    app = None
