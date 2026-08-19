"""Sequential event queue — simulates a rush of viewers without dropping events.

One worker drains the queue so the character reacts to one event at a time (a
streamer cannot answer three gifts simultaneously), while the dashboard stays
responsive and can watch the backlog shrink.
"""
from __future__ import annotations

import asyncio
from collections import deque

from agent.core.logs import log
from agent.core.models.schemas import (
    EnqueueRequest, EventSimulateRequest, EventSimulateResponse, QueueItem,
    QueueSnapshot, new_id, now_iso,
)

MAX_RESULTS = 30


class EventQueue:
    def __init__(self) -> None:
        self._queue: asyncio.Queue[QueueItem] = asyncio.Queue()
        self.pending: deque[QueueItem] = deque()
        self.processing: QueueItem | None = None
        self.results: deque[EventSimulateResponse] = deque(maxlen=MAX_RESULTS)
        self._task: asyncio.Task | None = None

    # --- lifecycle ----------------------------------------------------------
    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None

    @property
    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    # --- api ----------------------------------------------------------------
    def enqueue(self, payload: EnqueueRequest) -> QueueItem:
        item = QueueItem(
            id=new_id(), event=payload.event, user_name=payload.user_name,
            gift=payload.gift, message=payload.message, queued_at=now_iso(),
        )
        self.pending.append(item)
        self._queue.put_nowait(item)
        return item

    def snapshot(self) -> QueueSnapshot:
        return QueueSnapshot(
            processing=self.processing,
            pending=list(self.pending)[:25],
            pending_count=len(self.pending),
            results=list(self.results),
            worker_running=self.running,
        )

    def clear(self) -> int:
        removed = len(self.pending)
        self.pending.clear()
        while not self._queue.empty():
            try:
                self._queue.get_nowait()
                self._queue.task_done()
            except asyncio.QueueEmpty:
                break
        self.results.clear()
        return removed

    # --- worker -------------------------------------------------------------
    async def _run(self) -> None:
        while True:
            item = await self._queue.get()
            if self.pending and self.pending[0].id == item.id:
                self.pending.popleft()
            else:
                self.pending = deque(p for p in self.pending if p.id != item.id)
            item.status = "processing"
            self.processing = item
            try:
                result = await self._handle(item)
                item.status = "done"
                self.results.appendleft(result)
            except asyncio.CancelledError:
                item.status = "pending"
                self.pending.appendleft(item)
                self.processing = None
                raise
            except Exception as exc:  # noqa: BLE001 - one bad event must not kill the worker
                item.status = "failed"
                await log("EVENT", f"черга: помилка обробки {item.event}: {exc}", level="ERROR")
                self.results.appendleft(EventSimulateResponse(
                    event=item.event, user_name=item.user_name,
                    trigger_text=item.message or item.event, handled=False,
                    reason=f"Помилка обробки: {str(exc)[:120]}",
                ))
            finally:
                self.processing = None
                self._queue.task_done()

    async def _handle(self, item: QueueItem) -> EventSimulateResponse:
        # Imported lazily: event_service imports runtime, which imports this module's peers.
        from agent.core.character import character_service as chars
        from agent.core.events.event_service import process_event

        character = await chars.get_active()
        if character is None:
            return EventSimulateResponse(
                event=item.event, user_name=item.user_name, trigger_text="",
                handled=False, reason="Немає активного персонажа",
            )
        return await process_event(character, EventSimulateRequest(
            event=item.event, user_name=item.user_name,
            gift=item.gift, message=item.message,
        ))


event_queue = EventQueue()
