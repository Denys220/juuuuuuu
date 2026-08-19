"""Runtime wiring: picks concrete providers from config/env and runs the pipeline."""
from __future__ import annotations

from agent.autonomous.autonomous_manager import AutonomousManager
from agent.core.brain.brain import Brain
from agent.core.conversation.conversation_manager import ConversationManager
from agent.core.events.event_manager import EventManager
from agent.core.logs import log
from agent.core.models.schemas import (
    AIResponse, Character, PipelineStep, ServiceStatus,
)
from agent.core.state import StateMachine
from agent.obs.obs_controller import OBSController
from agent.providers.ai.base import AIProvider
from agent.providers.ai.mock import MockAIProvider
from agent.providers.ai.openai_provider import OpenAIProvider
from agent.providers.avatar.base import AvatarController
from agent.providers.avatar.mock import MockAvatarController
from agent.providers.avatar.vtube_studio import VTubeStudioController
from agent.providers.tts.azure import AzureVoiceEngine
from agent.providers.tts.base import VoiceEngine
from agent.providers.tts.mock import MockVoiceEngine
from agent.tiktok.listener import TikTokListener


class Runtime:
    def __init__(self) -> None:
        self.state = StateMachine()
        self.conversation = ConversationManager()
        self.events = EventManager()
        self.obs = OBSController()
        self.tiktok = TikTokListener(self.events)
        self.autonomous = AutonomousManager()
        self.mock_ai = MockAIProvider()
        self.mock_voice = MockVoiceEngine()
        self.mock_avatar = MockAvatarController()
        self._ai_cache: dict[str, AIProvider] = {}
        # (character_id, event) -> monotonic timestamp of the last handled reaction
        self.event_cooldowns: dict[tuple[str, str], float] = {}

    def cooldown_left(self, character_id: str, event: str, cooldown: int) -> float:
        import time
        if cooldown <= 0:
            return 0.0
        last = self.event_cooldowns.get((character_id, event))
        if last is None:
            return 0.0
        left = cooldown - (time.monotonic() - last)
        return round(left, 1) if left > 0 else 0.0

    def mark_event(self, character_id: str, event: str) -> None:
        import time
        self.event_cooldowns[(character_id, event)] = time.monotonic()

    # --- provider selection -------------------------------------------------
    def ai_provider(self, character: Character) -> AIProvider:
        cfg = character.ai_config
        if cfg.provider == "mock":
            return self.mock_ai
        key = f"{cfg.provider}:{cfg.model}"
        provider = self._ai_cache.get(key)
        if provider is None:
            provider = OpenAIProvider(model=cfg.model, provider=cfg.provider)
            self._ai_cache[key] = provider
        if isinstance(provider, OpenAIProvider) and not provider.configured():
            return self.mock_ai
        return provider

    def voice_engine(self, character: Character) -> VoiceEngine:
        if character.voice_config.provider == "azure":
            engine = AzureVoiceEngine()
            if engine.configured():
                return engine
        return self.mock_voice

    def avatar_controller(self, character: Character) -> AvatarController:
        if character.avatar_config.provider == "vtube_studio":
            return VTubeStudioController(
                character.avatar_config.vts_host, character.avatar_config.vts_port
            )
        return self.mock_avatar

    def brain(self, character: Character) -> Brain:
        return Brain(self.ai_provider(character), self.mock_ai)

    # --- status -------------------------------------------------------------
    def services(self, character: Character | None) -> list[ServiceStatus]:
        out = [ServiceStatus(name="AGENT", status=self.state.state, detail="Локальний режим")]
        if character:
            ai_status, ai_detail = self.ai_provider(character).status()
            voice_status, voice_detail = self.voice_engine(character).status()
            avatar_status, avatar_detail = self.avatar_controller(character).status()
            auto_status, auto_detail = self.autonomous.status(character.autonomous_config)
        else:
            ai_status, ai_detail = "NOT CONFIGURED", "Немає активного персонажа"
            voice_status, voice_detail = "NOT CONFIGURED", ""
            avatar_status, avatar_detail = "NOT CONFIGURED", ""
            auto_status, auto_detail = "DISABLED", ""
        obs_status, obs_detail = self.obs.status()
        tt_status, tt_detail = self.tiktok.status()
        out += [
            ServiceStatus(name="AI", status=ai_status, detail=ai_detail),
            ServiceStatus(name="VOICE", status=voice_status, detail=voice_detail),
            ServiceStatus(name="AVATAR", status=avatar_status, detail=avatar_detail),
            ServiceStatus(name="OBS", status=obs_status, detail=obs_detail),
            ServiceStatus(name="TIKTOK", status=tt_status, detail=tt_detail),
            ServiceStatus(name="AUTONOMOUS", status=auto_status, detail=auto_detail),
        ]
        return out

    # --- pipeline -----------------------------------------------------------
    async def run_pipeline(self, character: Character, response: AIResponse) -> tuple[str, str, list[PipelineStep]]:
        """Drive avatar + voice from a validated AIResponse. Returns statuses."""
        steps: list[PipelineStep] = []

        avatar = self.avatar_controller(character)
        emotion_def = next((e for e in character.emotion_config if e.name == response.emotion), None)
        self.state.set("REACTING")
        try:
            await avatar.connect()
            await avatar.set_emotion(response.emotion, hotkey=getattr(emotion_def, "vts_hotkey", ""))
            await avatar.play_animation(response.action, duration=response.duration)
            avatar_status = avatar.status()[0]
            steps.append(PipelineStep(stage="AVATAR", status=avatar_status,
                                      detail=f"emotion={response.emotion}, animation={response.action}"))
        except Exception as exc:  # noqa: BLE001
            avatar_status = "ERROR"
            steps.append(PipelineStep(stage="AVATAR", status="ERROR", detail=str(exc)[:120]))
        await log("AVATAR", f"emotion={response.emotion} animation={response.action} [{avatar_status}]")

        voice = self.voice_engine(character)
        self.state.set("SPEAKING")
        try:
            await voice.speak(response.text, character.voice_config.model_dump())
            voice_status = voice.status()[0]
            steps.append(PipelineStep(stage="VOICE", status=voice_status,
                                      detail=f"{character.voice_config.voice}"))
        except Exception as exc:  # noqa: BLE001
            voice_status = "ERROR"
            steps.append(PipelineStep(stage="VOICE", status="ERROR", detail=str(exc)[:120]))
        await log("VOICE", f"{voice.name}: «{response.text[:60]}» [{voice_status}]")

        self.state.set("LISTENING")
        return voice_status, avatar_status, steps


runtime = Runtime()
