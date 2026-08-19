"""Deterministic fallback provider — keeps the pipeline testable with no API key."""
from __future__ import annotations

import json
import random

from agent.providers.ai.base import AIProvider

_GREETINGS = ["привіт", "hello", "hi", "хай", "вітаю", "здоров"]


class MockAIProvider(AIProvider):
    name = "mock"

    def status(self) -> tuple[str, str]:
        return "MOCK", "Відповіді генеруються локально, без LLM"

    async def generate_response(
        self, system_prompt: str, user_message: str, history: list[dict], **kwargs
    ) -> str:
        low = user_message.lower()
        if any(g in low for g in _GREETINGS):
            payload = {"text": "Привіт! Нарешті ти прийшов.", "emotion": "happy", "action": "wave", "duration": 2}
        elif "?" in user_message:
            payload = {
                "text": "Цікаве питання. Дай подумати... відповідь десь між «так» і «майже».",
                "emotion": "curious", "action": "thinking", "duration": 3,
            }
        else:
            payload = {
                "text": random.choice([
                    "Хм, продовжуй — мені подобається, куди це йде.",
                    "Записала. Це буде в моєму архіві дивних фактів.",
                    "Знаєш, я саме про це й думала.",
                ]),
                "emotion": random.choice(["neutral", "playful", "mysterious"]),
                "action": random.choice(["nod", "idle", "look_at_camera"]),
                "duration": 2,
            }
        return json.dumps(payload, ensure_ascii=False)
