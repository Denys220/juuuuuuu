"""Azure Cognitive Services voice engine.

Activates only when AZURE_SPEECH_KEY + AZURE_SPEECH_REGION exist. Without them the
factory hands back MockVoiceEngine, so the app never depends on Azure being present.
"""
from __future__ import annotations

import os
from typing import Any

from agent.providers.tts.base import VoiceEngine


class AzureVoiceEngine(VoiceEngine):
    name = "azure"

    def __init__(self) -> None:
        self.key = os.environ.get("AZURE_SPEECH_KEY", "")
        self.region = os.environ.get("AZURE_SPEECH_REGION", "")
        self.last_error = ""

    def configured(self) -> bool:
        return bool(self.key and self.region)

    def status(self) -> tuple[str, str]:
        if self.last_error:
            return "ERROR", self.last_error
        if not self.configured():
            return "NOT CONFIGURED", "Немає AZURE_SPEECH_KEY / AZURE_SPEECH_REGION"
        return "CONNECTED", f"Azure ({self.region})"

    def _ssml(self, text: str, config: dict) -> str:
        lang = config.get("language", "uk-UA")
        voice = config.get("voice", "uk-UA-PolinaNeural")
        rate = f"{int((float(config.get('speed', 1.0)) - 1) * 100):+d}%"
        pitch = f"{int(float(config.get('pitch', 0.0))):+d}%"
        return (
            f"<speak version='1.0' xml:lang='{lang}'><voice name='{voice}'>"
            f"<prosody rate='{rate}' pitch='{pitch}' volume='{config.get('volume', 100)}'>"
            f"{text}</prosody></voice></speak>"
        )

    async def speak(self, text: str, config: dict) -> dict[str, Any]:
        if not self.configured():
            raise RuntimeError("Azure Speech is not configured")
        import httpx

        endpoint = f"https://{self.region}.tts.speech.microsoft.com/cognitiveservices/v1"
        headers = {
            "Ocp-Apim-Subscription-Key": self.key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-16khz-32kbitrate-mono-mp3",
            "User-Agent": "ai-streamer-agent",
        }
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                resp = await client.post(endpoint, headers=headers, content=self._ssml(text, config).encode())
                resp.raise_for_status()
            self.last_error = ""
            return {"mode": "azure", "spoken": text, "bytes": len(resp.content), "audio_url": None}
        except Exception as exc:  # noqa: BLE001
            self.last_error = str(exc)[:200]
            raise

    async def stop(self) -> None:
        return None

    async def test_voice(self, text: str, config: dict) -> dict[str, Any]:
        return await self.speak(text, config)
