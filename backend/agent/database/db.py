"""SQLite storage layer for the AI Streamer agent (MVP1)."""
from __future__ import annotations

import json
import sqlite3
import asyncio
from pathlib import Path
from typing import Any

DB_PATH = Path(__file__).resolve().parents[2] / "data" / "agent.db"

_JSON_FIELDS = [
    "personality", "likes", "dislikes", "catchphrases", "behavior_rules",
    "voice_config", "avatar_config", "emotion_config", "animation_config",
    "ai_config", "autonomous_config", "prompt_config", "event_reactions",
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS characters (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    personality TEXT DEFAULT '{}',
    speaking_style TEXT DEFAULT '',
    custom_instructions TEXT DEFAULT '',
    backstory TEXT DEFAULT '',
    likes TEXT DEFAULT '[]',
    dislikes TEXT DEFAULT '[]',
    catchphrases TEXT DEFAULT '[]',
    behavior_rules TEXT DEFAULT '[]',
    voice_config TEXT DEFAULT '{}',
    avatar_config TEXT DEFAULT '{}',
    emotion_config TEXT DEFAULT '[]',
    animation_config TEXT DEFAULT '[]',
    ai_config TEXT DEFAULT '{}',
    autonomous_config TEXT DEFAULT '{}',
    prompt_config TEXT DEFAULT '{}',
    event_reactions TEXT DEFAULT '[]',
    is_active INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS conversation (
    id TEXT PRIMARY KEY,
    character_id TEXT,
    role TEXT,
    user_name TEXT,
    text TEXT,
    emotion TEXT,
    action TEXT,
    created_at TEXT
);
CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY,
    level TEXT,
    source TEXT,
    message TEXT,
    created_at TEXT
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS viewers (
    id TEXT PRIMARY KEY,
    character_id TEXT,
    name TEXT,
    name_key TEXT,
    messages INTEGER DEFAULT 0,
    gifts INTEGER DEFAULT 0,
    likes INTEGER DEFAULT 0,
    follows INTEGER DEFAULT 0,
    joins INTEGER DEFAULT 0,
    last_gift TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    first_seen TEXT,
    last_seen TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_viewers_character_name
    ON viewers (character_id, name_key);
"""


def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = _connect()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
    finally:
        conn.close()


def _run(sql: str, params: tuple = (), *, fetch: str | None = None) -> Any:
    conn = _connect()
    try:
        cur = conn.execute(sql, params)
        if fetch == "one":
            row = cur.fetchone()
            return dict(row) if row else None
        if fetch == "all":
            return [dict(r) for r in cur.fetchall()]
        conn.commit()
        return None
    finally:
        conn.close()


async def query(sql: str, params: tuple = (), fetch: str | None = None) -> Any:
    """Async wrapper — sqlite3 is sync, so it runs off the event loop."""
    return await asyncio.to_thread(_run, sql, params, fetch=fetch)


def encode_row(data: dict) -> dict:
    """Serialise JSON-typed character fields for storage."""
    out = dict(data)
    for f in _JSON_FIELDS:
        if f in out and not isinstance(out[f], str):
            out[f] = json.dumps(out[f], ensure_ascii=False)
    return out


def decode_row(row: dict) -> dict:
    """Parse JSON-typed character fields back into Python objects."""
    out = dict(row)
    for f in _JSON_FIELDS:
        if f in out and isinstance(out[f], str):
            try:
                out[f] = json.loads(out[f])
            except (ValueError, TypeError):
                out[f] = {} if f.endswith("_config") and f != "emotion_config" else []
    out["is_active"] = bool(out.get("is_active"))
    return out
