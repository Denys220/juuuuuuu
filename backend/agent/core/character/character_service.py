"""CRUD + activation + import/export for characters, backed by SQLite."""
from __future__ import annotations

from agent.core.character.defaults import build_pixopia
from agent.core.models.schemas import Character, CharacterBase, CharacterSummary, new_id, now_iso
from agent.database.db import decode_row, encode_row, query

_COLUMNS = [
    "id", "name", "description", "personality", "speaking_style", "custom_instructions",
    "backstory", "likes", "dislikes", "catchphrases", "behavior_rules", "voice_config",
    "avatar_config", "emotion_config", "animation_config", "ai_config",
    "autonomous_config", "prompt_config", "event_reactions", "is_active",
    "created_at", "updated_at",
]


async def _insert(character: Character) -> Character:
    data = encode_row(character.model_dump())
    data["is_active"] = 1 if character.is_active else 0
    placeholders = ",".join("?" for _ in _COLUMNS)
    await query(
        f"INSERT INTO characters ({','.join(_COLUMNS)}) VALUES ({placeholders})",
        tuple(data[c] for c in _COLUMNS),
    )
    return character


async def list_characters() -> list[CharacterSummary]:
    rows = await query(
        "SELECT id, name, description, is_active, updated_at FROM characters ORDER BY created_at",
        fetch="all",
    )
    return [CharacterSummary(**{**r, "is_active": bool(r["is_active"])}) for r in rows]


async def get_character(character_id: str) -> Character | None:
    row = await query("SELECT * FROM characters WHERE id = ?", (character_id,), fetch="one")
    return Character(**decode_row(row)) if row else None


async def get_active() -> Character | None:
    row = await query("SELECT * FROM characters WHERE is_active = 1 LIMIT 1", fetch="one")
    if not row:
        row = await query("SELECT * FROM characters ORDER BY created_at LIMIT 1", fetch="one")
    return Character(**decode_row(row)) if row else None


async def create_character(payload: CharacterBase) -> Character:
    character = Character(**payload.model_dump())
    existing = await list_characters()
    character.is_active = not existing
    return await _insert(character)


async def update_character(character_id: str, payload: CharacterBase) -> Character | None:
    current = await get_character(character_id)
    if not current:
        return None
    updated = Character(
        **payload.model_dump(),
        id=current.id,
        is_active=current.is_active,
        created_at=current.created_at,
        updated_at=now_iso(),
    )
    data = encode_row(updated.model_dump())
    data["is_active"] = 1 if updated.is_active else 0
    assignments = ",".join(f"{c} = ?" for c in _COLUMNS if c != "id")
    await query(
        f"UPDATE characters SET {assignments} WHERE id = ?",
        tuple(data[c] for c in _COLUMNS if c != "id") + (character_id,),
    )
    return updated


async def duplicate_character(character_id: str) -> Character | None:
    current = await get_character(character_id)
    if not current:
        return None
    clone = current.model_copy(update={
        "id": new_id(),
        "name": f"{current.name} (копія)",
        "is_active": False,
        "created_at": now_iso(),
        "updated_at": now_iso(),
    })
    return await _insert(clone)


async def delete_character(character_id: str) -> bool:
    current = await get_character(character_id)
    if not current:
        return False
    await query("DELETE FROM characters WHERE id = ?", (character_id,))
    if current.is_active:
        remaining = await query("SELECT id FROM characters ORDER BY created_at LIMIT 1", fetch="one")
        if remaining:
            await query("UPDATE characters SET is_active = 1 WHERE id = ?", (remaining["id"],))
    return True


async def activate_character(character_id: str) -> Character | None:
    current = await get_character(character_id)
    if not current:
        return None
    await query("UPDATE characters SET is_active = 0")
    await query("UPDATE characters SET is_active = 1 WHERE id = ?", (character_id,))
    current.is_active = True
    return current


async def import_character(payload: dict) -> Character:
    payload = {k: v for k, v in payload.items()
               if k not in {"id", "is_active", "created_at", "updated_at"}}
    base = CharacterBase(**payload)
    character = Character(**base.model_dump())
    return await _insert(character)


async def ensure_seed() -> None:
    """Idempotent: create Pixopia the first time the database is empty."""
    rows = await query("SELECT id FROM characters LIMIT 1", fetch="one")
    if not rows:
        await _insert(build_pixopia())
