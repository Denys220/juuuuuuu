"""Mock avatar controller — records what a real VTube Studio would have been told."""
from __future__ import annotations

from typing import Any

from agent.providers.avatar.base import AvatarController


class MockAvatarController(AvatarController):
    name = "mock"

    def __init__(self) -> None:
        self.connected = True
        self.current_emotion = "neutral"
        self.current_animation = "idle"
        self.speaking = False

    def status(self) -> tuple[str, str]:
        return "MOCK", "VTube Studio не підключено — дії логуються"

    async def connect(self) -> bool:
        self.connected = True
        return True

    async def disconnect(self) -> None:
        self.connected = False

    async def set_emotion(self, emotion: str, **kwargs) -> dict[str, Any]:
        self.current_emotion = emotion
        return {"mode": "mock", "emotion": emotion, "hotkey": kwargs.get("hotkey", "")}

    async def play_animation(self, animation: str, **kwargs) -> dict[str, Any]:
        self.current_animation = animation
        return {"mode": "mock", "animation": animation, "duration": kwargs.get("duration", 2)}

    async def start_speaking(self) -> None:
        self.speaking = True

    async def stop_speaking(self) -> None:
        self.speaking = False
