"""OpenAI-family provider, routed through the Emergent universal LLM key."""
from __future__ import annotations

import os
import uuid

from agent.providers.ai.base import AIProvider


class OpenAIProvider(AIProvider):
    name = "openai"

    def __init__(self, model: str = "gpt-5.4", provider: str = "openai") -> None:
        self.model = model
        self.provider = provider
        self.api_key = os.environ.get("EMERGENT_LLM_KEY") or os.environ.get("OPENAI_API_KEY", "")
        self.last_error = ""

    def configured(self) -> bool:
        return bool(self.api_key)

    def status(self) -> tuple[str, str]:
        if self.last_error:
            return "ERROR", self.last_error
        if not self.configured():
            return "NOT CONFIGURED", "Немає EMERGENT_LLM_KEY / OPENAI_API_KEY"
        return "CONNECTED", f"{self.provider}/{self.model}"

    async def generate_response(
        self, system_prompt: str, user_message: str, history: list[dict], **kwargs
    ) -> str:
        if not self.configured():
            raise RuntimeError("AI provider is not configured")
        from emergentintegrations.llm.chat import LlmChat, UserMessage

        transcript = ""
        for turn in history[-10:]:
            who = turn.get("user_name") or turn.get("role", "")
            transcript += f"{who}: {turn.get('text', '')}\n"
        prompt = user_message if not transcript else (
            f"Попередній діалог:\n{transcript}\nНове повідомлення:\n{user_message}"
        )

        chat = LlmChat(
            api_key=self.api_key,
            session_id=kwargs.get("session_id") or str(uuid.uuid4()),
            system_message=system_prompt,
        ).with_model(self.provider, self.model)
        try:
            reply = await chat.send_message(UserMessage(text=prompt))
            self.last_error = ""
            return reply if isinstance(reply, str) else str(reply)
        except Exception as exc:  # noqa: BLE001 - surfaced as AI OFFLINE, never a crash
            self.last_error = str(exc)[:200]
            raise
