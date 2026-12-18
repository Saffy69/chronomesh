"""Unit and API tests for async-judging safeguards (rate limits, USD budgets, fallback)."""

from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.config import Settings
from app.core.breaker import BudgetCeiling, CircuitBreaker
from app.core.llm import (
    LLMProviderError,
    LLMRequest,
    LLMResponse,
    MultiModelRouter,
    RecordedFixtureProvider,
)
from app.core.safeguards import DailyTokenBudgetTracker, SlidingWindowRateLimiter
from app.main import create_app


class _FakeClock:
    def __init__(self, start: float = 100.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class _StubLiveProvider:
    def __init__(self, *, provider_name: str = "gemini", cost_usd: float = 0.05) -> None:
        self._provider_name = provider_name
        self._cost_usd = cost_usd
        self.call_count = 0

    @property
    def provider_name(self) -> str:
        return self._provider_name

    def is_configured(self) -> bool:
        return True

    async def complete(self, request: LLMRequest, *, model_id: str) -> LLMResponse:
        self.call_count += 1
        return LLMResponse(
            content=f"live-{self.call_count}",
            model_id=model_id,
            provider=self._provider_name,
            input_tokens=100,
            output_tokens=40,
            cost_usd=self._cost_usd,
            latency_ms=12.0,
            used_fallback=False,
            used_deterministic_fixture=False,
        )


def test_sliding_window_rate_limiter_enforces_and_recovers() -> None:
    clock = _FakeClock(start=1000.0)
    limiter = SlidingWindowRateLimiter(max_requests=3, window_seconds=10, clock=clock)

    for expected_remaining in (2, 1, 0):
        decision = limiter.check("203.0.113.10")
        assert decision.allowed is True
        assert decision.remaining == expected_remaining

    blocked = limiter.check("203.0.113.10")
    assert blocked.allowed is False
    assert blocked.remaining == 0
    assert blocked.retry_after_seconds == 10

    # Different client IP is unaffected
    other = limiter.check("198.51.100.42")
    assert other.allowed is True
    assert other.remaining == 2

    # Advance past the 10-second sliding window
    clock.advance(10.1)
    recovered = limiter.check("203.0.113.10")
    assert recovered.allowed is True
    assert recovered.remaining == 2


def test_daily_token_budget_tracker_caps_and_rolls_over_utc_day() -> None:
    current_day = [date(2027, 1, 2)]
    tracker = DailyTokenBudgetTracker(daily_limit_usd=0.10, today_fn=lambda: current_day[0])

    assert tracker.can_spend_live() is True
    tracker.record_live_spend(0.06)
    assert tracker.can_spend_live() is True
    tracker.record_live_spend(0.05)
    assert tracker.can_spend_live() is False

    snap = tracker.snapshot()
    assert snap.cap_reached is True
    assert snap.spent_usd == pytest.approx(0.11)
    assert snap.remaining_usd == 0.0
    assert snap.live_calls == 2

    # Simulate UTC midnight rollover
    current_day[0] = date(2027, 1, 3)
    assert tracker.can_spend_live() is True
    next_snap = tracker.snapshot()
    assert next_snap.cap_reached is False
    assert next_snap.spent_usd == 0.0
    assert next_snap.remaining_usd == pytest.approx(0.10)


@pytest.mark.asyncio
async def test_router_falls_back_to_fixtures_when_daily_budget_exhausted() -> None:
    live = _StubLiveProvider(provider_name="gemini", cost_usd=0.06)
    tracker = DailyTokenBudgetTracker(daily_limit_usd=0.10)
    router = MultiModelRouter(
        primary_model="gemini-2.5-flash",
        fallback_model="gpt-4o-mini",
        deterministic_fallback_enabled=True,
        providers={"gemini": live},
        fixture_provider=RecordedFixtureProvider(),
        budget_tracker=tracker,
    )

    req = LLMRequest(messages=[{"role": "user", "content": "check invoice"}])
    r1 = await router.complete(req)
    assert r1.used_deterministic_fixture is False
    assert live.call_count == 1

    r2 = await router.complete(req)
    assert r2.used_deterministic_fixture is False
    assert live.call_count == 2
    assert tracker.snapshot().cap_reached is True

    # Third call exceeds cap -> seamlessly serves deterministic fixture without calling live API
    r3 = await router.complete(req)
    assert r3.used_deterministic_fixture is True
    assert r3.used_fallback is True
    assert live.call_count == 2
    assert tracker.snapshot().fixture_fallback_calls == 1


@pytest.mark.asyncio
async def test_router_raises_429_when_budget_exhausted_and_fallback_disabled() -> None:
    live = _StubLiveProvider(provider_name="gemini", cost_usd=0.20)
    tracker = DailyTokenBudgetTracker(daily_limit_usd=0.10)
    tracker.record_live_spend(0.10)
    router = MultiModelRouter(
        primary_model="gemini-2.5-flash",
        deterministic_fallback_enabled=False,
        providers={"gemini": live},
        budget_tracker=tracker,
    )

    with pytest.raises(LLMProviderError) as exc_info:
        await router.complete(LLMRequest(messages=[{"role": "user", "content": "hi"}]))
    assert exc_info.value.status_code == 429
    assert live.call_count == 0


def test_breaker_with_max_cost_ceiling_caps_without_relaxing() -> None:
    strict = CircuitBreaker(budget=BudgetCeiling(max_cost_usd=0.05))
    assert strict.with_max_cost_ceiling(0.25)._budget is not None
    assert strict.with_max_cost_ceiling(0.25)._budget.max_cost_usd == pytest.approx(0.05)

    loose = CircuitBreaker(budget=BudgetCeiling(max_cost_usd=1.00))
    assert loose.with_max_cost_ceiling(0.25)._budget is not None
    assert loose.with_max_cost_ceiling(0.25)._budget.max_cost_usd == pytest.approx(0.25)


@pytest.mark.asyncio
async def test_api_rate_limit_and_healthz_budget_telemetry(tmp_path: Path) -> None:
    db_file = tmp_path / "safeguards.db"
    settings = Settings(
        env="test",
        database_url=f"sqlite+aiosqlite:///{db_file}",
        seed_showcase_on_startup=False,
        rate_limit_enabled=True,
        rate_limit_requests_per_window=2,
        rate_limit_window_seconds=60,
        daily_budget_usd=3.50,
    )
    app = create_app(settings)

    async with app.router.lifespan_context(app):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            health = await client.get("/healthz")
            assert health.status_code == 200
            h_body = health.json()
            assert h_body["daily_budget_usd"] == pytest.approx(3.50)
            assert h_body["daily_spend_usd"] == pytest.approx(0.0)
            assert h_body["daily_budget_remaining_usd"] == pytest.approx(3.50)
            assert h_body["budget_fallback_active"] is False
            assert h_body["rate_limit_enabled"] is True

            payload = {
                "scenario_id": "finops_refund",
                "chaos_config": {"enabled_faults": []},
                "load_active_policies": False,
            }
            headers = {"X-Forwarded-For": "203.0.113.77"}

            first = await client.post("/api/v1/runs", json=payload, headers=headers)
            assert first.status_code == 200

            second = await client.post("/api/v1/runs", json=payload, headers=headers)
            assert second.status_code == 200

            third = await client.post("/api/v1/runs", json=payload, headers=headers)
            assert third.status_code == 429
            assert int(third.headers["Retry-After"]) >= 1
            assert third.headers["X-RateLimit-Limit"] == "2"
            assert third.headers["X-RateLimit-Remaining"] == "0"

            # Read-only endpoints stay completely available to the same IP
            scenarios = await client.get("/api/v1/scenarios", headers=headers)
            assert scenarios.status_code == 200

            # A different judge IP is unaffected
            other_judge = await client.post(
                "/api/v1/runs",
                json=payload,
                headers={"X-Forwarded-For": "198.51.100.88"},
            )
            assert other_judge.status_code == 200
