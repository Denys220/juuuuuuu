"""TikTok LIVE listener — interface only.

MVP1 deliberately makes NO connection to TikTok. A real integration must first be
checked against current official TikTok documentation and legal access paths.
This module holds no AI logic; it only forwards events to the EventManager.
"""
from __future__ import annotations

from typing import Any


class TikTokListener:
    name = "tiktok"

    def __init__(self, event_manager: Any = None) -> None:
        self.event_manager = event_manager
        self.running = False
        self.username = ""

    def status(self) -> tuple[str, str]:
        if self.running:
            return "CONNECTED", f"@{self.username}"
        return "NOT CONFIGURED", "TikTok інтеграція заплановна на MVP2"

    async def start(self, username: str = "") -> dict:
        self.username = username
        return {"started": False, "reason": "TikTok інтеграція недоступна у MVP1"}

    async def stop(self) -> dict:
        self.running = False
        return {"stopped": True}

    async def events(self) -> list[dict]:
        return []
