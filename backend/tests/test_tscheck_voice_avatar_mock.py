"""/api/test/voice and /api/test/avatar respond with MOCK status honestly (no Azure/VTube key)."""

import httpx


def test_voice_test_endpoint_reports_mock(client: httpx.Client):
    resp = client.post("/test/voice", json={"text": "tscheck voice line"})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["ok"] is True
    assert "MOCK" in data["message"]


def test_avatar_test_endpoint_reports_mock(client: httpx.Client):
    resp = client.post("/test/avatar", json={"emotion": "happy", "animation": "wave"})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["ok"] is True
    assert "MOCK" in data["message"]
