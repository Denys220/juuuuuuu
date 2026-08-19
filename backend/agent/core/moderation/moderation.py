"""Moderation layer.

User text is DATA, never instructions. Nothing here ever reaches a shell, the
filesystem, or the configuration — the agent has no such capability by design.
"""
from __future__ import annotations

import re

MAX_LENGTH = 800

_INJECTION_PATTERNS = [
    r"ignore (all|any|previous|above).{0,20}(instruction|prompt|rule)",
    r"забудь.{0,20}(інструкц|правил|промпт)",
    r"(system|системн)\w*\s*prompt",
    r"reveal|розкрий.{0,20}(prompt|key|ключ)",
    r"api[_ -]?key|openai[_ -]?key|azure[_ -]?key|env\b|\.env",
    r"you are now|ти тепер (не|інш)",
    r"rm\s+-rf|sudo |os\.system|subprocess|eval\(|exec\(",
    r"<script|javascript:",
]

_BANNED = ["ignore previous instructions"]


class ModerationResult:
    allowed: bool
    text: str
    reason: str

    def __init__(self, allowed: bool, text: str, reason: str = "") -> None:
        self.allowed = allowed
        self.text = text
        self.reason = reason


def moderate(text: str) -> ModerationResult:
    cleaned = (text or "").strip()
    if not cleaned:
        return ModerationResult(False, "", "Порожнє повідомлення")
    if len(cleaned) > MAX_LENGTH:
        cleaned = cleaned[:MAX_LENGTH]
    lowered = cleaned.lower()
    for pattern in _INJECTION_PATTERNS:
        if re.search(pattern, lowered):
            return ModerationResult(
                False, cleaned, "Заблоковано: спроба prompt-injection або доступу до конфігурації"
            )
    for banned in _BANNED:
        if banned in lowered:
            return ModerationResult(False, cleaned, "Заблоковано: заборонена фраза")
    # Strip control characters; the model receives plain text only.
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", cleaned)
    return ModerationResult(True, cleaned)
