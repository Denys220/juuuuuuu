"""Agent state machine: OFFLINE → IDLE → LISTENING → THINKING → SPEAKING → REACTING."""
from __future__ import annotations

STATES = [
    "OFFLINE", "IDLE", "LISTENING", "THINKING", "SPEAKING", "REACTING", "PAUSED", "ERROR",
]


class StateMachine:
    def __init__(self) -> None:
        self.state = "IDLE"
        self.history: list[str] = ["IDLE"]

    def set(self, state: str) -> str:
        if state not in STATES:
            raise ValueError(f"Unknown state: {state}")
        self.state = state
        self.history.append(state)
        self.history = self.history[-50:]
        return self.state
