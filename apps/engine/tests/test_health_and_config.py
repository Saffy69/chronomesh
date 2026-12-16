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
