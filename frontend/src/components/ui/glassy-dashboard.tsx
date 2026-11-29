import {
  useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type MouseEvent,
} from "react";
import { Activity, ArrowUpRight, BookOpen, ChevronDown, ChevronRight, Headset, Laptop, Moon, Orbit, Plus, Search, Sun, X } from "lucide-react";
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import studioPhoto from "@/assets/studio.jpg";
import { SupportWorkspace } from "@/components/ui/support-workspace";
import { PlaybookIcon, PlaybookLibrary, SessionActivity } from "@/components/ui/workspace-views";
import { useSupportSession } from "@/hooks/use-support-session";
import { useReducedMotion, useSlidingSelection } from "@/hooks/use-sliding-selection";
import { matchesPlaybook, type Device, type Playbook } from "@/lib/support-api";
import type { SupportController } from "@/hooks/use-support-session";

gsap.registerPlugin(useGSAP);

const views = [
  { id: "support", title: "Windows support", label: "Support", icon: Headset,
    description: "Describe an issue and follow a troubleshooting guide." },
  { id: "playbooks", title: "Solution library", label: "Playbooks", icon: BookOpen,
    description: "Find a playbook for a common Windows issue." },
  { id: "activity", title: "Session activity", label: "Activity", icon: Activity,
    description: "Review the steps and approval decisions in this session." },
] as const;

type View = (typeof views)[number]["id"];
type Theme = "light" | "dark";
const pairingCode = import.meta.env.VITE_ORVYN_DEMO === "1"
  ? new URLSearchParams(location.hash.slice(1)).get("connect") ?? "" : "";
if (pairingCode) history.replaceState(null, "", location.pathname + location.search);

function routeFromHash(): View {
  const id = window.location.hash.slice(1);
  return views.find(view => view.id === id)?.id ?? "support";
}

function subscribeRoute(update: () => void) {
  addEventListener("hashchange", update);
  return () => removeEventListener("hashchange", update);
}

function savedTheme(): Theme {
  const value = localStorage.getItem("orvyn-theme");
  return value === "dark" ? "dark" : "light";
}

function Dock({ active, select }: { active: View; select: (view: View) => void }) {
  const { track, marker } = useSlidingSelection<HTMLElement>(active, '[aria-current="page"]');

  function choose(event: MouseEvent<HTMLAnchorElement>, view: View) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    select(view);
  }

  return <nav ref={track} className="gd-dock gd-dock-bottom" aria-label="Workspace views">
    <span ref={marker} className="gd-selection-marker gd-dock-indicator" aria-hidden="true" />
    {views.map(({ id, label, icon: Icon }) => <a href={`#${id}`} key={id}
      aria-current={id === active ? "page" : undefined} onClick={event => choose(event, id)}>
      <Icon aria-hidden="true" /><span>{label}</span>
    </a>)}
  </nav>;
}

function PlaybookSearch({ open, close, choose, playbooks, locked, returnFocus }: {
  open: boolean; close: () => void; choose: (item: Playbook) => void; playbooks: Playbook[];
  locked: boolean; returnFocus: () => void;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useId();
  const results = playbooks.filter(item => matchesPlaybook(item, query));

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (open && modal && !modal.open) {
      modal.showModal();
      input.current?.focus();
    }
  }, [open]);

  return <dialog ref={dialog} className="gd-dialog" aria-labelledby={label} onClose={() => {
    setQuery("");
    close();
    returnFocus();
  }} onClick={event => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  }}>
    <header>
      <h2 id={label}>Find a playbook</h2>
      <button type="button" className="gd-icon-button" aria-label="Close search" onClick={() => dialog.current?.close()}>
        <X aria-hidden="true" />
      </button>
    </header>
    <label className="gd-search gd-command-input"><Search aria-hidden="true" />
      <input type="search" ref={input} aria-label="Find a playbook" placeholder="Try “audio” or “printer”"
        value={query} onChange={event => setQuery(event.currentTarget.value)} />
    </label>
    <div className="gd-quick-list">
      {results.map(item => <button type="button" key={item.id} disabled={locked} onClick={() => {
        choose(item);
        dialog.current?.close();
      }}>
        <PlaybookIcon id={item.id} /><div><strong>{item.category}</strong><small>{item.source_summary}</small></div>
        <ChevronRight aria-hidden="true" />
      </button>)}
      {!results.length && <p className="gd-empty" role="status">No playbooks match that search.</p>}
      {locked && <p className="gd-empty">Finish the current action before opening a playbook.</p>}
    </div>
  </dialog>;
}

function CompanionConnection({ controller, code, close }: {
  controller: SupportController; code: string; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(code);
  const heading = useId();
  useLayoutEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);

  return <dialog ref={dialog} className="gd-dialog" aria-labelledby={heading} onClose={close}>
    <header><h2 id={heading}>Connect this PC</h2>
      <button type="button" className="gd-icon-button" aria-label="Close connection" disabled={controller.locked}
        onClick={() => dialog.current?.close()}><X aria-hidden="true" /></button>
    </header>
    <p className="connection-copy">Run the Windows companion on this computer to enable approved Settings actions.</p>
    <ol className="connection-steps">
      <li><a className="gd-secondary" href="/Orvyn-companion.zip" download>Download Windows companion</a></li>
      <li>Extract the ZIP. For computer control, run <strong>Setup Orvyn Control.cmd</strong> once, then <strong>Connect Orvyn.cmd</strong>. Python 3.10 or newer is required.</li>
      <li>Paste its connection code below. Allow local network access if your browser asks.</li>
    </ol>
    <form onSubmit={async event => {
      event.preventDefault();
      if (await controller.connect(value)) dialog.current?.close();
    }}>
      <label className="connection-field">Connection code
        <input ref={input} type="password" autoComplete="off" spellCheck={false} value={value}
          onChange={event => setValue(event.currentTarget.value)} disabled={controller.locked} />
      </label>
      <button className="gd-primary mt-3" type="submit" disabled={controller.locked}>Connect to this PC</button>
    </form>
    {controller.operation && <p className="gd-feedback" role="status">{controller.operation}</p>}
    {controller.error && <p className="gd-feedback gd-error" role="alert">{controller.error}</p>}
    <p className="connection-copy">Keep the companion running while connected. Each live action still asks for approval.</p>
    <a className="gd-secondary" href="http://127.0.0.1:8765/" target="_blank" rel="noreferrer">Open the local workspace</a>
  </dialog>;
}

export default function GlassyDashboard() {
  const controller = useSupportSession();
  const { config, session, locked, startupError } = controller;
  const view = useSyncExternalStore(subscribeRoute, routeFromHash);
  const reduced = useReducedMotion();
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const [search, setSearch] = useState(false);
  const [connection, setConnection] = useState(!!pairingCode);
  const content = useRef<HTMLDivElement>(null);
  const previousView = useRef(view);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const deviceLabel = useId();
  const current = views.find(item => item.id === view)!;

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (event.repeat) return;
        setSearch(true);
      }
    }
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    localStorage.setItem("orvyn-theme", theme);
  }, [theme]);

  useGSAP(() => {
    const from = previousView.current;
    previousView.current = view;
    if (from === view || reduced) return;
    const body = content.current;
    const active = body?.querySelector("[data-active-view]");
    if (!body || !active) return;
    const direction = views.findIndex(item => item.id === view) - views.findIndex(item => item.id === from);
    const duration = Number.parseFloat(getComputedStyle(body).getPropertyValue("--motion-content")) / 1000;
    gsap.fromTo(active, { opacity: .78, x: Math.sign(direction) * 7 }, {
      opacity: 1, x: 0, duration, ease: "power3.out", clearProps: "transform,opacity",
    });
  }, { scope: content, dependencies: [view, reduced], revertOnUpdate: true });

  function selectView(next: View) {
    if (view !== next) location.hash = next;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function loadPlaybook(item: Playbook) {
    if (locked) return;
    controller.load(item);
    selectView("support");
  }

  function closeSearch() {
    setSearch(false);
  }

  return <div className="gd-app" data-theme={theme}>
    <img className="gd-background" src={studioPhoto} alt="" aria-hidden="true" fetchPriority="high" />
    <div className="gd-surround">
      <header className="gd-top">
        <div className="gd-brand"><span className="gd-logo"><Orbit aria-hidden="true" /></span>
          <div><strong>ORVYN</strong><small>Windows support</small></div>
        </div>
        <button ref={searchTrigger} className="gd-ask" type="button" aria-label="Open playbook search" onClick={() => setSearch(true)}>
          <span className="gd-ask-mark"><Search aria-hidden="true" /></span>
          <span className="gd-prompt">Find a troubleshooting playbook</span>
        </button>
        <div className="gd-top-actions">
          <button className="gd-icon-button" type="button" aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
            {theme === "light" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
          </button>
          <button className="gd-icon-button gd-notices" type="button"
            aria-label={session.approval ? "Session activity, one approval pending" : "Session activity"}
            title="Session activity" onClick={() => selectView("activity")}>
            <Activity aria-hidden="true" />{session.approval && <i aria-hidden="true" />}
          </button>
        </div>
      </header>

      <div className="gd-stage-wrap">
        <main className="gd-stage">
          <div className="gd-stage-scroll">
            <header className="gd-view-head">
              <div><h1>{current.title}</h1><p>{current.description}</p></div>
              {view === "support" && <div className="gd-view-actions">
                {import.meta.env.VITE_ORVYN_DEMO === "1" && <button type="button" className="gd-secondary"
                  disabled={!config || locked} onClick={() => config?.windows ? void controller.disconnect() : setConnection(true)}>
                  <Laptop aria-hidden="true" />{config?.windows ? "Disconnect PC" : "Connect this PC"}
                </button>}
                <label className="target-picker" htmlFor={deviceLabel}>
                  <span className="sr-only">Device</span>
                  <select id={deviceLabel} value={session.device} disabled={!config || locked}
                    onChange={event => controller.setDevice(event.currentTarget.value as Device)}>
                    <option value="demo">Demo device</option>
                    <option value="windows" disabled={!config?.windows}>This Windows PC</option>
                  </select>
                  <ChevronDown aria-hidden="true" />
                </label>
                <button className="gd-primary" type="button" disabled={!config || locked} onClick={() => controller.load(null)}>
                  <Plus aria-hidden="true" /> New session
                </button>
              </div>}
            </header>
            <div ref={content}>
              {!config && <div className="gd-panel gd-empty" role={startupError ? "alert" : "status"}>
                <p>{startupError || "Connecting to the local workspace…"}</p>
                {startupError && <button className="gd-secondary mt-3" type="button" onClick={() => location.reload()}>Retry</button>}
              </div>}
              {config && <>
                <div hidden={view !== "support"} data-active-view={view === "support" ? "" : undefined}>
                  <SupportWorkspace key={session.id} controller={controller} />
                </div>
                <div hidden={view !== "playbooks"} data-active-view={view === "playbooks" ? "" : undefined}>
                  <PlaybookLibrary playbooks={config.playbooks} locked={locked} open={loadPlaybook} />
                </div>
                <div hidden={view !== "activity"} data-active-view={view === "activity" ? "" : undefined}>
                  <SessionActivity entries={session.activity} pending={!!session.approval} review={() => selectView("support")} />
                </div>
              </>}
            </div>
          </div>
        </main>
        <Dock active={view} select={selectView} />
      </div>
      <footer className="gd-footer"><span><i className="local-dot" aria-hidden="true" /> {config?.desktop ? "Orvyn Desktop · This PC is ready" : config?.windows ? "Windows companion connected" : import.meta.env.VITE_ORVYN_DEMO === "1" ? "Online workspace" : "Local workspace"}</span>
        <a href="https://unsplash.com/photos/e0oJLc5FYsg" target="_blank" rel="noreferrer">
          Photo by GoodLifeConstruction <ArrowUpRight aria-hidden="true" />
        </a>
      </footer>
    </div>
    <PlaybookSearch open={search} close={closeSearch} locked={locked}
      playbooks={config?.playbooks ?? []} choose={loadPlaybook}
      returnFocus={() => searchTrigger.current?.focus()} />
    {connection && <CompanionConnection controller={controller} code={pairingCode} close={() => setConnection(false)} />}
  </div>;
}
