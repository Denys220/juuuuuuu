"""AIProvider interface — the brain never imports an SDK directly."""
from __future__ import annotations

from abc import ABC, abstractmethod


class AIProvider(ABC):
    name: str = "base"

    @abstractmethod
    async def generate_response(
        self, system_prompt: str, user_message: str, history: list[dict], **kwargs
    ) -> str:
        """Return the raw model output (expected to be JSON text)."""

    @abstractmethod
    def status(self) -> tuple[str, str]:
        """Return (status, detail): CONNECTED | MOCK | NOT CONFIGURED | ERROR."""
