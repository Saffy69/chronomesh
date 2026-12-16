"""Async SQLAlchemy 2.0 database engine and SQLite-WAL session manager."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.db.models import Base


def _ensure_sqlite_parent_dir(database_url: str) -> None:
    """Create the parent folder for file-backed SQLite databases if missing."""
    prefix = "sqlite+aiosqlite:///"
    if not database_url.startswith(prefix):
        return
    raw_path = database_url[len(prefix) :]
    if raw_path in ("", ":memory:") or raw_path.startswith("file:"):
        return
    Path(raw_path).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)


def _configure_sqlite_pragmas(dbapi_connection: Any, _connection_record: Any) -> None:
    """Enable WAL journaling, foreign keys, and busy timeouts on SQLite connections."""
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA synchronous=NORMAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.execute("PRAGMA busy_timeout=5000;")
    finally:
        cursor.close()


class DatabaseManager:
    """Manages async SQLAlchemy engine lifecycle and session creation."""

    def __init__(self, database_url: str) -> None:
        self.database_url = database_url
        self._is_sqlite = database_url.startswith("sqlite")
        if self._is_sqlite:
            _ensure_sqlite_parent_dir(database_url)

        self.engine: AsyncEngine = create_async_engine(
            database_url,
            echo=False,
            future=True,
            pool_pre_ping=True,
        )

        if self._is_sqlite:
            event.listen(self.engine.sync_engine, "connect", _configure_sqlite_pragmas)

        self.session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
            bind=self.engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )

    async def init_db(self) -> None:
        """Create database tables if they do not yet exist."""
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    async def check_health(self) -> tuple[bool, str]:
        """Verify database connectivity and return active journal mode."""
        try:
            async with self.engine.connect() as conn:
                if self._is_sqlite:
                    result = await conn.execute(text("PRAGMA journal_mode;"))
                    mode = str(result.scalar_one_or_none() or "unknown").lower()
                    return True, mode
                await conn.execute(text("SELECT 1;"))
                return True, "postgres"
        except Exception:
            return False, "unavailable"

    @asynccontextmanager
    async def session(self) -> AsyncIterator[AsyncSession]:
        """Yield an async session with automatic commit/rollback semantics."""
        async with self.session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    async def dispose(self) -> None:
        """Cleanly dispose connection pools on shutdown."""
        await self.engine.dispose()
