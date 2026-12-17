"""Tests for FastAPI bootstrap, typed settings, CORS, and SQLite-WAL `/healthz`."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from app.config import Settings
from app.main import create_app


def test_settings_parses_comma_and_json_cors_origins() -> None:
    """Settings should parse both comma-separated and JSON array CORS strings."""
    cfg_csv = Settings(cors_origins="http://localhost:3000, https://chronomesh.vercel.app")
    assert cfg_csv.cors_origins == ["http://localhost:3000", "https://chronomesh.vercel.app"]

    cfg_json = Settings(cors_origins='["http://localhost:3000","http://127.0.0.1:3000"]')
    assert cfg_json.cors_origins == ["http://localhost:3000", "http://127.0.0.1:3000"]


@pytest.mark.asyncio
async def test_healthz_verifies_sqlite_wal_and_cors(tmp_path: Path) -> None:
    """FastAPI lifespan should initialize SQLite in WAL mode and serve `/healthz`."""
    db_file = tmp_path / "chronomesh_test.db"
    settings = Settings(
        env="test",
        database_url=f"sqlite+aiosqlite:///{db_file}",
        cors_origins=["http://localhost:3000"],
        seed_showcase_on_startup=False,
    )
    app = create_app(settings=settings)

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            root_resp = await client.get("/")
            assert root_resp.status_code == 200
            assert root_resp.json()["health"] == "/healthz"

            health_resp = await client.get(
                "/healthz",
                headers={"Origin": "http://localhost:3000"},
            )
            assert health_resp.status_code == 200
            assert health_resp.headers.get("access-control-allow-origin") == "http://localhost:3000"

            body = health_resp.json()
            assert body["status"] == "ok"
            assert body["env"] == "test"
            assert body["db_connected"] is True
            assert body["db_journal_mode"] == "wal"
            assert body["deterministic_fallback_enabled"] is True
            assert body["uptime_seconds"] >= 0.0


@pytest.mark.asyncio
async def test_showcase_seed_on_fresh_startup_and_idempotency(tmp_path: Path) -> None:
    """Fresh DB startup seeds one healed FinOps showcase trace + policy idempotently."""
    db_file = tmp_path / "chronomesh_showcase.db"
    settings = Settings(
        env="development",
        database_url=f"sqlite+aiosqlite:///{db_file}",
        seed_showcase_on_startup=True,
    )

    # Boot #1: fresh DB -> seeds showcase trace + active policy
    app1 = create_app(settings=settings)
    async with app1.router.lifespan_context(app1):
        transport = httpx.ASGITransport(app=app1)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            runs_resp = await client.get("/api/v1/runs")
            assert runs_resp.status_code == 200
            runs = runs_resp.json()
            assert len(runs) == 1
            seeded = runs[0]
            assert seeded["run_id"] == "run_showcase_finops"
            assert seeded["scenario_id"] == "finops_refund"
            assert seeded["status"] == "completed"
            assert seeded["healed_count"] >= 1

            policies_resp = await client.get("/api/v1/policies?scenario_id=finops_refund")
            assert policies_resp.status_code == 200
            policies = policies_resp.json()
            assert len(policies) >= 1
            assert any(item["policy"]["enabled"] for item in policies)

    # Boot #2: existing DB -> idempotent (does not duplicate showcase run)
    app2 = create_app(settings=settings)
    async with app2.router.lifespan_context(app2):
        transport = httpx.ASGITransport(app=app2)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            runs_resp = await client.get("/api/v1/runs")
            assert runs_resp.status_code == 200
            assert len(runs_resp.json()) == 1

            # Re-run under the exact same schema_drift fault -> 0 retries!
            rerun_resp = await client.post(
                "/api/v1/runs",
                json={
                    "scenario_id": "finops_refund",
                    "chaos_config": {"enabled_faults": ["schema_drift"]},
                    "load_active_policies": True,
                    "async_mode": False,
                },
            )
            assert rerun_resp.status_code == 200
            rerun = rerun_resp.json()["run"]
            assert rerun["status"] == "completed"
            assert rerun["total_retries"] == 0
