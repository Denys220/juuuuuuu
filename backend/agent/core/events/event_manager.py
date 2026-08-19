"""Universal event bus. In MVP1 events only originate from the dashboard."""
from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

EVENT_TYPES = [
    "chat_message", "follow", "like", "gift", "viewer_join", "keyword", "system",
]

Handler = Callable[[dict], Awaitable[None]]


class EventManager:
    def __init__(self) -> None:
        self._handlers: dict[str, list[Handler]] = {}
        self.recent: deque[dict] = deque(maxlen=100)

    def subscribe(self, event_type: str, handler: Handler) -> None:
        self._handlers.setdefault(event_type, []).append(handler)

    async def emit(self, event_type: str, user: str = "system", message: str = "",
                   metadata: dict[str, Any] | None = None) -> dict:
        event = {
            "type": event_type,
            "user": user,
            "message": message,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "metadata": metadata or {},
        }
        self.recent.appendleft(event)
        for handler in self._handlers.get(event_type, []):
            await handler(event)
        return event
