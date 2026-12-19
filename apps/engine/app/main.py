"""FastAPI entrypoint for the ChronoMesh Time-Travel & Self-Healing Control Plane."""

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api import policies_router, runs_router, scenarios_router, stream_router
from app.config import Settings, get_settings
from app.core.chaos import ChaosFaultProxy
from app.core.events import EventBus
from app.core.healer import SelfHealingCoordinator
from app.core.llm import MultiModelRouter
from app.core.safeguards import DailyTokenBudgetTracker, SlidingWindowRateLimiter
from app.db.repository import ControlPlaneRepository
from app.db.session import DatabaseManager
from app.scenarios import get_scenario
from app.schemas import ChaosFaultConfig, HealthResponse


async def _seed_showcase_if_empty(
    db_manager: DatabaseManager,
    coordinator: SelfHealingCoordinator,
    event_bus: EventBus,
) -> bool:
    """Seed one rich self-healed FinOps showcase trace when booting on an empty DB."""
    async with db_manager.session() as session:
        existing = await ControlPlaneRepository(session).list_runs(limit=1)
    if existing:
        return False

    scenario_def = get_scenario("finops_refund")
    chaos_config = ChaosFaultConfig(enabled_faults=list(scenario_def.default_faults))
    chaos_proxy = ChaosFaultProxy(chaos_config) if chaos_config.enabled_faults else None
    workflow = scenario_def.build_workflow(chaos_proxy)
    breaker = scenario_def.build_breaker()
    oracle = scenario_def.build_oracle(event_bus)

    await coordinator.execute_run(
        workflow,
        initial_memory=dict(scenario_def.default_initial_memory),
        initial_messages=[dict(msg) for msg in scenario_def.default_initial_messages],
        chaos_config=chaos_config,
        breaker=breaker,
        oracle=oracle,
        run_id="run_showcase_finops",
        load_active_policies=False,
    )
    return True


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build and configure the FastAPI control-plane application."""
    runtime_settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        db_manager = DatabaseManager(runtime_settings.database_url)
        await db_manager.init_db()
        event_bus = EventBus()
        rate_limiter = SlidingWindowRateLimiter(
            max_requests=runtime_settings.rate_limit_requests_per_window,
            window_seconds=runtime_settings.rate_limit_window_seconds,
            enabled=runtime_settings.rate_limit_enabled,
        )
        budget_tracker = DailyTokenBudgetTracker(
            daily_limit_usd=runtime_settings.daily_budget_usd,
        )
        llm_router = MultiModelRouter.from_settings(
            runtime_settings,
            budget_tracker=budget_tracker,
        )
        coordinator = SelfHealingCoordinator(
            db_manager,
            event_bus=event_bus,
            llm_router=llm_router,
        )
        seed_coordinator = SelfHealingCoordinator(db_manager, event_bus=event_bus)
        background_tasks: set[asyncio.Task[Any]] = set()
        app.state.settings = runtime_settings
        app.state.db = db_manager
        app.state.event_bus = event_bus
        app.state.coordinator = coordinator
        app.state.rate_limiter = rate_limiter
        app.state.budget_tracker = budget_tracker
        app.state.llm_router = llm_router
        app.state.background_tasks = background_tasks
        app.state.sse_heartbeat_seconds = runtime_settings.sse_heartbeat_seconds
        app.state.started_at = time.monotonic()
        if runtime_settings.seed_showcase_on_startup:
            await _seed_showcase_if_empty(db_manager, seed_coordinator, event_bus)
        try:
            yield
        finally:
            for task in list(background_tasks):
                task.cancel()
            if background_tasks:
                await asyncio.gather(*background_tasks, return_exceptions=True)
            await db_manager.dispose()

    app = FastAPI(
        title=runtime_settings.app_name,
        version=runtime_settings.app_version,
        description=(
            "Active time-travel debugging, parallel counterfactual self-healing, "
            "and deterministic guardrail synthesis for multi-agent systems."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=runtime_settings.cors_origins,
        allow_origin_regex=runtime_settings.cors_origin_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(scenarios_router)
    app.include_router(runs_router)
    app.include_router(policies_router)
    app.include_router(stream_router)

    @app.get("/", tags=["system"])
    async def root(request: Request) -> dict[str, str]:
        cfg: Settings = request.app.state.settings
        return {
            "service": cfg.app_name,
            "version": cfg.app_version,
            "health": "/healthz",
            "docs": "/docs",
        }

    @app.get("/healthz", response_model=HealthResponse, tags=["system"])
    async def healthz(request: Request) -> HealthResponse:
        cfg: Settings = request.app.state.settings
        db_manager: DatabaseManager = request.app.state.db
        budget_tracker: DailyTokenBudgetTracker = request.app.state.budget_tracker
        llm_router: MultiModelRouter = request.app.state.llm_router
        budget_snap = budget_tracker.snapshot()
        llm_mode, active_provider, active_model = llm_router.active_mode_summary()
        db_ok, journal_mode = await db_manager.check_health()
        uptime = max(0.0, time.monotonic() - float(request.app.state.started_at))
        return HealthResponse(
            status="ok" if db_ok else "degraded",
            service=cfg.app_name,
            version=cfg.app_version,
            env=cfg.env,
            db_connected=db_ok,
            db_journal_mode=journal_mode,
            deterministic_fallback_enabled=cfg.deterministic_fallback_enabled,
            uptime_seconds=round(uptime, 3),
            daily_budget_usd=budget_snap.daily_limit_usd,
            daily_spend_usd=budget_snap.spent_usd,
            daily_budget_remaining_usd=budget_snap.remaining_usd,
            budget_fallback_active=budget_snap.cap_reached,
            rate_limit_enabled=cfg.rate_limit_enabled,
            llm_mode=llm_mode,
            active_llm_provider=active_provider,
            active_llm_model=active_model,
        )

    return app


app = create_app()
