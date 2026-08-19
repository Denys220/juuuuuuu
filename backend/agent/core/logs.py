"""Persistent log stream shown on the dashboard Logs page."""
from __future__ import annotations

from agent.core.models.schemas import LogEntry, new_id, now_iso
from agent.database.db import query


async def log(source: str, message: str, level: str = "INFO") -> None:
    await query(
        "INSERT INTO logs (id, level, source, message, created_at) VALUES (?,?,?,?,?)",
        (new_id(), level, source, message, now_iso()),
    )


async def recent(limit: int = 200) -> list[LogEntry]:
    rows = await query(
        "SELECT * FROM logs ORDER BY created_at DESC LIMIT ?", (limit,), fetch="all"
    )
    return [LogEntry(**r) for r in rows]


async def clear() -> None:
    await query("DELETE FROM logs")
