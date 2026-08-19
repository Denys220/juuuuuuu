"""AutonomousManager — module scaffold for MVP4.

MVP1 only tracks silence and reports what it *would* decide; it never speaks by
itself, so no background loop runs.
"""
from __future__ import annotations

import time

from agent.core.models.schemas import AutonomousConfig


class AutonomousManager:
    def __init__(self) -> None:
        self.last_activity = time.time()
        self.enabled = False

    def touch(self) -> None:
        self.last_activity = time.time()

    def silence_seconds(self) -> float:
        return round(time.time() - self.last_activity, 1)

    def status(self, config: AutonomousConfig) -> tuple[str, str]:
        if not config.enabled:
            return "DISABLED", "Автономний режим вимкнено (MVP1)"
        return "IDLE", f"Тиша {self.silence_seconds()} с"

    def decide(self, config: AutonomousConfig) -> dict:
        """Pure decision helper — the caller decides whether to act on it."""
        silence = self.silence_seconds()
        if not config.enabled:
            return {"action": "wait", "reason": "disabled", "silence": silence}
        if silence < config.min_silence:
            return {"action": "wait", "reason": "чат активний", "silence": silence}
        return {"action": "start_topic", "reason": "чат мовчить", "silence": silence}
