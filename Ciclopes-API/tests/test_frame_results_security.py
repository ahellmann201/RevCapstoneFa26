from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from frame_results_main import _cors_origins, app as frame_results_app
from request_guard import RequestGuardMiddleware, UsageMonitor


def _limited_test_app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(RequestGuardMiddleware, monitor=UsageMonitor())

    @app.post("/laneballs/frame-results")
    async def analyze() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/health")
    async def health() -> dict[str, bool]:
        return {"ok": True}

    return app


def test_cors_rejects_wildcards_and_non_origin_urls(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CICLOPES_CORS_ORIGINS", "*")
    with pytest.raises(RuntimeError, match="wildcard"):
        _cors_origins()

    monkeypatch.setenv("CICLOPES_CORS_ORIGINS", "https://example.org/path")
    with pytest.raises(RuntimeError, match="Invalid CORS origin"):
        _cors_origins()


def test_cors_allows_only_configured_frontend_origin() -> None:
    client = TestClient(frame_results_app)
    allowed = client.options(
        "/laneballs/frame-results",
        headers={
            "Origin": "https://ahellmann201.github.io",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    rejected = client.options(
        "/laneballs/frame-results",
        headers={
            "Origin": "https://untrusted.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == "https://ahellmann201.github.io"
    assert "access-control-allow-origin" not in rejected.headers


def test_analysis_rate_limit_returns_retry_after_and_is_per_path(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CICLOPES_ANALYSIS_RATE_LIMIT", "2")
    monkeypatch.setenv("CICLOPES_RATE_WINDOW_SECONDS", "60")
    client = TestClient(_limited_test_app())

    assert client.post("/laneballs/frame-results", json={}).status_code == 200
    assert client.post("/laneballs/frame-results", json={}).status_code == 200
    limited = client.post("/laneballs/frame-results", json={})

    assert limited.status_code == 429
    assert int(limited.headers["retry-after"]) > 0
    assert client.get("/health").status_code == 200


def test_large_frame_results_body_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CICLOPES_MAX_REQUEST_BYTES", "5")
    client = TestClient(_limited_test_app())

    response = client.post("/laneballs/frame-results", content=b"123456")

    assert response.status_code == 413


def test_forwarded_ip_is_trusted_only_from_configured_proxy(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CICLOPES_TRUSTED_PROXY_IPS", "192.0.2.10/32")
    middleware = RequestGuardMiddleware(FastAPI(), UsageMonitor())
    headers = [(b"cf-connecting-ip", b"198.51.100.22")]

    trusted_proxy = {"client": ("192.0.2.10", 1234), "headers": headers}
    untrusted_peer = {"client": ("203.0.113.8", 1234), "headers": headers}

    assert middleware._client_key(trusted_proxy) == "198.51.100.22"
    assert middleware._client_key(untrusted_peer) == "203.0.113.8"


def test_usage_endpoint_requires_operator_bearer_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CICLOPES_METRICS_TOKEN", "local-test-secret")
    client = TestClient(frame_results_app)

    denied = client.get("/ops/usage")
    accepted = client.get("/ops/usage", headers={"Authorization": "Bearer local-test-secret"})

    assert denied.status_code == 401
    assert accepted.status_code == 200
    assert "last_hour" in accepted.json()
    assert "since_process_start" in accepted.json()
