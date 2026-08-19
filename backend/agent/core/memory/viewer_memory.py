"""Viewer memory — long-lived per-viewer facts the character can greet people with.

This is the first piece of long-term memory: short-term conversation still lives in
ConversationManager, while counts here survive restarts and history clearing.
"""
from __future__ import annotations

from agent.core.models.schemas import Viewer, new_id, now_iso
from agent.database.db import query

REGULAR_THRESHOLD = 3

_EVENT_COLUMN = {
    "gift": "gifts",
    "like": "likes",
    "follow": "follows",
    "viewer_join": "joins",
    "chat_message": "messages",
    "keyword": "messages",
}


def _key(name: str) -> str:
    return (name or "").strip().lower()


async def get_viewer(character_id: str, name: str) -> Viewer | None:
    row = await query(
        "SELECT * FROM viewers WHERE character_id = ? AND name_key = ?",
        (character_id, _key(name)), fetch="one",
    )
    return Viewer(**row) if row else None


async def record_interaction(character_id: str, name: str, event: str,
                             gift: str = "") -> Viewer | None:
    """Upsert the viewer and bump the counter matching this event."""
    clean = (name or "").strip()
    if not clean:
        return None
    column = _EVENT_COLUMN.get(event, "messages")
    existing = await get_viewer(character_id, clean)
    if existing is None:
        await query(
            "INSERT INTO viewers (id, character_id, name, name_key, messages, gifts, likes,"
            " follows, joins, last_gift, notes, first_seen, last_seen)"
            " VALUES (?,?,?,?,0,0,0,0,0,?,'',?,?)",
            (new_id(), character_id, clean, _key(clean),
             gift if (event == "gift" and gift) else "", now_iso(), now_iso()),
        )
    await query(
        f"UPDATE viewers SET {column} = {column} + 1, last_seen = ?"
        + (", last_gift = ?" if event == "gift" and gift else "")
        + " WHERE character_id = ? AND name_key = ?",
        ((now_iso(), gift, character_id, _key(clean)) if event == "gift" and gift
         else (now_iso(), character_id, _key(clean))),
    )
    return await get_viewer(character_id, clean)


async def list_viewers(character_id: str, limit: int = 100) -> list[Viewer]:
    rows = await query(
        "SELECT * FROM viewers WHERE character_id = ?"
        " ORDER BY (gifts * 3 + follows * 2 + likes + messages + joins) DESC, last_seen DESC"
        " LIMIT ?",
        (character_id, limit), fetch="all",
    )
    return [Viewer(**r) for r in rows]


def total_interactions(viewer: Viewer) -> int:
    return viewer.messages + viewer.gifts + viewer.likes + viewer.follows + viewer.joins


def is_regular(viewer: Viewer) -> bool:
    return total_interactions(viewer) >= REGULAR_THRESHOLD


def build_viewer_context(viewer: Viewer | None) -> str:
    """A short briefing the brain uses to greet returning viewers personally."""
    if viewer is None:
        return ""
    total = total_interactions(viewer)
    if total <= 1:
        return (
            f"ПРО ГЛЯДАЧА: «{viewer.name}» — ти бачиш його вперше. "
            "Познайомся коротко, не вдавай, що вже знаєш його."
        )
    facts = []
    if viewer.gifts:
        facts.append(f"подарунків: {viewer.gifts}" + (f" (останній — «{viewer.last_gift}»)" if viewer.last_gift else ""))
    if viewer.follows:
        facts.append(f"підписок: {viewer.follows}")
    if viewer.likes:
        facts.append(f"лайків: {viewer.likes}")
    if viewer.messages:
        facts.append(f"повідомлень: {viewer.messages}")
    if viewer.joins:
        facts.append(f"заходив у стрім: {viewer.joins}")
    status = "ПОСТІЙНИЙ глядач" if is_regular(viewer) else "уже знайомий глядач"
    line = (
        f"ПРО ГЛЯДАЧА: «{viewer.name}» — {status}, усього взаємодій {total}"
        + (f"; {', '.join(facts)}" if facts else "") + "."
    )
    if is_regular(viewer):
        line += (
            " Привітайся особисто, як зі знайомим: назви його на ім'я і згадай, "
            "що він уже не вперше з тобою. Не вдавай, що це перша зустріч."
        )
    if viewer.notes:
        line += f" Нотатка про нього: {viewer.notes}"
    return line
