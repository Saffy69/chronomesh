"""Typed runtime configuration for the ChronoMesh control-plane engine."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or `.env`."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        env_prefix="CHRONOMESH_",
        extra="ignore",
    )

    app_name: str = "ChronoMesh Control Plane Engine"
    app_version: str = "0.1.0"
    env: Literal["development", "staging", "production", "test"] = "development"
    host: str = "0.0.0.0"
    port: int = 8000
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "https://chronomesh-studio.vercel.app",
            "https://chronomesh.vercel.app",
        ]
    )
    cors_origin_regex: str | None = r"^https://chronomesh(-[a-z0-9-]+)?\.vercel\.app$"

    # Persistence: SQLite WAL locally, asyncpg PostgreSQL in cloud production
    database_url: str = "sqlite+aiosqlite:///./data/chronomesh.db"

    # Model routing & resilience
    primary_model: str = "gemini-2.5-flash"
    fallback_model: str = "gpt-4o-mini"
    deterministic_fallback_enabled: bool = True
    gemini_api_key: str | None = None
    openai_api_key: str | None = None
    openai_base_url: str = "https://api.openai.com/v1"
    llm_timeout_seconds: float = Field(default=15.0, gt=0.5)

    # Bounded execution & budget guardrails (Async Judging survival)
    max_run_cost_usd: float = Field(default=0.25, gt=0.0)
    daily_budget_usd: float = Field(default=5.00, gt=0.0)
    step_timeout_seconds: float = Field(default=20.0, gt=0.5)
    sse_heartbeat_seconds: float = Field(default=15.0, gt=1.0)
    rate_limit_enabled: bool = True
    rate_limit_requests_per_window: int = Field(default=60, ge=1)
    rate_limit_window_seconds: int = Field(default=60, ge=1)

    # First-visit UX: seed 1 rich self-healed showcase DAG when the database is empty
    seed_showcase_on_startup: bool = True

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: str | list[str]) -> list[str]:
        """Accept either a JSON list or a comma-separated string of origins."""
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                import json

                parsed = json.loads(stripped)
                if isinstance(parsed, list):
                    return [str(item).strip() for item in parsed if str(item).strip()]
            return [origin.strip() for origin in stripped.split(",") if origin.strip()]
        return value


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached runtime settings instance."""
    return Settings()
