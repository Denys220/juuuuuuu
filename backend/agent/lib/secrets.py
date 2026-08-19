"""Secret storage helper.

Secrets (stream keys, API keys) never go into SQLite, the character JSON or the
frontend — they live in backend/.env only, which is gitignored. The dashboard only
ever receives a masked preview.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"


def set_env_value(key: str, value: str) -> None:
    """Upsert KEY=value in backend/.env and in the live process environment."""
    ENV_PATH.touch(exist_ok=True)
    lines = ENV_PATH.read_text(encoding="utf-8").splitlines()
    pattern = re.compile(rf"^\s*{re.escape(key)}\s*=")
    replaced = False
    for i, line in enumerate(lines):
        if pattern.match(line):
            lines[i] = f"{key}={value}"
            replaced = True
            break
    if not replaced:
        lines.append(f"{key}={value}")
    ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.environ[key] = value


def get_env_value(key: str) -> str:
    return os.environ.get(key, "")


def mask_secret(value: str) -> str:
    """Never return a usable secret — only enough to recognise which one is stored."""
    if not value:
        return ""
    if len(value) <= 4:
        return "•" * len(value)
    return "•" * max(8, len(value) - 4) + value[-4:]
