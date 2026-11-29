"""Server-side Sarvam speech synthesis; credentials never reach the frontend."""
import base64
import binascii
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from llm import ChatError, ChatHandler

MAX_TEXT = 2500
MAX_RESPONSE = 8_000_000


def configuration():
    return {"enabled": bool(os.environ.get("SARVAM_API_KEY", "").strip()), "provider": "sarvam"}


def synthesize(body):
    if not isinstance(body, dict) or not isinstance(body.get("text"), str):
        raise ChatError(400, "Provide text to read aloud.")
    text = body["text"].strip()
    if not 1 <= len(text) <= MAX_TEXT:
        raise ChatError(400, "Read aloud accepts 1 to 2,500 characters per audio segment.")
    key = os.environ.get("SARVAM_API_KEY", "").strip()
    if not key:
        raise ChatError(503, "Sarvam voice is not configured yet. Add SARVAM_API_KEY on the Orvyn server.")
    payload = {
        "text": text, "language_code": os.environ.get("SARVAM_TTS_LANGUAGE", "en-IN"),
        "model": os.environ.get("SARVAM_TTS_MODEL", "bulbul:v4-flash"),
        "speaker": os.environ.get("SARVAM_TTS_SPEAKER", "simran_en_customer"),
        "output_audio_codec": "mp3", "speech_sample_rate": 24000,
    }
    request = Request("https://api.sarvam.ai/text-to-speech", data=json.dumps(payload).encode("utf-8"),
                      headers={"Content-Type": "application/json", "api-subscription-key": key})
    try:
        with urlopen(request, timeout=40) as response:
            raw = response.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            raise ValueError("Audio response too large")
        result = json.loads(raw)
        audios = result.get("audios")
        if not isinstance(audios, list) or len(audios) != 1 or not isinstance(audios[0], str):
            raise ValueError("Invalid audio response")
        decoded = base64.b64decode(audios[0], validate=True)
        if not decoded or not (decoded.startswith(b"ID3") or decoded[:1] == b"\xff"):
            raise ValueError("Invalid MP3 response")
        return {"audio": audios[0], "contentType": "audio/mpeg", "provider": "sarvam"}
    except HTTPError as exc:
        if exc.code == 429:
            raise ChatError(429, "Sarvam voice is busy. Wait a moment and try again.") from exc
        if exc.code in {401, 403}:
            raise ChatError(503, "Sarvam rejected the voice key. Check the server’s Sarvam configuration.") from exc
        raise ChatError(502, "Sarvam could not generate this audio. Try again shortly.") from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise ChatError(504, "Could not reach Sarvam. Check your connection and try again.") from exc
    except (ValueError, TypeError, AttributeError, binascii.Error) as exc:
        raise ChatError(502, "Sarvam returned incomplete audio. Try again.") from exc


class SpeechHandler(ChatHandler):
    rate_limit = 30
    process = staticmethod(synthesize)

    def do_GET(self):
        self.reply(200, configuration())
