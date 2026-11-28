import { useState } from "react";
import {
  Activity as ActivityIcon, ArrowRight, Bluetooth, BookOpen, Check, HardDrive,
  Monitor, Printer, Search, ShieldCheck, Volume2, Wifi,
} from "lucide-react";
import type { Activity } from "@/hooks/use-support-session";
import { matchesPlaybook, type Playbook } from "@/lib/support-api";

export const playbookIcon = {
  sound: Volume2, network: Wifi, printer: Printer, bluetooth: Bluetooth,
  display: Monitor, storage: HardDrive,
};

export function PlaybookIcon({ id }: { id: string }) {
  const Icon = playbookIcon[id as keyof typeof playbookIcon] ?? BookOpen;
  return <Icon aria-hidden="true" />;
}

export function PlaybookLibrary({ playbooks, locked, open }: {
  playbooks: Playbook[]; locked: boolean; open: (item: Playbook) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = playbooks.filter(item => matchesPlaybook(item, query));
  return <div className="gd-panel library-panel">
    <div className="library-tools">
      <label className="gd-search">
        <Search aria-hidden="true" />
        <input type="search" aria-label="Search playbooks" placeholder="Search by issue" value={query}
          onChange={event => setQuery(event.currentTarget.value)} />
      </label>
      <span className="gd-status" role="status">{filtered.length} {filtered.length === 1 ? "playbook" : "playbooks"}</span>
    </div>
    <div className="playbook-list">
      {filtered.map(item => <article key={item.id} className="playbook-row">
        <span className="playbook-icon"><PlaybookIcon id={item.id} /></span>
        <div><h2>{item.category}</h2><p>{item.source_summary}</p></div>
        <button className="gd-secondary" type="button" disabled={locked} onClick={() => open(item)}>
          Use playbook <ArrowRight aria-hidden="true" />
        </button>
      </article>)}
      {!filtered.length && <p className="gd-empty">No playbooks match that search.</p>}
    </div>
    <p className="library-credit">Playbooks adapted from <a href="https://github.com/VooDo-AI/VooDo/blob/main/server/db/seed.py"
      target="_blank" rel="noreferrer">VooDo</a>.</p>
  </div>;
}

const eventIcons = { match: BookOpen, step: Check, approval: ShieldCheck, session: ActivityIcon };
const formatTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });

export function SessionActivity({ entries, pending, review }: {
  entries: Activity[]; pending: boolean; review: () => void;
}) {
  return <div className="gd-panel activity-panel">
    <div className="gd-panel-head"><h2><ActivityIcon aria-hidden="true" /> Session timeline</h2>
      <span className="gd-status">{entries.length} {entries.length === 1 ? "event" : "events"}</span>
    </div>
    {pending && <div className="activity-pending">
      <ShieldCheck aria-hidden="true" /><strong>One action is waiting for approval</strong>
      <button className="gd-secondary" type="button" onClick={review}>Review action <ArrowRight aria-hidden="true" /></button>
    </div>}
    <ol className="gd-timeline">
      {[...entries].reverse().map(entry => {
        const Icon = eventIcons[entry.type];
        return <li key={entry.id} className="timeline-row">
          <span className="playbook-icon"><Icon aria-hidden="true" /></span>
          <p>{entry.text}</p>
          <time dateTime={entry.time}>{formatTime.format(new Date(entry.time))}</time>
        </li>;
      })}
    </ol>
    {!entries.length && <p className="gd-empty">Activity will appear here as you work through the session.</p>}
  </div>;
}
