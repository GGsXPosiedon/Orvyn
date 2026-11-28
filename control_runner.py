"""Local VooDo-style observation / approval / execution loop.

The Windows companion owns run state and cancellation. The browser never
receives provider keys or gets to replace an already reviewed action.
"""
import json
import secrets
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from control_contract import READ_ONLY, action_title, validate_action

PLANNER_ORIGIN = "https://orvyn-eight.vercel.app"
ACTIVE = {"starting", "thinking", "awaiting_approval", "executing", "paused"}


def hosted_plan(task, observation, history):
    data = json.dumps({"task": task, "observation": observation, "history": history}).encode()
    request = Request(PLANNER_ORIGIN + "/api/control", data=data,
                      headers={"Content-Type": "application/json", "Origin": PLANNER_ORIGIN})
    for attempt in range(2):
        try:
            with urlopen(request, timeout=55) as response:
                return json.loads(response.read(100000))
        except HTTPError as exc:
            if exc.code in {502, 503, 504} and attempt == 0:
                time.sleep(1)
                continue
            try:
                error = json.loads(exc.read(10000)).get("error", "Computer planning is unavailable.")
            except (ValueError, AttributeError):
                error = "Computer planning is unavailable. Check the Orvyn deployment."
            raise ValueError(str(error)[:500]) from exc
        except (URLError, TimeoutError) as exc:
            raise ValueError("Couldn’t reach Orvyn's AI backend. Check your connection and resume.") from exc


class ControlRunner:
    def __init__(self, desktop_factory=None, planner=hosted_plan):
        self.desktop_factory = desktop_factory
        self.planner = planner
        self.lock = threading.RLock()
        self.wake = threading.Event()
        self.cancel = threading.Event()
        self.thread = None
        self.data = {"id": None, "status": "idle", "task": "", "message": "", "pending": None,
                     "events": [], "shot": None, "revision": 0, "steps": 0}
        self.decision = None
        self.paused = False
        self.epoch = 0
        self.last_seen = time.monotonic()

    def update(self, **values):
        with self.lock:
            self.data.update(values)
            self.data["revision"] += 1

    def event(self, text, kind="status"):
        with self.lock:
            self.data["events"] = (self.data["events"] + [{"id": secrets.token_hex(8), "text": text[:1000],
                                                         "kind": kind, "time": time.time()}])[-60:]
            self.data["revision"] += 1

    def public(self, revision=None):
        with self.lock:
            self.last_seen = time.monotonic()
            result = dict(self.data)
            result["events"] = list(result["events"])
            if revision == result["revision"]:
                result.pop("shot", None)
            return result

    def start(self, task, consent):
        if consent is not True:
            raise ValueError("Approve screen sharing before starting computer control.")
        if not isinstance(task, str) or not 1 <= len(task.strip()) <= 4000:
            raise ValueError("Describe the computer task in up to 4000 characters.")
        with self.lock:
            if self.thread and self.thread.is_alive():
                raise ValueError("The previous task is stopping. Try again in a moment." if self.cancel.is_set()
                                 else "Stop the current task before starting another.")
            if self.desktop_factory is None:
                from desktop import Desktop
                factory = Desktop
            else:
                factory = self.desktop_factory
            desktop = factory()
            self.cancel = threading.Event()
            self.wake.clear()
            self.paused = False
            self.epoch = 0
            self.decision = None
            self.data = {"id": secrets.token_urlsafe(18), "status": "starting", "task": task.strip(),
                         "message": "Observing this PC…", "pending": None, "events": [],
                         "shot": None, "revision": 1, "steps": 0}
            self.thread = threading.Thread(target=self._loop, args=(desktop,), daemon=True)
            self.thread.start()
        return self.public()

    def command(self, run_id, command, approval_id=None):
        with self.lock:
            if not run_id or run_id != self.data["id"]:
                raise ValueError("This computer-control session is no longer active.")
            if command == "stop":
                self.epoch += 1
                self.cancel.set()
                self.decision = None
                self.update(status="stopped", pending=None, shot=None, message="Computer control stopped.")
            elif command == "pause" and self.data["status"] in ACTIVE:
                self.epoch += 1
                self.paused = True
                self.decision = None
                self.update(status="paused", pending=None, message="Paused. Resume to observe the desktop again.")
            elif command == "resume" and self.data["status"] == "paused":
                self.epoch += 1
                self.paused = False
                self.decision = None
                self.update(status="thinking", pending=None, message="Observing this PC again…")
            elif command in {"approve", "deny"}:
                pending = self.data["pending"]
                if (self.data["status"] != "awaiting_approval" or not pending
                        or not secrets.compare_digest(str(approval_id or ""), pending["id"])):
                    raise ValueError("This action expired, was already used, or belongs to another task.")
                if time.time() > pending["expires"]:
                    self.paused = True
                    self.update(status="paused", pending=None, message="The action expired. Resume for a fresh observation.")
                elif command == "deny":
                    self.paused = True
                    self.event("Action denied. No action was executed.", "denied")
                    self.update(status="paused", pending=None, message="Action denied. Resume or stop this task.")
                else:
                    self.decision = pending["id"]
                    self.update(pending=None, status="executing", message=pending["title"])
            else:
                raise ValueError("That control command is unavailable in the current state.")
            self.wake.set()
        return self.public()

    def _wait(self):
        while self.paused and not self.cancel.is_set():
            self._heartbeat()
            self.wake.wait(.2)
            self.wake.clear()
        return not self.cancel.is_set()

    def _heartbeat(self):
        if time.monotonic() - self.last_seen > 35:
            self.cancel.set()
            raise ValueError("The browser disconnected. Computer control stopped.")

    def _loop(self, desktop):
        history = []
        deadline = time.monotonic() + 900
        try:
            apps = desktop.inventory()
            for step in range(30):
                self._heartbeat()
                if self.cancel.is_set() or not self._wait():
                    return
                if time.monotonic() > deadline:
                    raise ValueError("This task reached its 15-minute limit. Start a new task to continue.")
                self.update(status="thinking", steps=step, message="Observing and planning the next step…")
                epoch = self.epoch
                observation = desktop.snapshot()
                observation["apps"] = apps
                self.update(shot=observation["image"])
                result = self.planner(self.data["task"], observation, history[-20:])
                self._heartbeat()
                if self.cancel.is_set():
                    return
                if self.paused or self.epoch != epoch:
                    if not self._wait():
                        return
                    continue  # Never execute a plan created before pause.
                if not isinstance(result, dict) or result.get("state") not in {"action", "question", "done"}:
                    raise ValueError("The AI returned an invalid plan. Start the task again.")
                note = str(result.get("message", ""))[:4000]
                self.event(note, "plan")
                if result["state"] in {"question", "done"}:
                    self.update(status="question" if result["state"] == "question" else "completed",
                                pending=None, message=note)
                    return
                action = validate_action(result["action"], desktop.typed)
                title = action_title(action, apps, observation.get("windows", []))
                if action["name"] not in READ_ONLY:
                    pending_id = secrets.token_urlsafe(24)
                    self.decision = None
                    self.update(status="awaiting_approval", message=note, pending={"id": pending_id,
                                "title": title, "action": action, "reason": note, "expires": time.time() + 120})
                    while not self.cancel.is_set() and not self.paused and self.epoch == epoch and self.decision != pending_id:
                        self._heartbeat()
                        self.wake.wait(.2)
                        self.wake.clear()
                        with self.lock:
                            if self.data["pending"] and time.time() > self.data["pending"]["expires"]:
                                self.paused = True
                                self.update(status="paused", pending=None, message="Action expired. Resume to observe again.")
                    if self.cancel.is_set():
                        return
                    if self.paused or self.epoch != epoch:
                        if not self._wait():
                            return
                        continue
                with self.lock:
                    if self.cancel.is_set() or self.paused or self.epoch != epoch:
                        continue
                    self.update(status="executing", pending=None, message=title)
                # No model-generated shell code reaches the executor.
                result = desktop.execute(action, observation)
                if self.cancel.is_set():
                    return
                self.event(title, "action")
                safe_args = {**action["args"]}
                if action["name"] == "type":
                    safe_args["text"] = "[typed text omitted]"
                history.append({"action": {"name": action["name"], "args": safe_args},
                                "result": json.dumps(result, default=str)[:5000]})
                # Give the app a short moment to paint, but let Stop interrupt this wait.
                if self.cancel.wait(.4):
                    return
            raise ValueError("This task reached its 30-step limit. Start a new task to continue.")
        except Exception as exc:
            if not self.cancel.is_set():
                self.update(status="error", pending=None, message=str(exc)[:700])
                self.event("Task stopped: " + str(exc)[:500], "error")
        finally:
            if self.cancel.is_set():
                self.update(status="stopped", pending=None, shot=None, message="Computer control stopped.")
