"""AI Brain: prompt assembly + structured-output parsing with repair and fallback."""
from __future__ import annotations

import json
import random
import re
import time

from agent.core.models.schemas import AIResponse, Character
from agent.providers.ai.base import AIProvider

_catchphrase_last_used: dict[str, float] = {}


def build_system_prompt(character: Character) -> str:
    p = character.personality
    prompts = character.prompt_config
    traits = ", ".join(f"{k}={v}" for k, v in p.model_dump().items())
    emotions = ", ".join(e.name for e in character.emotion_config) or "neutral"
    animations = ", ".join(a.name for a in character.animation_config) or "idle"
    parts = [
        prompts.system_prompt,
        f"\nІМ'Я: {character.name}",
        f"ОПИС: {character.description}",
        f"ХАРАКТЕР (0-100): {traits}",
        f"СТИЛЬ МОВЛЕННЯ: {character.speaking_style}",
        f"BACKSTORY: {character.backstory}",
        f"ПОДОБАЄТЬСЯ: {', '.join(character.likes) or '—'}",
        f"НЕ ПОДОБАЄТЬСЯ: {', '.join(character.dislikes) or '—'}",
        f"ДОДАТКОВІ ІНСТРУКЦІЇ: {character.custom_instructions}",
        f"\n{prompts.character_prompt}",
        f"{prompts.behavior_prompt}",
        f"{prompts.conversation_prompt}",
        f"{prompts.moderation_prompt}",
        f"\nДОСТУПНІ ЕМОЦІЇ (обери рівно одну): {emotions}",
        f"ДОСТУПНІ ДІЇ/АНІМАЦІЇ (обери рівно одну): {animations}",
        f"МАКСИМАЛЬНА ДОВЖИНА ВІДПОВІДІ: {character.ai_config.max_response_length} символів.",
    ]
    phrase = pick_catchphrase(character)
    if phrase:
        parts.append(f"Можеш природно вплести свою фразу: «{phrase}»")
    return "\n".join(x for x in parts if x and x.strip())


def pick_catchphrase(character: Character) -> str | None:
    now = time.time()
    for cp in character.catchphrases:
        last = _catchphrase_last_used.get(cp.id, 0.0)
        if now - last < cp.cooldown:
            continue
        if random.randint(1, 100) <= max(0, cp.probability):
            _catchphrase_last_used[cp.id] = now
            return cp.text
    return None


def _extract_json(raw: str) -> dict | None:
    if not raw:
        return None
    text = raw.strip()
    text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.MULTILINE).strip()
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        pass
    match = re.search(r"\{.*\}", text, flags=re.DOTALL)
    if match:
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except ValueError:
            return None
    return None


def _coerce(data: dict, character: Character) -> AIResponse:
    emotions = {e.name for e in character.emotion_config} or {"neutral"}
    animations = {a.name for a in character.animation_config} or {"idle"}
    emotion = str(data.get("emotion") or "neutral").strip().lower()
    action = str(data.get("action") or "idle").strip().lower()
    try:
        duration = float(data.get("duration") or 2)
    except (TypeError, ValueError):
        duration = 2.0
    return AIResponse(
        text=str(data.get("text") or "").strip() or "…",
        emotion=emotion if emotion in emotions else "neutral",
        action=action if action in animations else "idle",
        duration=max(0.5, min(duration, 15.0)),
    )


class Brain:
    """Turns a moderated message into a validated AIResponse. Never raises."""

    def __init__(self, provider: AIProvider, fallback: AIProvider) -> None:
        self.provider = provider
        self.fallback = fallback

    async def think(self, character: Character, message: str, history: list[dict]) -> tuple[AIResponse, str, str]:
        """Return (response, ai_status, detail)."""
        system_prompt = build_system_prompt(character)
        attempts = [message, message + "\n\n(Відповідай ЛИШЕ валідним JSON з ключами text, emotion, action, duration.)"]
        for attempt in attempts:
            try:
                raw = await self.provider.generate_response(
                    system_prompt, attempt, history, session_id=character.id
                )
            except Exception as exc:  # noqa: BLE001 - degrade, never crash
                return await self._fallback(character, message, history, f"AI помилка: {str(exc)[:120]}")
            data = _extract_json(raw)
            if data:
                return _coerce(data, character), "OK", self.provider.name
            if raw and raw.strip():
                # Model answered in plain text — salvage it rather than losing the turn.
                salvaged = _coerce({"text": raw.strip()[:400]}, character)
                return salvaged, "OK", f"{self.provider.name} (текст без JSON, виправлено)"
        return await self._fallback(character, message, history, "Не вдалося отримати валідний формат")

    async def _fallback(self, character: Character, message: str, history: list[dict],
                        reason: str) -> tuple[AIResponse, str, str]:
        try:
            raw = await self.fallback.generate_response(
                build_system_prompt(character), message, history
            )
            data = _extract_json(raw) or {}
            return _coerce(data, character), "FALLBACK", reason
        except Exception:  # noqa: BLE001
            return (
                AIResponse(text="Здається, мій мозок зараз офлайн. Спробуй ще раз.",
                           emotion="sad", action="idle", duration=2),
                "OFFLINE", reason,
            )
