"""All agent endpoints. Registered on api_router (prefix /api) from server.py."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from agent.core import logs as log_store
from agent.core.brain.brain import build_system_prompt
from agent.core.character import character_service as chars
from agent.core.character.defaults import (
    DEFAULT_ANIMATIONS, DEFAULT_EMOTIONS, default_animations, default_emotions, default_prompts,
)
from agent.core.events.event_queue import event_queue
from agent.core.events.event_service import EVENT_TRIGGERS, process_event
from agent.core.logs import log
from agent.core.memory import viewer_memory
from agent.core.models.schemas import (
    ActionResult, AIResponse, BurstRequest, Character, CharacterBase, CharacterSummary,
    ChatRequest, ChatResponse, ChatTurn, EnqueueRequest, EventSimulateRequest,
    EventSimulateResponse, LogEntry, PipelineStep, QueueSnapshot, SettingsModel,
    StatusResponse, TestAvatarRequest, TestReactionRequest, TestVoiceRequest, ViewerSummary,
)
from agent.core.moderation.moderation import moderate
from agent.database.db import query
from agent.runtime import runtime

router = APIRouter()


async def _active_or_404() -> Character:
    character = await chars.get_active()
    if not character:
        raise HTTPException(status_code=404, detail="Немає жодного персонажа")
    return character


# ---------------------------------------------------------------- status ----
@router.get("/status", response_model=StatusResponse)
async def get_status() -> StatusResponse:
    character = await chars.get_active()
    return StatusResponse(
        agent_state=runtime.state.state,
        services=runtime.services(character),
        character_id=character.id if character else None,
        character_name=character.name if character else None,
        current_emotion=runtime.conversation.current_emotion,
        current_action=runtime.conversation.current_action,
        current_topic=runtime.conversation.current_topic,
        ai_model=character.ai_config.model if character else "—",
        voice_name=character.voice_config.voice if character else "—",
    )


# ------------------------------------------------------------ characters ----
@router.get("/characters", response_model=list[CharacterSummary])
async def list_characters() -> list[CharacterSummary]:
    return await chars.list_characters()


@router.post("/characters", response_model=Character)
async def create_character(payload: CharacterBase) -> Character:
    if not payload.emotion_config:
        payload.emotion_config = default_emotions()
    if not payload.animation_config:
        payload.animation_config = default_animations()
    if not payload.prompt_config.system_prompt:
        payload.prompt_config = default_prompts()
    character = await chars.create_character(payload)
    await log("CHARACTER", f"Створено персонажа {character.name}")
    return character


@router.get("/characters/{character_id}", response_model=Character)
async def get_character(character_id: str) -> Character:
    character = await chars.get_character(character_id)
    if not character:
        raise HTTPException(status_code=404, detail="Персонажа не знайдено")
    return character


@router.put("/characters/{character_id}", response_model=Character)
async def update_character(character_id: str, payload: CharacterBase) -> Character:
    character = await chars.update_character(character_id, payload)
    if not character:
        raise HTTPException(status_code=404, detail="Персонажа не знайдено")
    await log("CHARACTER", f"Оновлено персонажа {character.name}")
    return character


@router.delete("/characters/{character_id}", response_model=ActionResult)
async def delete_character(character_id: str) -> ActionResult:
    ok = await chars.delete_character(character_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Персонажа не знайдено")
    await log("CHARACTER", f"Видалено персонажа {character_id}")
    return ActionResult(ok=True, message="Персонажа видалено")


@router.post("/characters/{character_id}/activate", response_model=Character)
async def activate_character(character_id: str) -> Character:
    character = await chars.activate_character(character_id)
    if not character:
        raise HTTPException(status_code=404, detail="Персонажа не знайдено")
    await log("CHARACTER", f"Активовано персонажа {character.name}")
    return character


@router.post("/characters/{character_id}/duplicate", response_model=Character)
async def duplicate_character(character_id: str) -> Character:
    character = await chars.duplicate_character(character_id)
    if not character:
        raise HTTPException(status_code=404, detail="Персонажа не знайдено")
    await log("CHARACTER", f"Дубльовано персонажа {character.name}")
    return character


@router.get("/characters/{character_id}/export")
async def export_character(character_id: str) -> JSONResponse:
    character = await chars.get_character(character_id)
    if not character:
        raise HTTPException(status_code=404, detail="Персонажа не знайдено")
    data = character.model_dump()
    for key in ("id", "is_active", "created_at", "updated_at"):
        data.pop(key, None)
    return JSONResponse(content=data)


class ImportPayload(BaseModel):
    data: dict


@router.post("/characters/import", response_model=Character)
async def import_character(payload: ImportPayload) -> Character:
    try:
        character = await chars.import_character(payload.data)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"Некоректний JSON персонажа: {exc}") from exc
    await log("CHARACTER", f"Імпортовано персонажа {character.name}")
    return character


# ------------------------------------------------------------------ chat ----
async def _run_turn(message: str, user_name: str) -> ChatResponse:
    character = await _active_or_404()
    runtime.autonomous.touch()
    runtime.state.set("LISTENING")

    check = moderate(message)
    await log("USER", f"{user_name}: {message}")
    if not check.allowed:
        await log("MODERATION", check.reason, level="WARN")
        response = AIResponse(
            text="Гарна спроба, але ці теми — не для чату.",
            emotion="annoyed", action="shake_head", duration=2,
        )
        voice_status, avatar_status, steps = await runtime.run_pipeline(character, response)
        return ChatResponse(
            character_id=character.id, character_name=character.name, user_message=message,
            response=response, voice_status=voice_status, avatar_status=avatar_status,
            ai_status="BLOCKED", state=runtime.state.state,
            pipeline=[*steps],
        )

    await runtime.conversation.add(character.id, "user", user_name, check.text)
    await runtime.events.emit("chat_message", user=user_name, message=check.text)
    viewer = await viewer_memory.record_interaction(character.id, user_name, "chat_message")

    runtime.state.set("THINKING")
    history = await runtime.conversation.history(character.id, character.ai_config.context_size)
    await log("AI", "generating response")
    response, ai_status, detail = await runtime.brain(character).think(
        character, check.text, history,
        extra_context=viewer_memory.build_viewer_context(viewer),
    )
    await log("AI", f"emotion={response.emotion} action={response.action} [{ai_status}] {detail}")

    await runtime.conversation.add(
        character.id, "assistant", character.name, response.text, response.emotion, response.action
    )
    voice_status, avatar_status, steps = await runtime.run_pipeline(character, response)
    return ChatResponse(
        character_id=character.id, character_name=character.name, user_message=check.text,
        response=response, voice_status=voice_status, avatar_status=avatar_status,
        ai_status=ai_status, state=runtime.state.state, pipeline=steps,
    )


@router.post("/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest) -> ChatResponse:
    if not payload.message.strip():
        raise HTTPException(status_code=422, detail="Повідомлення не може бути порожнім")
    return await _run_turn(payload.message, payload.user_name)


@router.get("/chat/history", response_model=list[ChatTurn])
async def chat_history() -> list[ChatTurn]:
    character = await chars.get_active()
    if not character:
        return []
    return await runtime.conversation.turns(character.id)


@router.delete("/chat/history", response_model=ActionResult)
async def clear_history() -> ActionResult:
    character = await _active_or_404()
    await runtime.conversation.clear(character.id)
    return ActionResult(ok=True, message="Історію очищено")


# ----------------------------------------------------------------- tests ----
@router.post("/test/voice", response_model=ActionResult)
async def test_voice(payload: TestVoiceRequest) -> ActionResult:
    character = await _active_or_404()
    engine = runtime.voice_engine(character)
    try:
        result = await engine.test_voice(payload.text, character.voice_config.model_dump())
        status = engine.status()[0]
    except Exception as exc:  # noqa: BLE001
        await log("VOICE", f"помилка: {exc}", level="ERROR")
        return ActionResult(ok=False, message=f"VOICE ERROR: {str(exc)[:120]}", data={})
    await log("VOICE", f"test_voice [{status}] «{payload.text[:50]}»")
    return ActionResult(ok=True, message=f"VOICE: {status}", data={"engine": engine.name, **result})


@router.post("/test/avatar", response_model=ActionResult)
async def test_avatar(payload: TestAvatarRequest) -> ActionResult:
    character = await _active_or_404()
    avatar = runtime.avatar_controller(character)
    try:
        await avatar.connect()
        emotion_result = await avatar.set_emotion(payload.emotion)
        animation_result = await avatar.play_animation(payload.animation)
        status = avatar.status()[0]
    except Exception as exc:  # noqa: BLE001
        await log("AVATAR", f"помилка: {exc}", level="ERROR")
        return ActionResult(ok=False, message=f"AVATAR ERROR: {str(exc)[:120]}")
    runtime.conversation.current_emotion = payload.emotion
    runtime.conversation.current_action = payload.animation
    await log("AVATAR", f"test emotion={payload.emotion} animation={payload.animation} [{status}]")
    return ActionResult(ok=True, message=f"AVATAR: {status}",
                        data={"emotion": emotion_result, "animation": animation_result})


@router.post("/test/ai", response_model=ChatResponse)
async def test_ai(payload: TestReactionRequest) -> ChatResponse:
    return await _run_turn(payload.message, payload.user_name)


@router.post("/test/reaction", response_model=ChatResponse)
async def test_reaction(payload: TestReactionRequest) -> ChatResponse:
    await log("SYSTEM", "TEST FULL REACTION запущено")
    result = await _run_turn(payload.message, payload.user_name)
    await log("SYSTEM", "TEST FULL REACTION завершено")
    return result


# ------------------------------------------------------------------ misc ----
@router.get("/emotions/defaults", response_model=list[str])
async def emotions_defaults() -> list[str]:
    return DEFAULT_EMOTIONS


@router.get("/animations/defaults", response_model=list[str])
async def animations_defaults() -> list[str]:
    return DEFAULT_ANIMATIONS


@router.get("/prompts/defaults")
async def prompts_defaults() -> dict:
    return default_prompts().model_dump()


@router.get("/characters/{character_id}/prompt-preview")
async def prompt_preview(character_id: str) -> dict:
    character = await chars.get_character(character_id)
    if not character:
        raise HTTPException(status_code=404, detail="Персонажа не знайдено")
    return {"system_prompt": build_system_prompt(character)}


@router.get("/logs", response_model=list[LogEntry])
async def get_logs(limit: int = 200) -> list[LogEntry]:
    return await log_store.recent(limit)


@router.delete("/logs", response_model=ActionResult)
async def clear_logs() -> ActionResult:
    await log_store.clear()
    return ActionResult(ok=True, message="Логи очищено")


@router.get("/events", response_model=list[dict])
async def get_events() -> list[dict]:
    return list(runtime.events.recent)


@router.post("/events/simulate", response_model=EventSimulateResponse)
async def simulate_event(payload: EventSimulateRequest) -> EventSimulateResponse:
    """Fire a stream event immediately through the configured Event Reactions."""
    character = await _active_or_404()
    return await process_event(character, payload)


@router.post("/events/enqueue", response_model=QueueSnapshot)
async def enqueue_event(payload: EnqueueRequest) -> QueueSnapshot:
    """Queue an event instead of blocking — the worker drains them one by one."""
    await _active_or_404()
    event_queue.start()
    item = event_queue.enqueue(payload)
    await log("EVENT", f"черга: додано {item.event} від {item.user_name}")
    return event_queue.snapshot()


@router.post("/events/burst", response_model=QueueSnapshot)
async def burst_events(payload: BurstRequest) -> QueueSnapshot:
    """Simulate a rush of viewers: many events queued at once."""
    await _active_or_404()
    event_queue.start()
    names = ["Alex", "Nina", "Bob", "Kate", "Max", "Lena", "Yura", "Sofia"]
    events = ["gift", "follow", "like", "viewer_join", "keyword", "chat_message"]
    gifts = ["Rose", "Galaxy", "Comet", "Star", "Donut"]
    for i in range(payload.count):
        event = events[i % len(events)]
        event_queue.enqueue(EnqueueRequest(
            event=event,
            user_name=names[i % len(names)],
            gift=gifts[i % len(gifts)],
            message="аніме" if event == "keyword" else "Привіт!",
        ))
    await log("EVENT", f"черга: наплив глядачів — {payload.count} подій")
    return event_queue.snapshot()


@router.get("/events/queue", response_model=QueueSnapshot)
async def get_queue() -> QueueSnapshot:
    return event_queue.snapshot()


@router.delete("/events/queue", response_model=ActionResult)
async def clear_queue() -> ActionResult:
    removed = event_queue.clear()
    await log("EVENT", f"черга: очищено ({removed} подій у черзі)")
    return ActionResult(ok=True, message=f"Черга очищена ({removed} подій)")


# --------------------------------------------------------------- viewers ----
@router.get("/viewers", response_model=list[ViewerSummary])
async def get_viewers() -> list[ViewerSummary]:
    character = await chars.get_active()
    if not character:
        return []
    viewers = await viewer_memory.list_viewers(character.id)
    return [
        ViewerSummary(
            name=v.name, total=viewer_memory.total_interactions(v),
            messages=v.messages, gifts=v.gifts, likes=v.likes, follows=v.follows,
            joins=v.joins, last_gift=v.last_gift,
            is_regular=viewer_memory.is_regular(v),
            first_seen=v.first_seen, last_seen=v.last_seen,
        )
        for v in viewers
    ]


@router.delete("/viewers", response_model=ActionResult)
async def clear_viewers() -> ActionResult:
    character = await _active_or_404()
    await query("DELETE FROM viewers WHERE character_id = ?", (character.id,))
    await log("MEMORY", "Пам'ять про глядачів очищено")
    return ActionResult(ok=True, message="Пам'ять про глядачів очищено")


@router.get("/settings", response_model=SettingsModel)
async def get_settings() -> SettingsModel:
    row = await query("SELECT value FROM settings WHERE key = 'app'", fetch="one")
    if not row:
        return SettingsModel()
    try:
        return SettingsModel(**json.loads(row["value"]))
    except (ValueError, TypeError):
        return SettingsModel()


@router.put("/settings", response_model=SettingsModel)
async def put_settings(payload: SettingsModel) -> SettingsModel:
    await query(
        "INSERT INTO settings (key, value) VALUES ('app', ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (json.dumps(payload.model_dump()),),
    )
    await log("SETTINGS", "Налаштування збережено")
    return payload
