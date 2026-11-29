export type Device = "demo" | "windows";
export type Mode = "guide" | "control";

export interface Playbook {
  id: string;
  category: string;
  terms: string[];
  source_summary: string;
  prompt: string;
  diagnosis: string;
  steps: { title: string; instruction: string; target: string }[];
}

export interface Config {
  desktop?: boolean;
  nativeVoice?: boolean;
  token: string;
  playbooks: Playbook[];
  windows: boolean;
  vision: boolean;
  chat?: boolean;
  chatReady?: boolean;
  provider?: "gemini" | "openai";
  control?: { version: number; ready: boolean; error: string };
}

export interface Approval {
  id: string;
  title: string;
  target: Device;
}

export interface Diagnosis {
  playbook: string | null;
  observation?: string;
  source: "local" | "vision";
}

export interface ChatReply {
  reply: string;
  playbook: string | null;
  source: "llm";
  control_task?: string | null;
}

export interface WorkspaceContext {
  connected: boolean;
  control_ready: boolean;
  prepared_task: string;
  run?: { status: string; task: string; message: string };
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

async function withHostedChat(config: Config, signal?: AbortSignal): Promise<Config> {
  const response = await fetch("/api/chat", { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Couldn’t connect to AI chat. Reload Orvyn to try again.");
  const status: { enabled: boolean; provider: Config["provider"] } = await response.json();
  return { ...config, chat: true, chatReady: status.enabled, provider: status.provider, vision: true };
}

export async function sendChat(token: string, messages: ChatMessage[], image?: string, context?: WorkspaceContext): Promise<ChatReply> {
  // Hosted AI always uses the site's backend, even when Windows is connected.
  const hosted = import.meta.env.VITE_ORVYN_DEMO === "1";
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(!hosted ? { "X-Orvyn-Token": token } : {}) },
    body: JSON.stringify({ messages, ...(image ? { image } : {}), ...(context ? { context } : {}) }),
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json().catch(() => ({ error: "AI chat is unavailable. Try again shortly." }));
  if (!response.ok) throw new Error(result.error || "AI chat could not respond. Try again.");
  if (typeof result.reply !== "string" || !result.reply.trim()) throw new Error("AI chat returned an empty reply. Try again.");
  return result;
}

export type Decision =
  | { status: "denied" }
  | { status: "simulated" | "launched"; message: string };

const companionOrigin = "http://127.0.0.1:8765";
let companion: Config | null = null;

export async function connectCompanion(code: string): Promise<Config> {
  const token = code.trim();
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) throw new Error("Paste the connection code printed by the Windows companion.");
  try {
    const response = await fetch(companionOrigin + "/api/config", {
      headers: { "X-Orvyn-Token": token },
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(7000),
    });
    const result: Config & { error?: string } = await response.json();
    if (!response.ok) throw new Error(result.error || "The connection code was rejected.");
    if (!result.windows) throw new Error("The companion must run on Windows with live actions enabled.");
    if (result.token !== token || !Array.isArray(result.playbooks)) throw new Error("Unexpected companion response.");
    const configured = import.meta.env.VITE_ORVYN_DEMO === "1" ? await withHostedChat(result) : result;
    companion = configured;
    return configured;
  } catch (failure) {
    if (failure instanceof TypeError || (failure instanceof DOMException && failure.name === "TimeoutError")) {
      throw new Error("Start Connect Orvyn.cmd and allow local network access in your browser, then try again.");
    }
    throw failure;
  }
}

export function disconnectCompanion() {
  companion = null;
}

export async function getConfig(signal: AbortSignal): Promise<Config> {
  if (import.meta.env.VITE_ORVYN_DEMO === "1") {
    if (companion) return companion;
    const { demoConfig } = await import("./hosted-demo");
    signal.throwIfAborted();
    return withHostedChat(demoConfig, signal);
  }
  const reply = await fetch("/api/config", { signal });
  if (!reply.ok) throw new Error("Couldn’t load the local workspace.");
  return reply.json();
}

export async function post<T>(token: string, endpoint: string, data: object): Promise<T> {
  if (import.meta.env.VITE_ORVYN_DEMO === "1" && !companion) {
    const { demoRequest } = await import("./hosted-demo");
    return demoRequest(token, endpoint, data) as T;
  }
  const reply = await fetch((companion ? companionOrigin : "") + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Orvyn-Token": token },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(30000),
  });
  const result = await reply.json();
  if (!reply.ok) throw new Error(result.error || "The request failed. Try again.");
  return result;
}

export function matchesPlaybook(item: Playbook, query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = [item.category, item.source_summary, ...item.terms].join(" ").toLowerCase();
  return terms.every(term => haystack.includes(term));
}
