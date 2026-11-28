"""Fixed-origin cloud AI relay for the packaged desktop app. No local AI key."""
import json
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from llm import ChatError

ORIGIN = "https://orvyn-eight.vercel.app"
_status = None
_expires = 0
_lock = threading.Lock()


def configuration():
    global _status, _expires
    with _lock:
        if _status is not None and time.monotonic() < _expires:
            return dict(_status)
        try:
            with urlopen(ORIGIN + "/api/chat", timeout=8) as response:
                data = json.loads(response.read(10000))
            if type(data.get("enabled")) is not bool or data.get("provider") not in {"gemini", "openai"}:
                raise ValueError("Invalid cloud configuration")
            _status = {"enabled": data["enabled"], "provider": data["provider"]}
        except (OSError, URLError, ValueError, TypeError, AttributeError):
            # Keep chat available for a retry; the request reports connectivity errors.
            _status = {"enabled": True, "provider": "gemini"}
        _expires = time.monotonic() + 30
        return dict(_status)


def chat(body):
    request = Request(ORIGIN + "/api/chat", data=json.dumps(body).encode(),
                      headers={"Content-Type": "application/json", "Origin": ORIGIN})
    for attempt in range(2):
        try:
            with urlopen(request, timeout=55) as response:
                result = json.loads(response.read(100000))
            if not isinstance(result, dict) or not isinstance(result.get("reply"), str):
                raise ValueError("Invalid cloud response")
            return result
        except HTTPError as exc:
            if exc.code in {502, 503, 504} and attempt == 0:
                time.sleep(0.5)
                continue
            # Relay only the public application error, never a provider error body.
            try:
                error = json.loads(exc.read(10000)).get("error")
            except (ValueError, AttributeError):
                error = None
            raise ChatError(exc.code if exc.code in {400, 429, 503, 504} else 502,
                            error[:500] if isinstance(error, str) else "Orvyn's AI backend is unavailable. Try again.") from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise ChatError(504, "Couldn’t reach Orvyn. Check your internet connection and try again.") from exc
        except (ValueError, UnicodeError) as exc:
            raise ChatError(502, "Orvyn returned an incomplete reply. Try again.") from exc
