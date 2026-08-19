"""AvatarController interface."""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class AvatarController(ABC):
    name: str = "base"

    @abstractmethod
    async def connect(self) -> bool: ...

    @abstractmethod
    async def disconnect(self) -> None: ...

    @abstractmethod
    async def set_emotion(self, emotion: str, **kwargs) -> dict[str, Any]: ...

    @abstractmethod
    async def play_animation(self, animation: str, **kwargs) -> dict[str, Any]: ...

    @abstractmethod
    async def start_speaking(self) -> None: ...

    @abstractmethod
    async def stop_speaking(self) -> None: ...

    @abstractmethod
    def status(self) -> tuple[str, str]: ...
