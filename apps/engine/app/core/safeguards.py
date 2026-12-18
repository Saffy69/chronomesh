"""Production safeguards for unattended async judging: rate limiting and USD budgets."""

from __future__ import annotations

import math
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from threading import Lock

from fastapi import HTTPException, Request


@dataclass(frozen=True, slots=True)
class RateLimitDecision:
    """Result of evaluating a sliding-window rate-limit check."""

    allowed: bool
    limit: int
    remaining: int
    retry_after_seconds: int


class SlidingWindowRateLimiter:
    """Thread-safe in-memory per-IP sliding-window rate limiter.

    Protects mutation endpoints (`POST /runs`, `POST /runs/{id}/fork`,
    `PATCH /policies/{id}`) from runaway traffic during the async judging window
    while leaving read-only inspection and SSE streams unrestricted.
    """

    def __init__(
        self,
        *,
        max_requests: int = 60,
        window_seconds: int = 60,
        enabled: bool = True,
        max_tracked_keys: int = 4096,
        clock: Callable[[], float] | None = None,
    ) -> None:
        if max_requests < 1:
            raise ValueError("max_requests must be >= 1")
        if window_seconds < 1:
            raise ValueError("window_seconds must be >= 1")
        self._max_requests = max_requests
        self._window_seconds = float(window_seconds)
        self._enabled = enabled
        self._max_tracked_keys = max_tracked_keys
        self._clock = clock or time.monotonic
        self._buckets: dict[str, deque[float]] = {}
        self._lock = Lock()

    @property
    def enabled(self) -> bool:
        return self._enabled

    @property
    def max_requests(self) -> int:
        return self._max_requests

    @property
    def window_seconds(self) -> int:
        return int(self._window_seconds)

    def check(self, key: str) -> RateLimitDecision:
        """Record a request for `key` if allowed, otherwise compute `Retry-After`."""
        if not self._enabled:
            return RateLimitDecision(
                allowed=True,
                limit=self._max_requests,
                remaining=self._max_requests,
                retry_after_seconds=0,
            )

        now = self._clock()
        cutoff = now - self._window_seconds

        with self._lock:
            if len(self._buckets) >= self._max_tracked_keys and key not in self._buckets:
                self._prune_expired_locked(cutoff)

            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = deque()
                self._buckets[key] = bucket

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= self._max_requests:
                oldest = bucket[0]
                retry_after = max(1, math.ceil((oldest + self._window_seconds) - now))
                return RateLimitDecision(
                    allowed=False,
                    limit=self._max_requests,
                    remaining=0,
                    retry_after_seconds=retry_after,
                )

            bucket.append(now)
            remaining = max(0, self._max_requests - len(bucket))
            return RateLimitDecision(
                allowed=True,
                limit=self._max_requests,
                remaining=remaining,
                retry_after_seconds=0,
            )

    def reset(self) -> None:
        """Clear all tracked client buckets (useful in tests)."""
        with self._lock:
            self._buckets.clear()

    def _prune_expired_locked(self, cutoff: float) -> None:
        stale_keys = [
            client_key
            for client_key, entries in self._buckets.items()
            if not entries or entries[-1] <= cutoff
        ]
        for client_key in stale_keys:
            self._buckets.pop(client_key, None)


def extract_client_ip(request: Request) -> str:
    """Resolve client IP behind reverse proxies (`X-Forwarded-For`, `X-Real-IP`)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_hop = forwarded.split(",")[0].strip()
        if first_hop:
            return first_hop
    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()
    if request.client is not None and request.client.host:
        return request.client.host
    return "unknown"


def require_mutation_rate_limit(request: Request) -> None:
    """FastAPI dependency enforcing per-IP sliding-window limits on mutation routes."""
    limiter: SlidingWindowRateLimiter | None = getattr(request.app.state, "rate_limiter", None)
    if limiter is None or not limiter.enabled:
        return

    client_ip = extract_client_ip(request)
    decision = limiter.check(client_ip)
    if not decision.allowed:
        raise HTTPException(
            status_code=429,
            detail=(
                f"Rate limit exceeded ({decision.limit} requests per "
                f"{limiter.window_seconds}s). Retry in {decision.retry_after_seconds}s."
            ),
            headers={
                "Retry-After": str(decision.retry_after_seconds),
                "X-RateLimit-Limit": str(decision.limit),
                "X-RateLimit-Remaining": "0",
            },
        )


@dataclass(frozen=True, slots=True)
class DailyBudgetSnapshot:
    """Serializable point-in-time view of UTC daily LLM spend and cap status."""

    date_utc: str
    daily_limit_usd: float
    spent_usd: float
    remaining_usd: float
    cap_reached: bool
    live_calls: int
    fixture_fallback_calls: int


class DailyTokenBudgetTracker:
    """UTC-day rolling USD budget cap for live LLM calls with seamless fixture fallback."""

    def __init__(
        self,
        *,
        daily_limit_usd: float = 5.00,
        today_fn: Callable[[], date] | None = None,
    ) -> None:
        if daily_limit_usd <= 0.0:
            raise ValueError("daily_limit_usd must be > 0")
        self._daily_limit_usd = round(float(daily_limit_usd), 6)
        self._today_fn = today_fn or (lambda: datetime.now(UTC).date())
        self._current_date: date = self._today_fn()
        self._spent_usd: float = 0.0
        self._live_calls: int = 0
        self._fixture_fallback_calls: int = 0
        self._lock = Lock()

    @property
    def daily_limit_usd(self) -> float:
        return self._daily_limit_usd

    def _roll_if_new_day_locked(self) -> None:
        today = self._today_fn()
        if today != self._current_date:
            self._current_date = today
            self._spent_usd = 0.0
            self._live_calls = 0
            self._fixture_fallback_calls = 0

    def can_spend_live(self, estimated_cost_usd: float = 0.0) -> bool:
        """Return True if live LLM spend remains strictly under the UTC daily cap."""
        with self._lock:
            self._roll_if_new_day_locked()
            projected = self._spent_usd + max(0.0, float(estimated_cost_usd))
            return projected < self._daily_limit_usd

    def record_live_spend(self, cost_usd: float) -> float:
        """Add measured live LLM call cost to today's UTC ledger and return total."""
        with self._lock:
            self._roll_if_new_day_locked()
            self._spent_usd = round(self._spent_usd + max(0.0, float(cost_usd)), 6)
            self._live_calls += 1
            return self._spent_usd

    def record_fixture_fallback(self) -> None:
        """Track calls gracefully served via deterministic fixtures."""
        with self._lock:
            self._roll_if_new_day_locked()
            self._fixture_fallback_calls += 1

    def snapshot(self) -> DailyBudgetSnapshot:
        """Return an immutable snapshot for `/healthz` and telemetry dashboards."""
        with self._lock:
            self._roll_if_new_day_locked()
            remaining = round(max(0.0, self._daily_limit_usd - self._spent_usd), 6)
            return DailyBudgetSnapshot(
                date_utc=self._current_date.isoformat(),
                daily_limit_usd=self._daily_limit_usd,
                spent_usd=self._spent_usd,
                remaining_usd=remaining,
                cap_reached=self._spent_usd >= self._daily_limit_usd,
                live_calls=self._live_calls,
                fixture_fallback_calls=self._fixture_fallback_calls,
            )
