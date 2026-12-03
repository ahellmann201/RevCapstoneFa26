"""Small, dependency-free request controls for the browser frame-results API."""

from __future__ import annotations

from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
import ipaddress
import json
import logging
import os
import threading
import time
from typing import Any
import uuid


logger = logging.getLogger("ciclopes.request_guard")


def _positive_int(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


class UsageMonitor:
    """Aggregated process-local counters; never stores client addresses."""

    def __init__(self) -> None:
        self.started_at = time.time()
        self._lock = threading.Lock()
        self._total = 0
        self._limited = 0
        self._too_large = 0
        self._bytes_received = 0
        self._latency_total_ms = 0.0
        self._latency_max_ms = 0.0
        self._by_path: Counter[str] = Counter()
        self._by_status: Counter[str] = Counter()
        self._recent: deque[tuple[float, str, int, float, int]] = deque(maxlen=10000)

    @staticmethod
    def path_key(path: str) -> str:
        if path in {"/health", "/test/health", "/laneballs/frame-results", "/ops/usage"}:
            return path
        return "other"

    def record(self, path: str, status: int, latency_ms: float, request_bytes: int) -> None:
        path = self.path_key(path)
        now = time.time()
        with self._lock:
            self._total += 1
            self._limited += int(status == 429)
            self._too_large += int(status == 413)
            self._bytes_received += request_bytes
            self._latency_total_ms += latency_ms
            self._latency_max_ms = max(self._latency_max_ms, latency_ms)
            self._by_path[path] += 1
            self._by_status[str(status)] += 1
            self._recent.append((now, path, status, latency_ms, request_bytes))

    def snapshot(self) -> dict[str, Any]:
        now = time.time()
        hour_ago = now - 3600
        with self._lock:
            recent = [item for item in self._recent if item[0] >= hour_ago]
            total = self._total
            return {
                "uptime_seconds": round(now - self.started_at, 1),
                "since_process_start": {
                    "requests": total,
                    "rate_limited": self._limited,
                    "requests_too_large": self._too_large,
                    "request_bytes": self._bytes_received,
                    "average_latency_ms": round(self._latency_total_ms / total, 2) if total else 0,
                    "max_latency_ms": round(self._latency_max_ms, 2),
                    "by_path": dict(self._by_path),
                    "by_status": dict(self._by_status),
                },
                "last_hour": {
                    "requests": len(recent),
                    "request_bytes": sum(item[4] for item in recent),
                    "by_path": dict(Counter(item[1] for item in recent)),
                    "by_status": dict(Counter(str(item[2]) for item in recent)),
                },
                "generated_at": datetime.fromtimestamp(now, timezone.utc).isoformat(),
            }


class RequestGuardMiddleware:
    """Apply per-client quotas/body limits and record aggregate usage."""

    def __init__(self, app: Any, monitor: UsageMonitor) -> None:
        self.app = app
        self.monitor = monitor
        self.window_seconds = _positive_int("CICLOPES_RATE_WINDOW_SECONDS", 60)
        self.analysis_limit = _positive_int("CICLOPES_ANALYSIS_RATE_LIMIT", 20)
        self.health_limit = _positive_int("CICLOPES_HEALTH_RATE_LIMIT", 120)
        self.default_limit = _positive_int("CICLOPES_DEFAULT_RATE_LIMIT", 30)
        self.max_request_bytes = _positive_int("CICLOPES_MAX_REQUEST_BYTES", 5 * 1024 * 1024)
        self.trusted_proxy_nets = self._trusted_proxy_networks()
        self._lock = threading.Lock()
        self._requests: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._checks = 0

    @staticmethod
    def _trusted_proxy_networks() -> tuple[Any, ...]:
        networks: list[Any] = []
        raw = os.getenv("CICLOPES_TRUSTED_PROXY_IPS", "")
        for value in raw.split(","):
            value = value.strip()
            if not value:
                continue
            try:
                networks.append(ipaddress.ip_network(value, strict=False))
            except ValueError:
                logger.warning("Ignoring invalid CICLOPES_TRUSTED_PROXY_IPS entry")
        return tuple(networks)

    def _client_key(self, scope: dict[str, Any]) -> str:
        headers = {key.lower(): value for key, value in scope.get("headers", [])}

        # Render's public web-service ingress is behind Cloudflare. When this
        # deployment-only switch is enabled, use Cloudflare's edge-provided
        # visitor address so per-IP limits do not collapse onto Render's proxy
        # address. Keep this disabled on services that can be reached outside
        # Render's Cloudflare-backed ingress.
        trust_cf_header = os.getenv("CICLOPES_TRUST_CF_CONNECTING_IP", "").lower() in {
            "1", "true", "yes", "on"
        }
        if trust_cf_header:
            forwarded = headers.get(b"cf-connecting-ip", b"").decode("ascii", errors="ignore").strip()
            try:
                return str(ipaddress.ip_address(forwarded))
            except ValueError:
                pass

        peer = (scope.get("client") or ("unknown", 0))[0]
        try:
            peer_ip = ipaddress.ip_address(peer)
        except ValueError:
            return "unknown"

        # Only accept Cloudflare's visitor IP header from the dedicated tunnel
        # container subnet/address. Direct clients cannot choose their quota key.
        if any(peer_ip in network for network in self.trusted_proxy_nets):
            forwarded = headers.get(b"cf-connecting-ip", b"").decode("ascii", errors="ignore").strip()
            try:
                return str(ipaddress.ip_address(forwarded))
            except ValueError:
                pass
        return str(peer_ip)

    def _quota(self, path: str) -> int:
        if path == "/laneballs/frame-results":
            return self.analysis_limit
        if path in {"/health", "/test/health"}:
            return self.health_limit
        return self.default_limit

    def _allow(self, client: str, path: str, now: float) -> tuple[bool, int]:
        key = (client, self.monitor.path_key(path))
        with self._lock:
            bucket = self._requests[key]
            cutoff = now - self.window_seconds
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            self._checks += 1
            if self._checks % 256 == 0:
                stale = [item for item, times in self._requests.items() if not times or times[-1] <= cutoff]
                for item in stale:
                    self._requests.pop(item, None)
            limit = self._quota(path)
            if len(bucket) >= limit:
                retry_after = max(1, int(bucket[0] + self.window_seconds - now))
                return False, retry_after
            bucket.append(now)
            return True, 0

    @staticmethod
    async def _send_json(send: Any, status: int, payload: dict[str, Any], headers: list[tuple[bytes, bytes]] | None = None) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        response_headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
        response_headers.extend(headers or [])
        await send({"type": "http.response.start", "status": status, "headers": response_headers})
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "/")
        method = scope.get("method", "GET")
        request_id = uuid.uuid4().hex
        started = time.perf_counter()
        status = 500
        body_bytes = 0

        async def tracked_send(message: dict[str, Any]) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = int(message["status"])
                headers = list(message.get("headers", []))
                headers.append((b"x-request-id", request_id.encode("ascii")))
                message = {**message, "headers": headers}
            await send(message)

        client = self._client_key(scope)
        allowed, retry_after = self._allow(client, path, time.monotonic())
        if not allowed:
            status = 429
            await self._send_json(
                tracked_send,
                status,
                {"detail": "Request limit reached. Please wait before trying again."},
                [(b"retry-after", str(retry_after).encode("ascii"))],
            )
            self._record(path, status, started, body_bytes, request_id)
            return

        if method == "POST" and path == "/laneballs/frame-results":
            headers = {key.lower(): value for key, value in scope.get("headers", [])}
            content_length = headers.get(b"content-length")
            if content_length:
                try:
                    declared_size = int(content_length)
                except ValueError:
                    status = 400
                    await self._send_json(tracked_send, status, {"detail": "Invalid Content-Length header."})
                    self._record(path, status, started, body_bytes, request_id)
                    return
                if declared_size > self.max_request_bytes:
                    status = 413
                    await self._send_json(tracked_send, status, {"detail": "Request body is too large."})
                    self._record(path, status, started, body_bytes, request_id)
                    return

            parts: list[bytes] = []
            while True:
                message = await receive()
                if message["type"] != "http.request":
                    if message["type"] == "http.disconnect":
                        status = 499
                    self._record(path, status, started, body_bytes, request_id)
                    return
                part = message.get("body", b"")
                body_bytes += len(part)
                if body_bytes > self.max_request_bytes:
                    status = 413
                    await self._send_json(tracked_send, status, {"detail": "Request body is too large."})
                    self._record(path, status, started, body_bytes, request_id)
                    return
                parts.append(part)
                if not message.get("more_body", False):
                    break

            body = b"".join(parts)
            body_sent = False

            async def replay_body() -> dict[str, Any]:
                nonlocal body_sent
                if not body_sent:
                    body_sent = True
                    return {"type": "http.request", "body": body, "more_body": False}
                return await receive()

            receive_for_app = replay_body
        else:
            receive_for_app = receive

        try:
            await self.app(scope, receive_for_app, tracked_send)
        finally:
            self._record(path, status, started, body_bytes, request_id)

    def _record(self, path: str, status: int, started: float, body_bytes: int, request_id: str) -> None:
        latency_ms = (time.perf_counter() - started) * 1000
        self.monitor.record(path, status, latency_ms, body_bytes)
        logger.info(
            "request id=%s status=%s path=%s bytes=%s duration_ms=%.1f",
            request_id,
            status,
            self.monitor.path_key(path),
            body_bytes,
            latency_ms,
        )
