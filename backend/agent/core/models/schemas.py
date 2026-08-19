"""Pydantic v2 schemas — the contract shared with the dashboard."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field


def new_id() -> str:
    return str(uuid.uuid4())


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Personality(BaseModel):
    confidence: int = 50
    friendliness: int = 50
    humor: int = 50
    sarcasm: int = 50
    energy: int = 50
    curiosity: int = 50
    emotionality: int = 50
    mystery: int = 50
    playfulness: int = 50
    patience: int = 50


class Catchphrase(BaseModel):
    id: str = Field(default_factory=new_id)
    text: str
    probability: int = 10
    cooldown: int = 300


class EmotionDef(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    intensity: int = 50
    duration: float = 2.0
    priority: int = 5
    cooldown: int = 0
    vts_hotkey: str = ""
    animation: str = ""


class AnimationDef(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    duration: float = 2.0
    hotkey: str = ""
    priority: int = 5
    cooldown: int = 0


class VoiceConfig(BaseModel):
    provider: str = "mock"
    voice: str = "uk-UA-PolinaNeural"
    language: str = "uk-UA"
    speed: float = 1.0
    pitch: float = 0.0
    volume: int = 100
    style: str = "general"
    emotion: str = "neutral"
    ssml_enabled: bool = False


class AvatarConfig(BaseModel):
    provider: str = "mock"
    model_name: str = "Pixopia"
    vts_host: str = "127.0.0.1"
    vts_port: int = 8001


class AIConfig(BaseModel):
    provider: str = "openai"
    model: str = "gpt-5.4"
    temperature: float = 0.8
    max_response_length: int = 300
    creativity: int = 70
    context_size: int = 10


class AutonomousConfig(BaseModel):
    enabled: bool = False
    min_silence: int = 30
    max_silence: int = 120
    topic_frequency: int = 40
    question_frequency: int = 30
    joke_frequency: int = 20
    story_frequency: int = 10


class PromptConfig(BaseModel):
    system_prompt: str = ""
    character_prompt: str = ""
    behavior_prompt: str = ""
    conversation_prompt: str = ""
    autonomous_prompt: str = ""
    moderation_prompt: str = ""


class BehaviorRule(BaseModel):
    id: str = Field(default_factory=new_id)
    condition: str
    emotion: str = "neutral"
    animation: str = "idle"
    enabled: bool = True


class EventReaction(BaseModel):
    id: str = Field(default_factory=new_id)
    event: str
    emotion: str = "happy"
    animation: str = "wave"
    response_enabled: bool = True
    cooldown: int = 10


class CharacterBase(BaseModel):
    name: str = "New Character"
    description: str = ""
    personality: Personality = Field(default_factory=Personality)
    speaking_style: str = ""
    custom_instructions: str = ""
    backstory: str = ""
    likes: list[str] = Field(default_factory=list)
    dislikes: list[str] = Field(default_factory=list)
    catchphrases: list[Catchphrase] = Field(default_factory=list)
    behavior_rules: list[BehaviorRule] = Field(default_factory=list)
    voice_config: VoiceConfig = Field(default_factory=VoiceConfig)
    avatar_config: AvatarConfig = Field(default_factory=AvatarConfig)
    emotion_config: list[EmotionDef] = Field(default_factory=list)
    animation_config: list[AnimationDef] = Field(default_factory=list)
    ai_config: AIConfig = Field(default_factory=AIConfig)
    autonomous_config: AutonomousConfig = Field(default_factory=AutonomousConfig)
    prompt_config: PromptConfig = Field(default_factory=PromptConfig)
    event_reactions: list[EventReaction] = Field(default_factory=list)


class Character(CharacterBase):
    id: str = Field(default_factory=new_id)
    is_active: bool = False
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)


class CharacterSummary(BaseModel):
    id: str
    name: str
    description: str
    is_active: bool
    updated_at: str


class AIResponse(BaseModel):
    """Structured AI output — never plain text."""
    text: str
    emotion: str = "neutral"
    action: str = "idle"
    duration: float = 2.0


class ChatRequest(BaseModel):
    message: str
    user_name: str = "Guest"


class ChatTurn(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    user_name: str
    text: str
    emotion: str
    action: str
    created_at: str


class PipelineStep(BaseModel):
    stage: str
    status: str
    detail: str


class ChatResponse(BaseModel):
    character_id: str
    character_name: str
    user_message: str
    response: AIResponse
    voice_status: str
    avatar_status: str
    ai_status: str
    state: str
    pipeline: list[PipelineStep]


class TestVoiceRequest(BaseModel):
    text: str = "Привіт, я Pixopia."


class TestAvatarRequest(BaseModel):
    emotion: str = "happy"
    animation: str = "wave"


class TestReactionRequest(BaseModel):
    message: str = "Привіт Pixopia"
    user_name: str = "Tester"


class EventSimulateRequest(BaseModel):
    event: Literal["chat_message", "follow", "like", "gift", "viewer_join", "keyword"]
    user_name: str = "Viewer"
    message: str = ""
    gift: str = "Rose"


class EventSimulateResponse(BaseModel):
    event: str
    user_name: str
    trigger_text: str
    handled: bool
    reason: str = ""
    cooldown_remaining: float = 0.0
    configured_emotion: str = ""
    configured_animation: str = ""
    viewer_note: str = ""
    response: AIResponse | None = None
    ai_status: str = "SKIPPED"
    voice_status: str = "SKIPPED"
    avatar_status: str = "SKIPPED"
    state: str = "IDLE"
    pipeline: list[PipelineStep] = Field(default_factory=list)


class Viewer(BaseModel):
    id: str
    character_id: str
    name: str
    name_key: str
    messages: int = 0
    gifts: int = 0
    likes: int = 0
    follows: int = 0
    joins: int = 0
    last_gift: str = ""
    notes: str = ""
    first_seen: str
    last_seen: str


class ViewerSummary(BaseModel):
    name: str
    total: int
    messages: int
    gifts: int
    likes: int
    follows: int
    joins: int
    last_gift: str
    is_regular: bool
    first_seen: str
    last_seen: str


class QueueItem(BaseModel):
    id: str
    event: str
    user_name: str
    gift: str = ""
    message: str = ""
    status: Literal["pending", "processing", "done", "failed"] = "pending"
    queued_at: str


class EnqueueRequest(BaseModel):
    event: Literal["chat_message", "follow", "like", "gift", "viewer_join", "keyword"]
    user_name: str = "Viewer"
    message: str = ""
    gift: str = "Rose"


class BurstRequest(BaseModel):
    count: int = Field(default=6, ge=1, le=25)


class QueueSnapshot(BaseModel):
    processing: QueueItem | None = None
    pending: list[QueueItem] = Field(default_factory=list)
    pending_count: int = 0
    results: list[EventSimulateResponse] = Field(default_factory=list)
    worker_running: bool = False


class ServiceStatus(BaseModel):
    name: str
    status: str
    detail: str = ""


class StatusResponse(BaseModel):
    agent_state: str
    services: list[ServiceStatus]
    character_id: str | None = None
    character_name: str | None = None
    current_emotion: str
    current_action: str
    current_topic: str
    ai_model: str
    voice_name: str


class LogEntry(BaseModel):
    id: str
    level: str
    source: str
    message: str
    created_at: str


class SettingsModel(BaseModel):
    ai_provider: str = "openai"
    ai_model: str = "gpt-5.4"
    tts_provider: str = "mock"
    avatar_provider: str = "mock"
    obs_enabled: bool = False
    tiktok_enabled: bool = False


class ActionResult(BaseModel):
    ok: bool
    message: str
    data: dict[str, Any] = Field(default_factory=dict)
