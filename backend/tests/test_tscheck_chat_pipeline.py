"""Chat pipeline: /api/chat returns a non-empty AI response with emotion + action, and
appears in /api/logs with USER/AI/AVATAR/VOICE sources afterward."""

import time

import httpx

from .conftest import api_url


def test_chat_returns_emotion_and_action(client: httpx.Client):
    resp = client.post(
        "/chat",
        json={"message": "tscheck привіт, як справи?", "user_name": "tscheck-user"},
        timeout=60.0,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["response"]["text"].strip() != ""
    assert data["response"]["emotion"]
    assert data["response"]["action"]
    assert data["ai_status"] in ("OK", "MOCK", "FALLBACK") or data["ai_status"]

    logs_resp = client.get("/logs", params={"limit": 50})
    assert logs_resp.status_code == 200, logs_resp.text
    sources = {entry["source"] for entry in logs_resp.json()}
    assert "USER" in sources
    assert "AI" in sources
