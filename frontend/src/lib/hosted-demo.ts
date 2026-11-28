import data from "./playbooks.json";
import type { Approval, Config, Playbook } from "./support-api";

const playbooks: Playbook[] = data;
const approvals = new Map<string, { expires: number }>();

export const demoConfig: Config = {
  token: crypto.randomUUID(),
  playbooks,
  windows: false,
  vision: false,
};

function normalized(text: string) {
  return " " + (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" ") + " ";
}

function diagnose(text: string) {
  const query = normalized(text);
  let match: string | null = null;
  let highest = 0;
  for (const item of playbooks) {
    const terms = new Set(item.terms.map(normalized).filter(term => query.includes(term)));
    const score = [...terms].reduce((total, term) => total + term.trim().split(/\s+/).length ** 2, 0);
    if (score > highest) {
      match = item.id;
      highest = score;
    }
  }
  return { playbook: match, source: "local" };
}

export function demoRequest(token: string, endpoint: string, payload: object) {
  if (token !== demoConfig.token) throw new Error("Reload the demo to start a new session.");
  const body = payload as Record<string, unknown>;
  if (endpoint === "/api/diagnose") {
    if (typeof body.text !== "string" || body.text.length > 600 || body.cloud) {
      throw new Error("Describe the issue in up to 600 characters.");
    }
    return diagnose(body.text);
  }
  if (endpoint === "/api/propose") {
    const item = playbooks.find(entry => entry.id === body.playbook);
    if (!item || body.target !== "demo") throw new Error("Choose the demo device first.");
    const now = Date.now();
    for (const [id, entry] of approvals) {
      if (entry.expires <= now) approvals.delete(id);
    }
    const approval: Approval = { id: crypto.randomUUID(), title: item.steps[0].title, target: "demo" };
    approvals.set(approval.id, { expires: now + 120_000 });
    return approval;
  }
  if (endpoint === "/api/decide") {
    if (typeof body.id !== "string" || typeof body.approved !== "boolean") {
      throw new Error("Invalid decision.");
    }
    const action = approvals.get(body.id);
    approvals.delete(body.id);
    if (!action || action.expires <= Date.now()) {
      throw new Error("This request expired or was already used. Request a new action.");
    }
    return body.approved
      ? { status: "simulated", message: "Settings opened on the demo device." }
      : { status: "denied" };
  }
  throw new Error("Unknown demo action.");
}
