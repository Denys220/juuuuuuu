"""Short-term conversation memory (SQLite-backed).

MVP1 keeps only the recent window; the interface is deliberately shaped so a
long-term/vector memory can be added behind it later without touching the brain.
"""
from __future__ import annotations

from agent.core.models.schemas import ChatTurn, new_id, now_iso
from agent.database.db import query


class ConversationManager:
    def __init__(self, window: int = 20) -> None:
        self.window = window
        self.current_topic = "—"
        self.current_emotion = "neutral"
        self.current_action = "idle"

    async def add(self, character_id: str, role: str, user_name: str, text: str,
                  emotion: str = "", action: str = "") -> None:
        await query(
            "INSERT INTO conversation (id, character_id, role, user_name, text, emotion, action, created_at)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (new_id(), character_id, role, user_name, text, emotion, action, now_iso()),
        )
        if role == "assistant":
            self.current_emotion = emotion or self.current_emotion
            self.current_action = action or self.current_action
        else:
            self.current_topic = (text[:40] + "…") if len(text) > 40 else text

    async def history(self, character_id: str, limit: int | None = None) -> list[dict]:
        rows = await query(
            "SELECT * FROM conversation WHERE character_id = ? ORDER BY created_at DESC LIMIT ?",
            (character_id, limit or self.window),
            fetch="all",
        )
        return list(reversed(rows))

    async def turns(self, character_id: str, limit: int = 50) -> list[ChatTurn]:
        rows = await self.history(character_id, limit)
        return [
            ChatTurn(
                id=r["id"], role=r["role"], user_name=r["user_name"] or "",
                text=r["text"], emotion=r["emotion"] or "", action=r["action"] or "",
                created_at=r["created_at"],
            )
            for r in rows
        ]

    async def clear(self, character_id: str) -> None:
        await query("DELETE FROM conversation WHERE character_id = ?", (character_id,))
        self.current_topic = "—"
