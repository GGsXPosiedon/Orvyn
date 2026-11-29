"""Bounded, cancellable Windows speech jobs. Text travels over stdin, never shell code."""

import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import threading
import time


class DesktopVoice:
    def __init__(self):
        self.lock = threading.Lock()
        self.process = None
        self.closed = False
        self.job = {"id": "", "kind": "", "state": "idle", "text": "", "error": ""}

    def start(self, language=""):
        if sys.platform != "win32":
            raise ValueError("Windows speech is unavailable on this device.")
        if not isinstance(language, str) or len(language) > 40:
            raise ValueError("Invalid speech language.")
        executable = Path(os.environ["SYSTEMROOT"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
        helper = Path(__file__).with_name("desktop_voice.ps1")
        with self.lock:
            if self.closed:
                raise ValueError("Orvyn is closing.")
            self._stop_locked()
            try:
                process = subprocess.Popen(
                    [str(executable), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", helper.read_text(encoding="utf-8")],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                )
            except OSError as exc:
                raise ValueError("Windows speech could not start. Check that Windows PowerShell is available.") from exc
            self.process = process
            self.job = {"id": secrets.token_urlsafe(18), "kind": "listen",
                        "state": "starting", "text": "", "error": "", "remaining": 3, "hearing": False, "silence": 0}
            job_id = self.job["id"]
            threading.Thread(target=self._finish, args=(process, job_id, language), daemon=True).start()
            return dict(self.job)

    def _finish(self, process, job_id, language):
        watchdog = threading.Timer(195, lambda: process.kill() if process.poll() is None else None)
        watchdog.daemon = True
        watchdog.start()
        try:
            process.stdin.write(json.dumps({"language": language}).encode("utf-8"))
            process.stdin.close()
            result = {}
            for line in process.stdout:
                result = json.loads(line.decode("utf-8-sig"))
                if result.get("state") == "listening":
                    with self.lock:
                        if self.job["id"] == job_id and self.job["state"] in {"starting", "listening"}:
                            hearing = result.get("hearing") is True
                            self.job.update(state="listening", hearing=hearing)
                            if not hearing:
                                self.job["silence"] += 1
                                self.deadline = time.monotonic() + 3
            process.wait(timeout=2)
            if not isinstance(result, dict) or not isinstance(result.get("text", ""), str):
                raise ValueError("Invalid speech result")
            error = result.get("error", "")
            if not isinstance(error, str):
                raise ValueError("Invalid speech error")
            state = "error" if error or process.returncode else "done"
            error = error or ("Windows speech could not finish. Try again." if process.returncode else "")
            transcript = result.get("text", "")
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            state, transcript, error = "error", "", "Voice timed out. Try again."
        except (OSError, ValueError, UnicodeError):
            state, transcript, error = "error", "", "Windows speech could not finish. Check your audio devices and try again."
        finally:
            watchdog.cancel()
            process.stdout.close()
        with self.lock:
            if self.job["id"] == job_id and self.job["state"] not in {"cancelled", "error"}:
                self.job.update(state=state, text=transcript, error=error)
                self.process = None

    def status(self, job_id):
        with self.lock:
            self._validate(job_id)
            result = dict(self.job)
            if result["state"] == "listening" and not result["hearing"]:
                result["remaining"] = max(0, self.deadline - time.monotonic())
            return result

    def stop(self, job_id):
        with self.lock:
            self._validate(job_id)
            self._stop_locked()
            return dict(self.job)

    def _validate(self, job_id):
        if not isinstance(job_id, str) or not job_id or job_id != self.job["id"]:
            raise ValueError("This voice request has expired.")

    def _stop_locked(self):
        if self.process is not None and self.process.poll() is None:
            self.process.kill()
        self.process = None
        if self.job["state"] in {"starting", "listening"}:
            self.job.update(state="cancelled", text="")

    def close(self):
        with self.lock:
            self.closed = True
            self._stop_locked()
