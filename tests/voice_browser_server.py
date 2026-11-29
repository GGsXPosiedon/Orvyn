"""Run test-only voice providers at localhost:18770 against the built desktop frontend."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
metrics = {"chat": [], "speech": [], "control": [], "native": 0}
native_started = 0


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def respond(self, body, content_type="application/json"):
        encoded = (json.dumps(body) if content_type == "application/json" else body).encode()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            html = (ROOT / "static/index.html").read_text(encoding="utf-8")
            return self.respond(html.replace("<head>", '<head><script src="/voice-fixture.js"></script>'), "text/html")
        if path == "/voice-fixture.js":
            return self.respond((ROOT / "frontend/tests/voice-fixture.js").read_text(), "text/javascript")
        if path == "/api/config":
            return self.respond({"token": "fixture", "windows": False, "vision": False,
                                 "nativeVoice": "scenario=native" in self.headers.get("Referer", ""),
                                 "chat": True, "chatReady": True, "provider": "gemini",
                                 "playbooks": json.loads((ROOT / "frontend/src/lib/playbooks.json").read_text())})
        if path == "/metrics":
            return self.respond(metrics)
        return super().do_GET()

    def do_POST(self):
        global native_started
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/api/chat":
            metrics["chat"].append(body)
            return self.respond({"reply": "I received your voice message automatically. Check your audio output in Settings.", "playbook": None, "source": "llm"})
        if self.path == "/api/speech":
            metrics["speech"].append(body)
            return self.respond({"audio": base64.b64encode(b"ID3fixture").decode(), "contentType": "audio/mpeg", "provider": "sarvam"})
        if self.path == "/api/voice/listen":
            native_started = time.monotonic(); metrics["native"] += 1
            return self.respond({"id": "native-job", "state": "starting", "remaining": 3, "hearing": False, "silence": 0})
        if self.path == "/api/voice/status":
            age = time.monotonic() - native_started
            state = "starting" if age < 0.3 else "listening" if age < 8 else "done"
            hearing = 0.5 < age < 5
            return self.respond({"id": "native-job", "state": state, "text": "Please check my audio device" if state == "done" else "", "error": "",
                                 "hearing": hearing, "silence": 1 if age < 5 else 2, "remaining": 3 if hearing else max(0, (0.3 if age < 5 else 5) + 3 - age)})
        if self.path == "/api/voice/stop":
            return self.respond({"id": "native-job", "state": "cancelled"})
        if self.path.startswith("/api/control/"):
            metrics["control"].append(body)
        self.send_error(404)


if __name__ == "__main__":
    print("Voice test fixture: http://127.0.0.1:18770", flush=True)
    ThreadingHTTPServer(("127.0.0.1", 18770), partial(Handler, directory=str(ROOT / "static"))).serve_forever()
