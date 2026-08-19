"""Mock voice engine — simulates timing so the pipeline is fully exercisable."""
from __future__ import annotations

from typing import Any

from agent.providers.tts.base import VoiceEngine


class MockVoiceEngine(VoiceEngine):
    name = "mock"

    def __init__(self) -> None:
        self.speaking = False

    def status(self) -> tuple[str, str]:
        return "MOCK", "Azure не налаштовано — синтез симулюється"

    def _estimate(self, text: str, config: dict) -> float:
        speed = float(config.get("speed", 1.0)) or 1.0
        return round(max(0.5, len(text) / 14.0) / speed, 2)

    async def speak(self, text: str, config: dict) -> dict[str, Any]:
        self.speaking = True
        duration = self._estimate(text, config)
        self.speaking = False
        return {
            "mode": "mock", "spoken": text, "estimated_duration": duration,
            "voice": config.get("voice", ""), "language": config.get("language", ""),
            "audio_url": None,
        }

    async def stop(self) -> None:
        self.speaking = False

    async def test_voice(self, text: str, config: dict) -> dict[str, Any]:
        return await self.speak(text, config)
