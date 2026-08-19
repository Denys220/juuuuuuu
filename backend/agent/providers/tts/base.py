"""VoiceEngine interface."""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class VoiceEngine(ABC):
    name: str = "base"

    @abstractmethod
    async def speak(self, text: str, config: dict) -> dict[str, Any]: ...

    @abstractmethod
    async def stop(self) -> None: ...

    @abstractmethod
    async def test_voice(self, text: str, config: dict) -> dict[str, Any]: ...

    @abstractmethod
    def status(self) -> tuple[str, str]: ...
