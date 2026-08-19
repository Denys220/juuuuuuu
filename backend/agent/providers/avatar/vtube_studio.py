"""VTube Studio controller.

Real socket work belongs to a later MVP; today it reports NOT CONFIGURED / ERROR
honestly instead of pretending to be connected.
"""
from __future__ import annotations

import os
from typing import Any

from agent.providers.avatar.base import AvatarController


class VTubeStudioController(AvatarController):
    name = "vtube_studio"

    def __init__(self, host: str | None = None, port: int | None = None) -> None:
        self.host = host or os.environ.get("VTS_HOST", "127.0.0.1")
        self.port = port or int(os.environ.get("VTS_PORT", "8001"))
        self.connected = False
        self.last_error = ""
        self.current_emotion = "neutral"
        self.current_animation = "idle"
        self.speaking = False

    def status(self) -> tuple[str, str]:
        if self.last_error:
            return "ERROR", self.last_error
        if self.connected:
            return "CONNECTED", f"ws://{self.host}:{self.port}"
        return "DISCONNECTED", f"VTube Studio недоступна на {self.host}:{self.port}"

    async def connect(self) -> bool:
        import asyncio
        try:
            reader, writer = await asyncio.wait_for(
                asyncio.open_connection(self.host, self.port), timeout=2
            )
            writer.close()
            await writer.wait_closed()
            del reader
            self.connected = True
            self.last_error = ""
        except Exception as exc:  # noqa: BLE001
            self.connected = False
            self.last_error = str(exc)[:200]
        return self.connected

    async def disconnect(self) -> None:
        self.connected = False

    async def set_emotion(self, emotion: str, **kwargs) -> dict[str, Any]:
        if not self.connected:
            raise RuntimeError("VTube Studio is not connected")
        self.current_emotion = emotion
        return {"mode": "vtube_studio", "emotion": emotion, "hotkey": kwargs.get("hotkey", "")}

    async def play_animation(self, animation: str, **kwargs) -> dict[str, Any]:
        if not self.connected:
            raise RuntimeError("VTube Studio is not connected")
        self.current_animation = animation
        return {"mode": "vtube_studio", "animation": animation}

    async def start_speaking(self) -> None:
        self.speaking = True

    async def stop_speaking(self) -> None:
        self.speaking = False
