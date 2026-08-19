"""Character edits (personality/likes/catchphrases/emotions/animations) persist via PUT+GET."""

import httpx
import pytest

from .conftest import api_url


@pytest.fixture
def tscheck_character(client: httpx.Client):
    payload = {
        "name": "tscheck-char-persist",
        "description": "temp test character",
    }
    resp = client.post("/characters", json=payload)
    assert resp.status_code == 200, resp.text
    character = resp.json()
    yield character
    client.delete(f"/characters/{character['id']}")


def test_personality_and_lists_persist_after_update(client: httpx.Client, tscheck_character):
    char_id = tscheck_character["id"]
    body = tscheck_character
    body["personality"]["humor"] = 88
    body["likes"] = ["tscheck-like-pizza"]
    body["catchphrases"] = [{"text": "tscheck-catchphrase!", "probability": 10, "cooldown": 300}]
    body["emotion_config"] = [
        {"name": "tscheck-emotion", "intensity": 60, "duration": 2.0, "priority": 5, "cooldown": 0}
    ]
    body["animation_config"] = [
        {"name": "tscheck-animation", "duration": 2.0, "priority": 5, "cooldown": 0}
    ]

    put_resp = client.put(f"/characters/{char_id}", json=body)
    assert put_resp.status_code == 200, put_resp.text

    get_resp = client.get(f"/characters/{char_id}")
    assert get_resp.status_code == 200, get_resp.text
    fetched = get_resp.json()

    assert fetched["personality"]["humor"] == 88
    assert "tscheck-like-pizza" in fetched["likes"]
    assert any(c["text"] == "tscheck-catchphrase!" for c in fetched["catchphrases"])
    assert any(e["name"] == "tscheck-emotion" for e in fetched["emotion_config"])
    assert any(a["name"] == "tscheck-animation" for a in fetched["animation_config"])
