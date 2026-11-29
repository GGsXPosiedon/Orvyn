import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown, ArrowRight, ArrowUp, AudioLines, Check, ChevronRight, CircleHelp, Image,
  Laptop, Mic, MousePointer2, Orbit, Pause, Play, ScanLine, Settings2, ShieldCheck, Square, Volume2, X,
} from "lucide-react";
import type { SupportController } from "@/hooks/use-support-session";
import { useReducedMotion, useSlidingSelection } from "@/hooks/use-sliding-selection";
import { useVoice } from "@/hooks/use-voice";
import type { Playbook } from "@/lib/support-api";

export function SupportWorkspace({ controller }: { controller: SupportController }) {
  const preview = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { session } = controller;

  return <div className="support-grid">
    <Conversation controller={controller} viewSteps={() => {
      preview.current?.scrollIntoView({ block: "start", behavior: reduced ? "instant" : "smooth" });
      preview.current?.focus({ preventScroll: true });
    }} />
    <section className="gd-panel device-panel" aria-labelledby="device-heading" ref={preview} tabIndex={-1}>
      <header className="gd-panel-head">
        <h2 id="device-heading"><Laptop aria-hidden="true" /> Device and steps</h2>
        <span className="gd-status"><i aria-hidden="true" />
          {session.screenshot ? "Attached screenshot" : session.device === "demo" ? "Demo preview" : "This Windows PC"}
        </span>
      </header>
      <DevicePreview controller={controller} />
      <Guide controller={controller} />
    </section>
  </div>;
}

function Conversation({ controller, viewSteps }: { controller: SupportController; viewSteps: () => void }) {
  const { session, config, locked, operation, error } = controller;
  const [draft, setDraft] = useState("");
  const [cloud, setCloud] = useState(false);
  const history = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const submitting = useRef(false);
  const [draftError, setDraftError] = useState("");
  const limit = config?.chat ? 4000 : 600;
  const examples = config?.playbooks.filter(item => item.id !== session.item?.id).slice(0, 3) ?? [];
  const voice = useVoice(config, session.messages, text => {
    const combined = [draft.trim(), text].filter(Boolean).join(" ");
    setDraft(combined.slice(0, limit));
    if (combined.length > limit) {
      setDraftError(`Your message is longer than ${limit} characters. Shorten it before sending.`);
      return;
    }
    void submit(combined);
  });

  useEffect(() => {
    const log = history.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [session.messages]);

  async function submit(text: string) {
    if (submitting.current || locked) return;
    submitting.current = true;
    setDraftError("");
    try {
      await voice.stop();
      const submitted = await controller.diagnose(text, cloud);
      if (submitted) { setDraft(""); setCloud(false); }
      if (submitted && session.mode === "control") viewSteps();
      requestAnimationFrame(() => input.current?.focus());
    } finally { submitting.current = false; }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(draft);
  }

  return <section className="gd-panel conversation-panel" aria-labelledby="conversation-heading">
    <header className="gd-panel-head">
      <h2 id="conversation-heading"><AudioLines aria-hidden="true" /> Conversation</h2>
      <span className="gd-status engine"><i aria-hidden="true" /> {config?.chat
        ? config.chatReady ? "AI assistant" : "AI setup needed"
        : config?.vision ? "Vision available" : "Local playbooks"}</span>
      {(session.item || session.mode === "control") && <button className="gd-secondary jump-steps" type="button" onClick={viewSteps}>{session.mode === "control" ? "View controls" : "View steps"} <ArrowDown aria-hidden="true" /></button>}
    </header>
    {session.mode === "guide" && config?.chat && <div className="mode-guidance">
      <p><strong>Guide Mode gives advice.</strong> To open apps or operate this PC, use Control Mode.</p>
      <button className="gd-secondary" type="button" disabled={locked} onClick={() => {
        controller.prepareControlTask(); viewSteps();
      }}>{controller.computer.ready ? "Use Control Mode" : "Set up Control Mode"} <ArrowRight aria-hidden="true" /></button>
    </div>}
    <div className="chat-log" ref={history} role="log" aria-label="Support conversation" tabIndex={0}>
      {session.messages.map(entry => <article className="gd-message" data-author={entry.author} key={entry.id}>
        <span className="message-mark" aria-hidden="true">{entry.author === "Orvyn" ? <Orbit /> : "Y"}</span>
        <div className="message-copy">
          <header><strong>{entry.author}</strong>{entry.source && <span>{entry.source}</span>}</header>
          <p>{entry.text}</p>
          {entry.author === "Orvyn" && voice.outputSupported && <button className="gd-tool message-read" type="button"
            aria-label={voice.speakingId === entry.id ? "Stop reading reply" : "Read reply aloud with Sarvam"}
            onClick={() => voice.speakingId === entry.id ? void voice.stop() : void voice.speak(entry.id, entry.text)}>
            {voice.speakingId === entry.id ? <Square aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
            {voice.speakingId === entry.id ? "Stop reading" : "Read aloud"}
          </button>}
          {entry.controlTask && <button className="gd-secondary control-handoff" type="button" disabled={locked}
            onClick={() => { controller.prepareControlTask(entry.controlTask); viewSteps(); }}>
            {controller.computer.ready ? "Prepare in Control Mode" : "Set up Control Mode for this task"}
            <ArrowRight aria-hidden="true" />
          </button>}
        </div>
      </article>)}
    </div>
    <form className="gd-composer" onSubmit={send}>
      {!!examples.length && <div className="gd-examples" aria-label="Example issues">
        {examples.map(item => <button key={item.id} type="button" disabled={locked}
          onClick={() => { setCloud(false); controller.load(item); }} title={item.prompt}>
          {item.category} <ChevronRight aria-hidden="true" />
        </button>)}
      </div>}
      <label className="sr-only" htmlFor="issue">Describe the issue</label>
      <textarea id="issue" ref={input} value={draft} onChange={event => { setDraft(event.target.value); setDraftError(""); }}
        rows={2} maxLength={limit} placeholder="Describe what’s happening on your PC"
        onKeyDown={event => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !locked && !voice.listening) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }} disabled={locked || voice.listening} />
      <div className="voice-controls" aria-label="Voice controls">
        <button className="gd-tool voice-record" type="button" aria-pressed={voice.listening}
          disabled={!voice.inputSupported || (locked && !voice.listening)}
          aria-describedby="voice-hint"
          onClick={() => {
            setDraftError("");
            if (voice.listening) void voice.stop(); else void voice.startListening();
          }}>
          {voice.listening ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
          {voice.listening ? "Cancel recording" : "Voice input"}
        </button>
        {voice.listening && <span className="voice-countdown" role="timer"
          aria-label={voice.hearingSpeech ? "Speech detected" : `${voice.secondsLeft} seconds of silence remaining`}>
          {voice.phase === "starting" ? "Getting ready…" : voice.phase === "finishing" ? "Finishing…"
            : voice.hearingSpeech ? "Hearing you…" : `${voice.secondsLeft}s of silence`}
        </span>}
        <button className="gd-tool voice-replies" type="button" role="switch" aria-checked={voice.readReplies}
          disabled={!voice.outputSupported} onClick={voice.toggleReadReplies}>
          <Volume2 aria-hidden="true" /> Spoken replies
          <span className="voice-switch-state">{voice.readReplies ? "On" : "Off"}</span>
        </button>
      </div>
      <p className="gd-feedback voice-hint" id="voice-hint" role="status">
        {!voice.inputSupported ? "Voice input works in Chrome, Edge, and Orvyn Desktop."
          : voice.listening ? voice.interim || "Listening. Pause for 3 seconds to send automatically."
          : "Speak, then pause for 3 seconds to send automatically."}
      </p>
      <div className="compose-actions">
        <div className="flex flex-wrap gap-1">
          <button className="gd-tool" type="button" disabled={locked} onClick={() => fileInput.current?.click()}>
            <Image aria-hidden="true" /> Add screenshot
          </button>
          <input ref={fileInput} type="file" aria-label="Attach screenshot" accept="image/png,image/jpeg,image/webp" hidden
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void controller.attach(file);
            }} />
          {typeof navigator.mediaDevices?.getDisplayMedia === "function" &&
            <button className="gd-tool" type="button" disabled={locked} onClick={() => void controller.capture()}>
              <ScanLine aria-hidden="true" /> Capture screen
            </button>}
        </div>
        <button className="gd-primary send" type="submit" disabled={locked || voice.listening}>{session.mode === "control" ? "Prepare task" : "Get help"} <ArrowUp aria-hidden="true" /></button>
      </div>
      {session.screenshot && <div className="gd-attachment">
        <Image aria-hidden="true" /><span>{session.screenshot.name}</span>
        <button className="gd-tool" type="button" disabled={locked} onClick={controller.removeScreenshot}
          aria-label="Remove screenshot"><X aria-hidden="true" /></button>
      </div>}
      {session.mode === "control" && <p className="gd-feedback">Prepare your task here, then choose “Start and share screen” in Device and steps.</p>}
      {config?.vision && (!config.chat || session.screenshot) && <label className="vision-choice">
        <input type="checkbox" checked={cloud} disabled={locked} onChange={event => setCloud(event.target.checked)} />
        {config.chat ? "Include the attached screenshot in this AI message" : "Send this issue and any attached screenshot to OpenAI for analysis"}
      </label>}
      {operation && <p className="gd-feedback" role="status">{operation}</p>}
      {error && <p className="gd-feedback gd-error" role="alert">{error}</p>}
      {(voice.error || draftError) && <p className="gd-feedback gd-error" role="alert">{draftError || voice.error}</p>}
    </form>
  </section>;
}

function DevicePreview({ controller }: { controller: SupportController }) {
  const { session, locked, advance } = controller;
  const control = controller.computer.run;
  if (session.mode === "control" && control?.shot) {
    const point = control.pending?.action.args;
    return <div className="monitor control-screen" aria-label="Latest desktop observation">
      <img src={control.shot} alt="Latest desktop screenshot from the Windows companion" />
      {typeof point?.x === "number" && typeof point.y === "number" && <span className="control-target"
        style={{ left: `${point.x / 10}%`, top: `${point.y / 10}%` }} aria-label="Proposed click location" />}
    </div>;
  }
  if (session.screenshot) {
    return <div className="monitor captured"><img src={session.screenshot.data} alt="Screenshot attached to this session" /></div>;
  }
  if (session.device === "windows" || !session.item) {
    return <div className="monitor monitor-empty">
      {session.device === "windows" ? <Image aria-hidden="true" /> : <CircleHelp aria-hidden="true" />}
      <p>{session.device === "windows"
        ? session.mode === "guide" ? "Guide Mode shows screenshots you attach. Control Mode observes the desktop after you start a task."
          : "Start and share screen to observe this PC."
        : "Choose a playbook to see the demo preview."}</p>
    </div>;
  }
  return <DemoMonitor item={session.item} step={session.step}
    interactive={session.mode === "guide" && !locked} advance={advance} />;
}

function DemoMonitor({ item, step, interactive, advance }: {
  item: Playbook; step: number; interactive: boolean; advance: () => void;
}) {
  const location = item.id === "network" ? "Network & internet" :
    ["bluetooth", "printer"].includes(item.id) ? "Bluetooth & devices" : "System";
  return <div className="monitor" aria-label="Interactive Settings demo">
    <div className="monitor-title"><Settings2 aria-hidden="true" /><span>Settings</span>
      <span className="window-decoration" aria-hidden="true"><i /><i /><i /></span>
    </div>
    <div className="monitor-grid">
      <ul className="monitor-nav" aria-label="Example Settings categories">
        {["System", "Bluetooth & devices", "Network & internet"].map(section =>
          <li key={section} data-selected={location === section}>{section}</li>)}
      </ul>
      <div className="monitor-settings">
        <strong>{step === 0 ? location : item.category}</strong>
        <ol>
          {item.steps.map((entry, index) => {
            const label = item.id === "sound" && index === 1 ? "Speakers · Realtek Audio" : entry.target;
            return <li key={entry.target}>
              {index === step && interactive
                ? <button className="monitor-row spotlight" type="button" onClick={advance} aria-label={label}>
                  {label}<ChevronRight aria-hidden="true" />
                </button>
                : <span className="monitor-row">{label}{index < step && <Check aria-label="Done" />}</span>}
            </li>;
          })}
        </ol>
      </div>
    </div>
  </div>;
}

function Guide({ controller }: { controller: SupportController }) {
  const { session, locked, operation } = controller;
  const { item, step, approval, device, mode, outcome } = session;
  const entry = item?.steps[step];
  const control = mode === "control" && step === 0;
  const { track, marker } = useSlidingSelection<HTMLDivElement>(mode, '[aria-pressed="true"]');
  return <>
    <div ref={track} className="gd-period mode-switch" role="group" aria-label="Troubleshooting mode">
      <span ref={marker} className="gd-selection-marker mode-marker" aria-hidden="true" />
      <button type="button" aria-pressed={mode === "guide"} disabled={locked} onClick={() => controller.setMode("guide")}>
        <MousePointer2 aria-hidden="true" /> Guide Mode
      </button>
      <button type="button" aria-pressed={mode === "control"} disabled={locked} onClick={() => controller.setMode("control")}>
        <ShieldCheck aria-hidden="true" /> Control Mode
      </button>
    </div>
    {mode === "control" && <ComputerControl controller={controller} />}
    {(mode !== "control" || (!controller.computer.ready && !!item)) && <div className="guide" aria-live="polite">
      {!item && <p className="gd-empty">Describe an issue for advice, or use Control Mode to prepare a computer task.</p>}
      {item && approval && <div className="approval guide-arrival">
        <span className="guide-kicker"><ShieldCheck aria-hidden="true" /> Approval required</span>
        <h3>{approval.title}</h3>
        <p>Orvyn will open this page on {approval.target === "demo" ? "the demo device" : "this Windows PC"}.</p>
        <div className="flex flex-wrap gap-2">
          <button className="gd-primary" type="button" disabled={!!operation} onClick={() => void controller.decide(true)}>Approve once</button>
          <button className="gd-secondary" type="button" disabled={!!operation} onClick={() => void controller.decide(false)}>Deny</button>
        </div>
      </div>}
      {item && !approval && entry && <>
        <div className="guide-progress"><span>Step {step + 1} of {item.steps.length}</span>
          <div className="meter" aria-hidden="true">{item.steps.map((part, index) =>
            <i key={part.title} data-complete={index < step} data-current={index === step} />)}</div>
        </div>
        <div className="guide-arrival" key={entry.title}>
          <h3>{entry.title}</h3>
          <p>{control ? "Review the request before Orvyn opens Settings." : entry.instruction}</p>
        </div>
        <button className="gd-primary" type="button" disabled={locked}
          onClick={control ? () => void controller.propose() : controller.advance}>
          {control ? "Request action" : step + 1 === item.steps.length ? "Finish guide" : "Next step"} <ArrowRight aria-hidden="true" />
        </button>
        {control && <span className="target-note">{device === "demo" ? "Demo device" : "This Windows PC"}</span>}
      </>}
      {item && !approval && !entry && <>
        <h3>{outcome === null ? "Did the fix work?" : outcome ? "Issue resolved" : "Issue still open"}</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {outcome === null ? <>
            <button className="gd-primary" type="button" disabled={locked} onClick={() => controller.finish(true)}>Mark resolved</button>
            <button className="gd-secondary" type="button" disabled={locked} onClick={() => controller.finish(false)}>Still happening</button>
          </> : <button className="gd-secondary" type="button" disabled={locked} onClick={controller.restart}>Restart guide</button>}
        </div>
      </>}
    </div>}
  </>;
}

function ComputerControl({ controller }: { controller: SupportController }) {
  const { computer, config, session } = controller;
  const { run, active, ready, busy, error } = computer;
  const task = computer.task || session.messages.filter(entry => entry.author === "You").slice(-4).map(entry => entry.text).join("\n").slice(-4000);
  const pending = run?.pending;
  const labels: Record<string, string> = { starting: "Starting computer control", thinking: "Observing this PC",
    awaiting_approval: "Review the next action", executing: "Performing approved action", paused: "Computer control paused",
    question: "Your input is needed", completed: "Task finished", stopped: "Computer control stopped", error: "Task interrupted" };
  return <div className="guide computer-control" aria-label="Computer control">
    {!ready ? <>
      <h3>{config?.desktop ? "Computer control needs attention" : config?.windows ? "Update the Windows companion" : "Connect this PC to use control"}</h3>
      <p>{config?.desktop ? "Restart Orvyn. If control is still unavailable, reinstall the latest desktop app."
        : config?.windows ? config.control?.error || "Download the latest companion and run Setup Orvyn Control.cmd."
        : "Choose Connect this PC above, download the companion, run Setup Orvyn Control.cmd, then Connect Orvyn.cmd."}</p>
      <p>Computer control can open installed apps, use the mouse and keyboard, and run Windows diagnostics.</p>
      {!config?.desktop && <a className="gd-secondary" href="/Orvyn-companion.zip" download>Download Windows companion</a>}
    </> : <>
      <div className="control-heading"><h3>{labels[run?.status ?? ""] || "Ready to control this PC"}</h3>
        {active && <button type="button" className="gd-secondary" disabled={busy} onClick={() => void computer.command("stop")}>
          <Square aria-hidden="true" /> Stop
        </button>}
      </div>
      {run?.message && <p role="status">{run.message}</p>}
      {!active && <>
        <p>{task ? `Task: ${task}` : "Describe a task in the conversation and choose Prepare task."}</p>
        <p>Starting shares desktop screenshots and relevant diagnostics with {config?.provider === "openai" ? "OpenAI" : "Google Gemini"}. Review each mouse, keyboard, or settings action before it runs.</p>
        <button className="gd-primary" type="button" disabled={busy || !task}
          onClick={() => void computer.start(task)}><Play aria-hidden="true" /> Start and share screen</button>
      </>}
      {pending && <div className="control-review">
        <strong>{pending.title}</strong>
        {pending.action.name === "type" && <p className="control-text-preview">{String(pending.action.args.text)}</p>}
        {pending.action.name === "hotkey" && <p>{(pending.action.args.keys as string[]).join(" + ")}</p>}
        {pending.action.name === "close_window" && <p>The app may ask you to save unsaved work.</p>}
        <div className="control-actions">
          <button className="gd-primary" type="button" disabled={busy} onClick={() => void computer.command("approve")}>Approve once</button>
          <button className="gd-secondary" type="button" disabled={busy} onClick={() => void computer.command("deny")}>Deny</button>
        </div>
      </div>}
      {active && <div className="control-actions">
        <button className="gd-secondary" type="button" disabled={busy}
          onClick={() => void computer.command(run?.status === "paused" ? "resume" : "pause")}>
          {run?.status === "paused" ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          {run?.status === "paused" ? "Resume" : "Pause"}
        </button>
        <span className="target-note">{run?.steps ?? 0} of 30 steps</span>
      </div>}
      {active && <p className="target-note">Move the mouse to a screen corner to stop an action. Keep this page open while the task runs.</p>}
      {!!run?.events.length && <ol className="control-events" aria-label="Computer task activity">
        {run.events.slice(-6).map(event => <li key={event.id}>{event.text}</li>)}
      </ol>}
    </>}
    {error && <p className="gd-feedback gd-error" role="alert">{error}</p>}
  </div>;
}
