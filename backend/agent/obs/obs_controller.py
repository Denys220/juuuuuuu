"""OBS WebSocket v5 controller — prepared module, MOCK MODE in MVP1."""
from __future__ import annotations

import os
from typing import Any


class OBSController:
    name = "obs"

    def __init__(self) -> None:
        self.host = os.environ.get("OBS_HOST", "127.0.0.1")
        self.port = int(os.environ.get("OBS_PORT", "4455"))
        self.enabled = os.environ.get("OBS_ENABLED", "false").lower() == "true"
        self.connected = False
        self.actions: list[dict] = []

    def status(self) -> tuple[str, str]:
        if not self.enabled:
            return "MOCK", "OBS вимкнено — дії лише логуються"
        return ("CONNECTED", f"ws://{self.host}:{self.port}") if self.connected else (
            "DISCONNECTED", f"OBS недоступний на {self.host}:{self.port}")

    def _record(self, action: str, **payload: Any) -> dict:
        entry = {"mode": "mock" if not self.enabled else "live", "action": action, **payload}
        self.actions.insert(0, entry)
        self.actions = self.actions[:50]
        return entry

    async def connect(self) -> bool:
        return self.connected

    async def disconnect(self) -> None:
        self.connected = False

    async def switch_scene(self, scene: str) -> dict:
        return self._record("switch_scene", scene=scene)

    async def show_source(self, source: str) -> dict:
        return self._record("show_source", source=source)

    async def hide_source(self, source: str) -> dict:
        return self._record("hide_source", source=source)

    async def play_media(self, media: str) -> dict:
        return self._record("play_media", media=media)

    async def update_text(self, source: str, text: str) -> dict:
        return self._record("update_text", source=source, text=text)
