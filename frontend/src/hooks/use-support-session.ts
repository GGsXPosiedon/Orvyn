import { useEffect, useRef, useState } from "react";
import {
  connectCompanion, disconnectCompanion, getConfig, post, sendChat, type ChatMessage, type Approval, type Config, type Decision,
  type Device, type Diagnosis, type Mode, type Playbook,
} from "@/lib/support-api";
import { captureScreen, readScreenshot, type Screenshot } from "@/lib/screenshot";
import { useComputerControl } from "@/hooks/use-computer-control";

export interface Message {
  id: string;
  author: "You" | "Orvyn";
  text: string;
  source?: string;
  controlTask?: string;
}

export interface Activity {
  id: string;
  text: string;
  time: string;
  type: "match" | "step" | "approval" | "session";
}

interface Session {
  id: string;
  item: Playbook | null;
  mode: Mode;
  device: Device;
  step: number;
  outcome: boolean | null;
  approval: Approval | null;
  screenshot: Screenshot | null;
  messages: Message[];
  activity: Activity[];
}

const greeting = "What’s happening on your PC? Describe the issue or choose a playbook.";
const message = (author: Message["author"], text: string, source?: string): Message =>
  ({ id: crypto.randomUUID(), author, text, source });
const activity = (text: string, type: Activity["type"]): Activity =>
  ({ id: crypto.randomUUID(), text, type, time: new Date().toISOString() });

function newSession(item: Playbook | null, device: Device = "demo"): Session {
  return {
    id: crypto.randomUUID(), item, mode: "guide", device, step: 0, outcome: null, approval: null, screenshot: null,
    messages: item
      ? [message("You", item.prompt), message("Orvyn", item.diagnosis, "Local playbook")]
      : [message("Orvyn", greeting)],
    activity: item ? [activity(`Matched the ${item.category} playbook`, "match")] : [],
  };
}

export function useSupportSession() {
  const [config, setConfig] = useState<Config | null>(null);
  const [session, setSession] = useState(() => newSession(null));
  const [operation, setOperation] = useState("");
  const [error, setError] = useState("");
  const [startupError, setStartupError] = useState("");
  const running = useRef(false);
  const computer = useComputerControl(config);
  const locked = !!operation || !!session.approval || computer.active || computer.busy;
  const reportedRun = useRef("");

  useEffect(() => {
    if (computer.active) setSession(previous => previous.mode === "control" ? previous : { ...previous, mode: "control" });
  }, [computer.active]);

  useEffect(() => {
    const run = computer.run;
    if (!run?.id || !["question", "completed", "error"].includes(run.status)) return;
    const key = run.id + ":" + run.status;
    if (reportedRun.current === key) return;
    reportedRun.current = key;
    setSession(previous => ({ ...previous, messages: [...previous.messages, message("Orvyn", run.message, "Computer control")] }));
  }, [computer.run?.id, computer.run?.status, computer.run?.message]);

  useEffect(() => {
    const controller = new AbortController();
    getConfig(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setConfig(data);
      setSession(newSession(data.chat ? null : data.playbooks[0] ?? null, data.windows ? "windows" : "demo"));
    }).catch(() => {
      if (!controller.signal.aborted) setStartupError("Couldn’t connect to Orvyn. Reload the page to try again.");
    });
    return () => controller.abort();
  }, []);

  async function run(label: string, action: () => Promise<void>) {
    if (running.current) return false;
    running.current = true;
    setError("");
    setOperation(label);
    try {
      await action();
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong. Try again.");
      return false;
    } finally {
      running.current = false;
      setOperation("");
    }
  }

  function load(item: Playbook | null) {
    if (!config || locked || running.current) return;
    setError("");
    computer.clear();
    setSession(newSession(item, session.device));
  }

  function setMode(mode: Mode) {
    if (locked || session.mode === mode) return;
    const event = activity(`Switched to ${mode === "guide" ? "Guide" : "Control"} Mode`, "session");
    setError("");
    setSession(previous => ({ ...previous, mode, activity: [...previous.activity, event] }));
  }

  function prepareControlTask(task?: string) {
    if (locked || running.current) return;
    if (task) computer.prepare(task);
    setError("");
    setSession(previous => ({ ...previous, mode: "control", device: config?.windows ? "windows" : previous.device }));
  }

  function setDevice(device: Device) {
    if (locked || session.device === device || (device === "windows" && !config?.windows)) return;
    const event = activity(`Switched to ${device === "demo" ? "the demo device" : "this Windows PC"}`, "session");
    setError("");
    setSession(previous => ({
      ...previous, device, step: 0, outcome: null, screenshot: null, activity: [...previous.activity, event],
    }));
  }

  function advance() {
    if (!session.item || locked) return;
    const step = session.item.steps[session.step];
    if (!step) return;
    const event = activity(`Completed the “${step.title}” step`, "step");
    setSession(previous => ({ ...previous, step: previous.step + 1, activity: [...previous.activity, event] }));
  }

  function finish(resolved: boolean) {
    if (locked || session.outcome !== null) return;
    const event = activity(resolved ? "Issue marked resolved" : "Issue still happening", "session");
    const note = message("Orvyn", resolved
      ? "I’ve marked this session as resolved."
      : "Describe what happened after the last step, or restart the guide to check another device.",
    "Session update");
    setSession(previous => ({
      ...previous, outcome: resolved, messages: [...previous.messages, note], activity: [...previous.activity, event],
    }));
  }

  function restart() {
    if (locked) return;
    const event = activity("Guide restarted", "session");
    setSession(previous => ({ ...previous, step: 0, mode: "guide", outcome: null, activity: [...previous.activity, event] }));
  }

  async function diagnose(text: string, cloud: boolean) {
    if (!config || locked || running.current) return false;
    const detail = text.trim();
    if (!detail && !(cloud && session.screenshot)) {
      setError("Describe the issue so Orvyn can help.");
      return false;
    }
    const note = message("You", detail || "Analyze my attached screenshot.");
    if (session.mode === "control") {
      if (!detail) { setError("Describe the computer task you want Orvyn to perform."); return false; }
      computer.prepare(detail);
      const guidance = message("Orvyn", computer.ready
        ? "Your task is prepared. Choose Start and share screen in Device and steps to begin. No screen observation or action has been made for this task yet."
        : "Your task is prepared. Connect an updated Windows companion, then choose Start and share screen to begin.", "Task prepared");
      setSession(previous => ({ ...previous, messages: [...previous.messages, note, guidance] }));
      return true;
    }
    setSession(previous => ({ ...previous, messages: [...previous.messages, note] }));
    const success = await run(config.chat ? "Orvyn is thinking…" : "Finding a playbook…", async () => {
      if (config.chat) {
        const history: ChatMessage[] = session.messages
          .filter(entry => entry.author === "You" || ["AI assistant", "Local playbook", "Computer control", "Task prepared"].includes(entry.source ?? ""))
          .map(entry => ({ role: entry.author === "You" ? "user" : "assistant", content: entry.text }));
        history.push({ role: "user", content: note.text });
        // Keep recent complete messages within the backend's context budget.
        const recent: ChatMessage[] = [];
        let characters = 0;
        for (const entry of history.slice(-24).reverse()) {
          if (characters + entry.content.length > 40000) break;
          recent.unshift(entry);
          characters += entry.content.length;
        }
        const currentRun = computer.run;
        const result = await sendChat(config.token, recent, cloud ? session.screenshot?.data : undefined, {
          connected: config.windows, control_ready: computer.ready, prepared_task: computer.task,
          ...(currentRun?.id ? { run: { status: currentRun.status, task: currentRun.task, message: currentRun.message } } : {}),
        });
        const item = config.playbooks.find(entry => entry.id === result.playbook) ?? null;
        const reply = message("Orvyn", result.reply, "AI assistant");
        if (result.control_task) reply.controlTask = result.control_task;
        setSession(previous => ({
          ...previous, item, step: item?.id === previous.item?.id ? previous.step : 0, outcome: null,
          messages: [...previous.messages, reply],
        }));
        return;
      }
      const result = await post<Diagnosis>(config.token, "/api/diagnose", {
        text: detail, cloud, image: cloud ? session.screenshot?.data : undefined,
      });
      const item = config.playbooks.find(entry => entry.id === result.playbook) ?? null;
      const diagnosis = item?.diagnosis ?? "I couldn’t match that issue. Try naming the device or check the playbook library.";
      const reply = message("Orvyn", [result.observation, diagnosis].filter(Boolean).join(" "),
        result.source === "vision" ? "Vision-assisted" : "Local playbook");
      const event = item ? activity(`Matched the ${item.category} playbook`, "match") : null;
      setSession(previous => ({
        ...previous, item, step: 0, outcome: null, messages: [...previous.messages, reply],
        activity: event ? [...previous.activity, event] : previous.activity,
      }));
    });
    if (!success) {
      // Keep the draft for retry without duplicating the failed user turn.
      setSession(previous => ({ ...previous, messages: previous.messages.filter(entry => entry.id !== note.id) }));
    }
    return success;
  }

  async function propose() {
    if (!config || !session.item || locked) return;
    const { id } = session.item;
    await run("Preparing request…", async () => {
      const approval = await post<Approval>(config.token, "/api/propose", { playbook: id, target: session.device });
      const event = activity(`Requested approval to ${approval.title.toLowerCase()}`, "approval");
      setSession(previous => ({ ...previous, approval, activity: [...previous.activity, event] }));
    });
  }

  async function decide(approved: boolean) {
    if (!config || !session.approval || running.current) return;
    const { id } = session.approval;
    await run("Recording decision…", async () => {
      try {
        const result = await post<Decision>(config.token, "/api/decide", { id, approved });
        const denied = result.status === "denied";
        const note = denied ? "You denied the request. You can continue with Guide Mode." : result.message;
        const reply = message("Orvyn", note, denied ? "Decision recorded" : "Approved action");
        const event = activity(denied ? "Denied opening Settings" : note, "approval");
        setSession(previous => ({
          ...previous, mode: denied ? previous.mode : "guide", step: denied ? previous.step : 1,
          messages: [...previous.messages, reply], activity: [...previous.activity, event],
        }));
      } finally {
        setSession(previous => ({ ...previous, approval: null }));
      }
    });
  }

  async function attach(file: File) {
    if (locked) return;
    await run("Opening screenshot…", async () => {
      const shot = await readScreenshot(file);
      setSession(previous => ({ ...previous, screenshot: shot }));
    });
  }

  async function capture() {
    if (locked) return;
    await run("Capturing screen…", async () => {
      try {
        const shot = await captureScreen();
        setSession(previous => ({ ...previous, screenshot: shot }));
      } catch (failure) {
        if (failure instanceof DOMException && failure.name === "NotAllowedError") {
          throw new Error("Screen capture canceled.");
        }
        throw new Error("Couldn’t capture the screen. Try adding a screenshot.");
      }
    });
  }

  function removeScreenshot() {
    if (locked) return;
    setSession(previous => ({ ...previous, screenshot: null }));
  }

  async function connect(code: string) {
    if (locked) return false;
    return run("Connecting to this PC…", async () => {
      const data = await connectCompanion(code);
      setConfig(data);
      setSession(previous => ({ ...previous, device: "windows", screenshot: null, approval: null }));
    });
  }

  async function disconnect() {
    if (locked) return;
    await run("Disconnecting…", async () => {
      disconnectCompanion();
      const data = await getConfig(new AbortController().signal);
      setConfig(data);
      setSession(previous => ({ ...previous, device: "demo", screenshot: null, approval: null }));
    });
  }

  return {
    config, session, computer, locked, operation, error, startupError, load, setMode, prepareControlTask, setDevice, advance,
    finish, restart, diagnose, propose, decide, attach, capture, removeScreenshot, connect, disconnect,
  };
}

export type SupportController = ReturnType<typeof useSupportSession>;
