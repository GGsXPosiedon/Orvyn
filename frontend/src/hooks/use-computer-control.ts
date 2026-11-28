import { useEffect, useRef, useState } from "react";
import { post, type Config } from "@/lib/support-api";

export interface ComputerRun {
  id: string | null;
  task: string;
  status: "idle" | "starting" | "thinking" | "awaiting_approval" | "executing" | "paused" | "question" | "completed" | "stopped" | "error";
  message: string;
  steps: number;
  revision: number;
  shot?: string | null;
  pending: null | { id: string; title: string; reason: string; expires: number;
    action: { name: string; args: Record<string, string | number | string[]> } };
  events: { id: string; text: string; kind: string; time: number }[];
}

const live = new Set(["starting", "thinking", "awaiting_approval", "executing", "paused"]);

export function useComputerControl(config: Config | null) {
  const [run, setRun] = useState<ComputerRun | null>(null);
  const [task, setTask] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(-1);
  const ignored = useRef<string | null>(null);
  const commandBusy = useRef(false);
  const requestEpoch = useRef(0);
  const runIdentity = useRef<string | null>(null);
  const active = !!run && live.has(run.status);
  const ready = !!(config?.windows && config.control?.ready);

  function accept(data: ComputerRun) {
    if (data.id && data.id === ignored.current) return;
    if (data.id === runIdentity.current && data.revision < revision.current) return;
    runIdentity.current = data.id;
    revision.current = data.revision;
    setRun(previous => ({ ...data, shot: data.shot === undefined ? previous?.shot : data.shot }));
  }

  useEffect(() => {
    if (!ready || !config) return;
    let disposed = false;
    let timer: number | undefined;
    const token = config.token;
    async function poll() {
      const epoch = requestEpoch.current;
      try {
        const data = await post<ComputerRun>(token, "/api/control/status", { revision: revision.current });
        if (!disposed && epoch === requestEpoch.current) accept(data);
      } catch {
        if (!disposed) setError("Lost contact with the Windows companion. Check its console, or move your mouse to a screen corner to stop.");
      } finally {
        if (!disposed) timer = window.setTimeout(poll, 1000);
      }
    }
    void poll();
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [ready, config?.token]);

  async function request(endpoint: string, body: object) {
    if (!config || commandBusy.current) return false;
    commandBusy.current = true;
    requestEpoch.current += 1;
    setBusy(true);
    setError("");
    try {
      const result = await post<ComputerRun>(config.token, endpoint, body);
      accept(result);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Computer control could not respond. Try again.");
      return false;
    } finally {
      commandBusy.current = false;
      setBusy(false);
    }
  }

  function prepare(detail: string) {
    if (active) return;
    setError("");
    setTask(run?.status === "question" ? (task + "\nOrvyn asked: " + run.message + "\nUser clarification: " + detail).slice(-4000) : detail);
  }

  async function start(detail: string) {
    if (!ready || active) return false;
    ignored.current = null;
    setTask(detail);
    return request("/api/control/start", { task: detail, consent: true });
  }

  async function command(command: "pause" | "resume" | "stop" | "approve" | "deny") {
    if (!run?.id) return false;
    return request("/api/control/command", { id: run.id, command, approval: run.pending?.id });
  }

  function clear() {
    if (active) return;
    ignored.current = run?.id ?? null;
    setRun(null);
    setTask("");
    setError("");
  }

  return { run, task, active, ready, busy, error, prepare, start, command, clear };
}
