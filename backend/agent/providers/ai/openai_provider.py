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

        def build_chat(with_params: bool):
            chat = LlmChat(
                api_key=self.api_key,
                session_id=kwargs.get("session_id") or str(uuid.uuid4()),
                system_message=system_prompt,
            ).with_model(self.provider, self.model)
            if not with_params or not params:
                return chat
            try:
                return chat.with_params(**params)
            except Exception:  # noqa: BLE001
                return chat

        # Character AI settings must actually reach the model, not just the prompt.
        params: dict = {}
        if kwargs.get("temperature") is not None:
            params["temperature"] = float(kwargs["temperature"])
        if kwargs.get("max_tokens"):
            params["max_tokens"] = int(kwargs["max_tokens"])
        if kwargs.get("top_p") is not None:
            params["top_p"] = float(kwargs["top_p"])

        for use_params in (True, False):
            try:
                reply = await build_chat(use_params).send_message(UserMessage(text=prompt))
                self.last_error = ""
                return reply if isinstance(reply, str) else str(reply)
            except Exception as exc:  # noqa: BLE001 - surfaced as AI OFFLINE, never a crash
                message = str(exc)
                unsupported = (
                    "does not support parameters" in message
                    or "UnsupportedParamsError" in message
                    or "Unrecognized request argument" in message
                )
                # A model that rejects a tuning param must not cost us the turn.
                if use_params and params and unsupported:
                    continue
                self.last_error = message[:200]
                raise
