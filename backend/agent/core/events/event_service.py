"""Single place where one stream event becomes a full character reaction.

Shared by the immediate endpoint (/events/simulate) and the queue worker, so both
paths behave identically.
"""
from __future__ import annotations

from agent.core.logs import log
from agent.core.memory import viewer_memory
from agent.core.models.schemas import (
    AIResponse, Character, EventSimulateRequest, EventSimulateResponse,
)
from agent.runtime import runtime

EVENT_TRIGGERS = {
    "gift": "{user} надіслав подарунок «{gift}»!",
    "follow": "{user} щойно підписався на тебе!",
    "like": "{user} поставив лайк твоєму стріму.",
    "viewer_join": "{user} зайшов у твій стрім.",
    "keyword": "{user} написав ключове слово: {message}",
    "chat_message": "{user}: {message}",
}


def build_trigger(payload: EventSimulateRequest) -> str:
    template = EVENT_TRIGGERS.get(payload.event, "{user}: {message}")
    return template.format(
        user=payload.user_name,
        gift=payload.gift or "Rose",
        message=payload.message or "…",
    )


async def process_event(character: Character, payload: EventSimulateRequest) -> EventSimulateResponse:
    runtime.autonomous.touch()
    trigger = build_trigger(payload)
    await log("EVENT", f"{payload.event} від {payload.user_name}: {trigger}")
    await runtime.events.emit(
        payload.event, user=payload.user_name, message=trigger,
        metadata={"gift": payload.gift} if payload.event == "gift" else {},
    )

    # Viewer memory is updated even when the reaction itself is skipped —
    # the visit happened regardless of cooldown.
    viewer = await viewer_memory.record_interaction(
        character.id, payload.user_name, payload.event, payload.gift,
    )

    reaction = next((r for r in character.event_reactions if r.event == payload.event), None)
    if reaction is None:
        await log("EVENT", f"{payload.event}: реакція не налаштована", level="WARN")
        return EventSimulateResponse(
            event=payload.event, user_name=payload.user_name, trigger_text=trigger,
            handled=False, reason="Для цієї події не налаштовано реакцію в Character Studio",
            state=runtime.state.state, viewer_note=_viewer_note(viewer),
        )

    left = runtime.cooldown_left(character.id, payload.event, reaction.cooldown)
    if left > 0:
        await log("EVENT", f"{payload.event}: пропущено, cooldown {left}с", level="WARN")
        return EventSimulateResponse(
            event=payload.event, user_name=payload.user_name, trigger_text=trigger,
            handled=False, reason=f"Cooldown: ще {left} с до наступної реакції",
            cooldown_remaining=left, configured_emotion=reaction.emotion,
            configured_animation=reaction.animation, state=runtime.state.state,
            viewer_note=_viewer_note(viewer),
        )

    runtime.mark_event(character.id, payload.event)
    ai_status = "SKIPPED"
    detail = "response_enabled = false"

    if reaction.response_enabled:
        runtime.state.set("THINKING")
        await runtime.conversation.add(character.id, "user", payload.user_name, trigger)
        history = await runtime.conversation.history(character.id, character.ai_config.context_size)
        response, ai_status, detail = await runtime.brain(character).think(
            character, trigger, history,
            extra_context=viewer_memory.build_viewer_context(viewer),
        )
    else:
        response = AIResponse(text="", emotion=reaction.emotion, action=reaction.animation, duration=2)

    # The configured reaction wins over the model's own pick — that is the point of the editor.
    response = response.model_copy(update={
        "emotion": reaction.emotion,
        "action": reaction.animation,
    })
    if reaction.response_enabled and response.text:
        await runtime.conversation.add(
            character.id, "assistant", character.name, response.text,
            response.emotion, response.action,
        )
    await log("AI", f"event={payload.event} emotion={response.emotion} action={response.action} [{ai_status}] {detail}")

    voice_status, avatar_status, steps = await runtime.run_pipeline(character, response)
    return EventSimulateResponse(
        event=payload.event, user_name=payload.user_name, trigger_text=trigger,
        handled=True, configured_emotion=reaction.emotion,
        configured_animation=reaction.animation, response=response,
        ai_status=ai_status, voice_status=voice_status, avatar_status=avatar_status,
        state=runtime.state.state, pipeline=steps, viewer_note=_viewer_note(viewer),
    )


def _viewer_note(viewer) -> str:
    if viewer is None:
        return ""
    total = viewer_memory.total_interactions(viewer)
    if viewer_memory.is_regular(viewer):
        return f"{viewer.name} — постійний глядач ({total} взаємодій)"
    return f"{viewer.name} — взаємодій: {total}"
