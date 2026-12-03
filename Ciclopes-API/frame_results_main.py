"""Small Ciclopes service for analytics on browser-produced detections.

The ONNX model runs in the client. This service only maps submitted lane/ball
detections into lane coordinates and calculates kinematics; it does not load
YOLO or SAM weights and does not need access to the source video.
"""

import os
from urllib.parse import urlsplit
import secrets

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from src.modules.LaneBalls.models import LaneBallRunOutput, LaneFrameResultsInput
from src.modules.LaneBalls.routes import _analyze_client_frame_results
from request_guard import RequestGuardMiddleware, UsageMonitor


def _cors_origins() -> list[str]:
    raw = os.getenv(
        "CICLOPES_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,https://ahellmann201.github.io",
    )
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    if "*" in origins:
        raise RuntimeError("CICLOPES_CORS_ORIGINS must list exact origins; wildcard origins are disabled")
    for origin in origins:
        parsed = urlsplit(origin)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.path or parsed.query or parsed.fragment:
            raise RuntimeError(f"Invalid CORS origin {origin!r}; use only scheme and host, such as https://example.org")
    return origins


app = FastAPI(
    title="Ciclopes Frame Results API",
    description="Bowling-lane analytics for detections produced by the RevMetrix client.",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

usage_monitor = UsageMonitor()
app.add_middleware(RequestGuardMiddleware, monitor=usage_monitor)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)


@app.get("/health")
@app.get("/test/health")
async def health() -> dict[str, bool]:
    return {"ok": True}


@app.post("/laneballs/frame-results", response_model=LaneBallRunOutput)
async def analyze_frame_results(payload: LaneFrameResultsInput) -> LaneBallRunOutput:
    return _analyze_client_frame_results(payload)


@app.get("/ops/usage")
async def usage_summary(authorization: str | None = Header(default=None)) -> dict:
    """Return aggregate usage counters to operators; disabled without a secret."""
    token = os.getenv("CICLOPES_METRICS_TOKEN", "")
    if not token:
        raise HTTPException(status_code=404, detail="Not found")
    scheme, _, supplied = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not secrets.compare_digest(supplied.encode("utf-8"), token.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Unauthorized", headers={"WWW-Authenticate": "Bearer"})
    return usage_monitor.snapshot()
