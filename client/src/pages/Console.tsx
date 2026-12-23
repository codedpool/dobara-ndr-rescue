import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Logo, Wordmark } from "../components/brand";
import { PhoneIcon } from "../components/call";
import { PincodeCheck } from "../components/pincode";
import { Bubble, dayChip, SendIcon } from "../components/chat";
import { api, ApiError, type ConversationDetail, type ConversationSummary } from "../lib/api";
import { useLive, useThrottled } from "../lib/live";
import { Link } from "../lib/router";
import { ACTION, ago, callEnd, clock, day, eventText, label, LANGUAGE, OUTCOME, REASON, rupees, SLOT, SOURCE, STATUS, talkTime } from "../lib/words";
import { Backdrop } from "../scene/Backdrop";
import { Dog } from "../scene/cast";
import { BrandsPage } from "./Brands";
import { MetricsPage } from "./Metrics";

// ---- shell -----------------------------------------------------------------------

export function ConsoleApp({ path }: { path: string }) {
  const [me, setMe] = useState<string | null | undefined>(undefined);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    api<{ name: string }>("/api/console/me").then((r) => setMe(r.name), () => setMe(null));
  }, []);
  // re-render relative times once a minute
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  if (me === undefined) return <main className="login"><Backdrop night house /></main>;
  if (me === null) return <Login onIn={setMe} />;

  const onMetrics = path.startsWith("/console/metrics");
  const onBrands = path.startsWith("/console/brands");
  const selected = /^\/console\/c\/([0-9a-f-]{36})/i.exec(path)?.[1] ?? null;

  const logout = async () => {
    await api("/api/console/logout", { method: "POST" }).catch(() => undefined);
    setMe(null);
  };

  return (
    <div className="shell">
      <header className="topbar">
        <Link className="wordmark" href="/console"><Logo size={26} ground="transparent" /><span className="wm-text">Dobara</span></Link>
        <nav className="tabs" aria-label="Console">
          <Link className="tab" href="/console" aria-current={!onMetrics && !onBrands ? "page" : undefined}>Conversations</Link>
          <Link className="tab" href="/console/metrics" aria-current={onMetrics ? "page" : undefined}>Metrics</Link>
          <Link className="tab" href="/console/brands" aria-current={onBrands ? "page" : undefined}>Brands</Link>
        </nav>
        <div className="me">
          <span className="me-name" title={`Signed in as ${me}`}><span className="me-initial" aria-hidden="true">{me.slice(0, 1).toUpperCase()}</span>{me}</span>
          <button className="btn btn-onink" onClick={logout}>Sign out</button>
        </div>
      </header>
      {onMetrics ? <MetricsPage /> : onBrands ? <BrandsPage /> : <Desk me={me} selected={selected} tick={tick} />}
    </div>
  );
}

function Login({ onIn }: { onIn: (name: string) => void }) {
  const [name, setName] = useState(() => localStorage.getItem("ndr-desk-name") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ name: string }>("/api/console/login", { method: "POST", body: { name, password } });
      localStorage.setItem("ndr-desk-name", r.name);
      onIn(r.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <Backdrop night house />
      <Wordmark className="page-brand" />
      <form className="sheet login-sheet" onSubmit={submit}>
        <div className="sheet-band sheet-band-desk"><span>Desk copy</span><i className="barcode" aria-hidden="true" /></div>
        <div className="sheet-body">
          <div className="login-intro">
            <h1>Sign in to the desk</h1>
            <p>See the failed deliveries the agent is working on, and pick up the ones that need a person.</p>
          </div>
          <label className="field">
            <span>Your name, shown on everything you do</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={40} />
          </label>
          <label className="field">
            <span>Desk password</span>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-big" disabled={busy || !name.trim()}>{busy ? "Signing in…" : "Sign in"}</button>
        </div>
      </form>
    </main>
  );
}

// ---- desk: queue + detail ------------------------------------------------------------

interface Filters {
  status: string;
  reason: string;
  language: string;
  source: string;
  q: string;
}

/** Rows fetched at a time. "Show more" adds another page; the live refresh keeps whatever is loaded. */
const PAGE = 100;
const MAX_ROWS = 500;

const NO_FILTERS: Filters = { status: "", reason: "", language: "", source: "", q: "" };

/** Where a conversation sits in the queue: what, if anything, it needs from the desk. */
type Group = "mine" | "needs" | "talking" | "waiting" | "done";

const GROUPS: { key: Group; title: string; note: string }[] = [
  { key: "mine", title: "With you", note: "The agent stays quiet until you hand these back." },
  { key: "needs", title: "Needs a person", note: "The agent stopped and asked for help." },
  { key: "talking", title: "Agent is talking", note: "" },
  { key: "waiting", title: "Not messaged yet", note: "Held for quiet hours (9 pm to 7 am) or queued." },
  { key: "done", title: "Finished", note: "" },
];

/** Reasons are stored lower-case for the trail; shown on their own they start with a capital. */
const sentence = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : null);

const leaseLive = (c: Pick<ConversationSummary, "mode" | "leaseUntil">) =>
  c.mode === "human" && c.leaseUntil !== null && new Date(c.leaseUntil).getTime() > Date.now();

function groupOf(c: ConversationSummary, me: string): Group {
  if (leaseLive(c) && c.humanOwner === me) return "mine";
  const finished = c.status === "resolved" || c.status === "closed" || c.status === "opted_out";
  if (c.needsHuman && !finished) return "needs";
  if (c.status === "active" && !c.firstContactAt) return "waiting";
  if (c.status === "active") return "talking";
  return "done";
}

function Desk({ me, selected, tick }: { me: string; selected: string | null; tick: number }) {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [folded, setFolded] = useState<Set<Group>>(() => new Set());
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const [rows, setRows] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (filters.status) p.set("status", filters.status);
    if (filters.reason) p.set("reason", filters.reason);
    if (filters.language) p.set("language", filters.language);
    if (filters.source) p.set("source", filters.source);
    if (filters.q.trim()) p.set("q", filters.q.trim());
    p.set("limit", String(rows));
    return p.toString();
  }, [filters, rows]);
  const latest = useRef(query);
  latest.current = query;

  const load = useCallback(() => {
    api<{ items: ConversationSummary[]; hasMore: boolean }>(`/api/console/conversations?${query}`).then(
      (r) => {
        if (latest.current !== query) return; // the filters moved on while this was loading
        setItems(r.items);
        setHasMore(r.hasMore);
        setListError(null);
      },
      (e: unknown) => setListError(e instanceof Error ? e.message : "Could not load conversations"),
    );
  }, [query]);

  useEffect(load, [load]);
  // a safety net if the live stream drops
  useEffect(() => {
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const refetch = useThrottled(load, 400);
  const live = useLive("/api/console/events", "conversation", (e) => {
    refetch();
    if (e && typeof e === "object" && (e as { id?: string }).id === selected) setDetailVersion((v) => v + 1);
  });

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => {
    setRows(PAGE);
    setFilters((f) => ({ ...f, [k]: v }));
  };
  const narrowed = [filters.status, filters.reason, filters.language, filters.source].filter(Boolean).length;
  const filtered = narrowed > 0 || filters.q.trim() !== "";
  const toggle = (g: Group) => setFolded((s) => {
    const n = new Set(s);
    if (n.has(g)) n.delete(g); else n.add(g);
    return n;
  });

  return (
    <div className="desk" data-open={selected ? "true" : "false"}>
      <section className="queue" aria-label="Conversations">
        <div className="filters">
          <div className="search-row">
            <input className="input search" type="search" placeholder="Search name, AWB or brand" value={filters.q} onChange={(e) => set("q", e.target.value)} aria-label="Search by name, AWB or brand" />
            <button type="button" className="btn filter-toggle" aria-expanded={showFilters} aria-controls="queue-filters" onClick={() => setShowFilters((v) => !v)}>
              Filters{narrowed > 0 && <span className="count-badge">{narrowed}</span>}
            </button>
          </div>
          {showFilters && (
            <div className="filter-grid" id="queue-filters">
              <select className="select" value={filters.status} onChange={(e) => set("status", e.target.value)} aria-label="Status">
                <option value="">Any status</option>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select className="select" value={filters.reason} onChange={(e) => set("reason", e.target.value)} aria-label="Failure reason">
                <option value="">Any reason</option>
                {Object.entries(REASON).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select className="select" value={filters.language} onChange={(e) => set("language", e.target.value)} aria-label="Language">
                <option value="">Any language</option>
                {["en", "hi", "hinglish", "ta"].map((k) => <option key={k} value={k}>{label(LANGUAGE, k)}</option>)}
              </select>
              <select className="select" value={filters.source} onChange={(e) => set("source", e.target.value)} aria-label="Source">
                <option value="">All sources</option>
                {Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {filtered && <button type="button" className="btn btn-quiet" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>}
            </div>
          )}
          <p className="live-dot" data-on={live}>{live ? "Live: new messages appear as they arrive" : "Reconnecting to live updates…"}</p>
        </div>
        <QueueList items={items} error={listError} me={me} selected={selected} filtered={filtered} folded={folded} onToggle={toggle} onClear={() => setFilters(NO_FILTERS)} tick={tick}
          more={hasMore ? (rows < MAX_ROWS ? () => setRows((n) => Math.min(MAX_ROWS, n + PAGE)) : "full") : null} />
      </section>
      <section className="detail" aria-label="Conversation">
        {selected ? (
          <Detail key={selected} id={selected} me={me} version={detailVersion} />
        ) : (
          <DeskEmpty items={items} me={me} />
        )}
      </section>
    </div>
  );
}

function DeskEmpty({ items, me }: { items: ConversationSummary[] | null; me: string }) {
  const counts = new Map<Group, number>();
  for (const c of items ?? []) counts.set(groupOf(c, me), (counts.get(groupOf(c, me)) ?? 0) + 1);
  const n = (counts.get("needs") ?? 0) + (counts.get("mine") ?? 0);
  return (
    <div className="desk-empty">
      <div className="desk-empty-card">
        <svg viewBox="-62 -56 134 64" width="150" height="72" aria-hidden="true"><Dog asleep={n === 0} awake={n > 0} /></svg>
        <h2>{n === 0 ? "Nothing is waiting for you" : n === 1 ? "1 conversation needs you" : `${n} conversations need you`}</h2>
        <p>
          {n === 0
            ? "The agent is handling everything in the list. Open any conversation to read it, take over, or fix the shipment yourself."
            : `${n === 1 ? "It is" : "They are"} at the top of the list. Open ${n === 1 ? "it" : "one"} to read what happened, take over the chat, or fix the shipment yourself.`}
        </p>
      </div>
    </div>
  );
}

function QueueList(p: {
  items: ConversationSummary[] | null; error: string | null; me: string; selected: string | null; filtered: boolean;
  folded: Set<Group>; onToggle: (g: Group) => void; onClear: () => void; tick: number;
  /** Load the next page; "full" when the list is as long as it gets. */
  more: (() => void) | "full" | null;
}) {
  if (p.error) return <div className="empty"><p className="error">{p.error}</p></div>;
  if (!p.items) return <div className="empty"><p>Loading…</p></div>;
  if (!p.items.length) {
    return (
      <div className="empty">
        {p.filtered ? (
          <>
            <p>No conversations match.</p>
            <button className="btn" onClick={p.onClear}>Clear filters</button>
          </>
        ) : (
          <>
            <p>No conversations yet. New failed deliveries from the TMS appear here within a minute.</p>
            <Link className="btn" href="/try">Start a demo chat</Link>
          </>
        )}
      </div>
    );
  }

  const byGroup = new Map<Group, ConversationSummary[]>();
  for (const c of p.items) {
    const g = groupOf(c, p.me);
    byGroup.set(g, [...(byGroup.get(g) ?? []), c]);
  }

  return (
    <div className="queue-scroll">
      {GROUPS.filter((g) => byGroup.has(g.key)).map((g) => {
        const rows = byGroup.get(g.key)!;
        const open = !p.folded.has(g.key);
        return (
          <section key={g.key} className="qgroup" data-group={g.key} aria-label={g.title}>
            <h2 className="qgroup-head">
              <button type="button" aria-expanded={open} onClick={() => p.onToggle(g.key)}>
                <svg className="chev" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                <span>{g.title}</span>
                <span className="qgroup-n">{rows.length}</span>
              </button>
            </h2>
            {open && g.note && <p className="qgroup-note">{g.note}</p>}
            {open && (
              <ul className="queue-list">
                {rows.map((c) => <Row key={c.id} c={c} group={g.key} me={p.me} selected={p.selected === c.id} />)}
              </ul>
            )}
          </section>
        );
      })}
      {p.more === "full" ? <p className="queue-more">Showing the latest {MAX_ROWS}. Search or filter to find older ones.</p>
        : p.more && <p className="queue-more"><button type="button" className="btn" onClick={p.more}>Show more</button></p>}
    </div>
  );
}

function Row({ c, group, me, selected }: { c: ConversationSummary; group: Group; me: string; selected: boolean }) {
  const someoneElse = leaseLive(c) && c.humanOwner !== me ? c.humanOwner : null;
  const tone = group === "done" ? (c.outcome === "rto" ? "rto" : c.outcome && ["reattempt", "address_update", "prepaid"].includes(c.outcome) ? "rescued" : "closed") : group;
  const snippet = c.lastMessage
    ? `${c.lastMessage.role === "customer" ? "" : c.lastMessage.role === "human" ? "Ops: " : "Agent: "}${c.lastMessage.text}`
    : "No messages yet";
  return (
    <li className="queue-item">
      <Link href={`/console/c/${c.id}`} aria-current={selected ? "true" : undefined}>
        <span className="q-avatar" data-tone={tone} aria-hidden="true">{c.customerName.slice(0, 1).toUpperCase()}</span>
        <span className="q-main">
          <span className="q-line1">
            <span className="q-name">{c.customerName}</span>
            <span className="q-age">{ago(c.lastMessageAt ?? c.startedAt)}</span>
          </span>
          {group === "needs" && <span className="q-flag"><span className="marker">{sentence(c.needsHumanReason) ?? "Needs a person"}</span></span>}
          {someoneElse && <span className="q-flag q-owner">{someoneElse} is replying</span>}
          {group === "done" ? (
            <span className="q-outcome" data-tone={tone}>{c.outcome ? label(OUTCOME, c.outcome) : label(STATUS, c.status)}</span>
          ) : (
            <span className="q-snippet" data-from={c.lastMessage?.role ?? "none"}>{snippet}</span>
          )}
          <span className="q-meta">
            <span>{label(REASON, c.reason)}</span>
            <span>{c.awb}</span>
            {c.language && <span>{label(LANGUAGE, c.language)}</span>}
            {group === "waiting" && c.slaBreached && <span className="q-late">Over 30 min</span>}
          </span>
        </span>
      </Link>
    </li>
  );
}

// ---- one conversation -------------------------------------------------------------------

const STAGE: Record<string, string> = {
  collecting: "Asking what to change",
  confirming: "Waiting for a yes",
  done: "Done",
  closed: "Closed",
  opted_out: "Opted out",
  handed_off: "Handed to ops",
};

function Detail({ id, me, version }: { id: string; me: string; version: number }) {
  const [d, setD] = useState<ConversationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [pane, setPane] = useState<"chat" | "shipment">("chat"); // narrow screens show one at a time

  const load = useCallback(() => {
    api<ConversationDetail>(`/api/console/conversations/${id}`).then(
      (r) => {
        setD(r);
        setError(null);
      },
      (e: unknown) => setError(e instanceof ApiError && e.status === 404 ? "This conversation does not exist." : e instanceof Error ? e.message : "Could not load"),
    );
  }, [id]);
  useEffect(load, [load, version]);

  // good news clears itself; a refusal stays until the next action
  useEffect(() => {
    if (!flash?.ok) return;
    const t = setTimeout(() => setFlash(null), 6000);
    return () => clearTimeout(t);
  }, [flash]);

  const run = async (what: () => Promise<unknown>, done?: string) => {
    setFlash(null);
    try {
      const r = (await what()) as { ok?: boolean; reason?: string | null } | undefined;
      if (r && r.ok === false) setFlash({ ok: false, text: r.reason ?? "The TMS did not accept that" });
      else if (done) setFlash({ ok: true, text: done });
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : "That did not work" });
    }
    load();
  };

  if (error) return <div className="empty"><p className="error">{error}</p><Link className="btn" href="/console">Back to the list</Link></div>;
  if (!d) return <div className="empty"><p>Loading…</p></div>;

  const c = d.conversation;
  const live = leaseLive(c);
  const mine = live && c.humanOwner === me;
  const someoneElse = live && c.humanOwner !== me;
  const closed = c.status === "opted_out";
  const first = c.customerName.split(" ")[0] ?? c.customerName;
  const post = (p: string, body?: unknown) => api(`/api/console/conversations/${id}/${p}`, { method: "POST", body });
  const takeover = () => run(() => post("takeover"), "You have the conversation. The agent will stay quiet.");

  const openChat = async () => {
    const tab = window.open("", "_blank");
    try {
      const r = await api<{ path: string }>(`/api/console/conversations/${id}/chat-link`, { method: "POST" });
      if (tab) tab.location.href = r.path;
      else window.location.href = r.path;
    } catch (e) {
      tab?.close();
      setFlash({ ok: false, text: e instanceof Error ? e.message : "Could not open the chat" });
    }
  };

  const ringing = d.calls.find((k) => k.status === "ringing" || k.status === "in_progress");
  const who = ringing?.status === "in_progress" ? `The agent is on the phone with ${first}` : mine ? "You are replying. The agent is paused." : someoneElse ? `${c.humanOwner} is replying` : closed ? "Opted out. Nobody can message them." : c.status === "active" ? "The agent is replying" : label(STATUS, c.status);

  return (
    <div className="detail-body" data-pane={pane}>
      <div className="pane-tabs segmented" role="group" aria-label="Show">
        <button type="button" aria-pressed={pane === "chat"} onClick={() => setPane("chat")}>Conversation</button>
        <button type="button" aria-pressed={pane === "shipment"} onClick={() => setPane("shipment")}>Shipment</button>
      </div>
      <div className="transcript">
        <header className="desk-head">
          <Link className="btn btn-quiet desk-back" href="/console" aria-label="Back to the list">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </Link>
          <span className="q-avatar" data-tone={mine ? "mine" : c.needsHuman ? "needs" : "talking"} aria-hidden="true">{c.customerName.slice(0, 1).toUpperCase()}</span>
          <div className="desk-head-text">
            <h1>{c.customerName}</h1>
            <p data-mode={mine ? "mine" : someoneElse ? "other" : "bot"}>{who}</p>
          </div>
          <div className="actions">
            {ringing ? <span className="calling" role="status"><PhoneIcon size={14} />{ringing.status === "ringing" ? "Ringing…" : "On the call"}</span>
              : d.canCall && !someoneElse && <button className="btn btn-quiet" onClick={() => run(() => post("call"), `Calling ${first}. The agent does the talking; the words appear here.`)} title={`The agent rings ${first} and settles it by voice`}><PhoneIcon size={14} /> Have the agent call</button>}
            <button className="btn btn-quiet" onClick={openChat} title="Opens the customer's view in a new tab (logged)">Customer view</button>
            {mine && <button className="btn" onClick={() => run(() => post("release"), "Handed back to the agent")}>Hand back to agent</button>}
          </div>
        </header>
        <div className="messages" aria-live="polite">
          <Messages d={d} first={first} />
          {!d.messages.length && (
            <p className="wa-note">Nothing sent yet.{c.reminderDueAt ? ` The first message goes out ${day(c.reminderDueAt)}, ${clock(c.reminderDueAt)}.` : ""}</p>
          )}
          {c.dialogue.pending && c.status === "active" && !mine && (
            <p className="pending-note">Waiting for {first} to say yes to {describePending(c.dialogue.pending)}.</p>
          )}
        </div>

        {flash && <p className={flash.ok ? "desk-flash ok" : "desk-flash bad"} role="status">{flash.text}</p>}
        {mine && !closed ? (
          <Composer onSend={(text) => run(() => post("messages", { text }))} />
        ) : (
          <div className="takeover-bar">
            <p>
              {closed ? "The customer opted out. Nobody can message them about this shipment."
                : someoneElse ? `${c.humanOwner} has this conversation. You can read along.`
                : c.status === "active" ? `The agent is talking to ${first}. Take over to reply yourself; the agent pauses while you have it.`
                : "This conversation is finished. Take over if the customer needs something more."}
            </p>
            {!closed && !someoneElse && <button className="btn btn-primary" onClick={takeover}>Take over</button>}
          </div>
        )}
      </div>

      <aside className="side" aria-label="Shipment and history">
        <Docket d={d} phone={phone} onReveal={() => api<{ phone: string }>(`/api/console/conversations/${id}/contact`).then((r) => setPhone(r.phone), () => undefined)} />

        <section className="section">
          <h2>Fix it yourself</h2>
          {mine ? (
            <ActionForm conversationId={id} onAction={(a) => run(() => post("actions", a), "Saved in the TMS")} onResolve={(b) => run(() => post("resolve", b), "Marked done")} />
          ) : (
            <p className="hint">Take over first. Changes go to the TMS through the same checks the agent uses: no Sundays, the pincode must be serviceable, nothing after a return is confirmed.</p>
          )}
        </section>

        <section className="section">
          <h2>Written to the TMS</h2>
          {d.writes.length ? (
            <ul className="receipts">
              {d.writes.map((w) => (
                <li key={w.id} data-status={w.status}>
                  <WriteGlyph status={w.status} />
                  <div>
                    <p className="r-what">{label(ACTION, w.action)}{describePayload(w.action, w.payload) && <span>{describePayload(w.action, w.payload)}</span>}</p>
                    <p className="r-how">{writeStatus(w.status)}, {w.attempts === 1 ? "first try" : `${w.attempts} tries`}, {clock(w.updatedAt)}</p>
                    {w.error && <p className="r-err">{w.error}</p>}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">Nothing written yet.</p>
          )}
        </section>

        {d.calls.length > 0 && (
          <section className="section">
            <h2>Voice calls</h2>
            <ul className="receipts">{d.calls.map((k) => <CallRow key={k.id} k={k} />)}</ul>
          </section>
        )}

        <section className="section">
          <h2>What happened</h2>
          <ol className="trail">
            {d.timeline.map((t) => (
              <li key={t.id} data-kind={kindOf(t.type)}>
                <span className="t">{clock(t.at)}</span>
                <span className="e">{eventText(t.type, t.detail)}</span>
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}

const CALL_STATUS: Record<string, string> = { ringing: "Ringing now", in_progress: "On the call now", completed: "Answered", missed: "Not answered", declined: "Declined", failed: "The line failed" };

function CallRow({ k }: { k: ConversationDetail["calls"][number] }) {
  const talked = k.answeredAt && k.endedAt ? (Date.parse(k.endedAt) - Date.parse(k.answeredAt)) / 1000 : null;
  const by = k.trigger === "ops" ? `Asked for by ${k.requestedBy ?? "ops"}` : k.trigger === "customer" ? "The customer asked for it" : "After no reply to the reminder";
  return (
    <li data-status={k.status === "completed" ? "applied" : k.status === "ringing" || k.status === "in_progress" ? "pending" : "rejected"}>
      <span className="r-glyph"><PhoneIcon size={16} /></span>
      <div>
        <p className="r-what">{CALL_STATUS[k.status] ?? k.status}{talked !== null && <span>{talkTime(talked)}</span>}</p>
        <p className="r-how">{by}, {clock(k.at)}{k.endReason && k.status === "completed" ? `. Ended: ${callEnd(k.endReason)}` : ""}{k.costInr > 0 ? `. Cost ${rupees(k.costInr, 2)}` : ""}</p>
      </div>
    </li>
  );
}

/** The transcript, in the customer chat's own look: their words on yellow at the left, ours on the right. */
function Messages({ d, first }: { d: ConversationDetail; first: string }) {
  let lastDay = "";
  let lastSide = "";
  return (
    <>
      {d.messages.map((m) => {
        const chip = dayChip(m.at);
        const showDay = chip !== lastDay;
        lastDay = chip;
        if (m.role === "system") {
          lastSide = "";
          return (
            <Fragment key={m.id}>
              {showDay && <p className="wa-day">{chip}</p>}
              <p className="wa-note">{m.text}</p>
            </Fragment>
          );
        }
        const side = m.role === "customer" ? "in" : "out";
        const tail = showDay || side !== lastSide;
        lastSide = side;
        const who = m.role === "customer" ? (tail ? first : undefined) : m.role === "human" ? String(m.meta.agent ?? "Ops") : tail ? "Agent" : undefined;
        return (
          <Fragment key={m.id}>
            {showDay && <p className="wa-day">{chip}</p>}
            <Bubble side={side} tail={tail} who={who} text={m.text} at={m.at} tone={m.role} spoken={m.meta.channel === "voice"} />
          </Fragment>
        );
      })}
    </>
  );
}

/** The shipment as the courier's waybill: boxed fields, the AWB with its barcode, and the outcome stamped across it. */
function Docket({ d, phone, onReveal }: { d: ConversationDetail; phone: string | null; onReveal: () => void }) {
  const c = d.conversation;
  const stamp = stampFor(d);
  return (
    <section className="docket" aria-label="Shipment">
      <div className="docket-top">
        <div>
          <p className="box-label">Air waybill</p>
          <p className="docket-awb">{c.awb}</p>
        </div>
        <span className="docket-bar" aria-hidden="true" />
      </div>
      {c.needsHuman && <p className="docket-flag"><span className="marker">{sentence(c.needsHumanReason) ?? "Needs a person"}</span></p>}
      <dl className="docket-grid">
        <Box label="Brand">{c.brand}</Box>
        <Box label="Cash to collect"><span className="docket-cod">{rupees(c.codAmount)}</span></Box>
        <Box label="Consignee" wide>{c.customerName}</Box>
        <Box label="Address on file" wide>{c.addressOnFile.line1}, {c.addressOnFile.city} {c.addressOnFile.pincode}<PincodeCheck conversationId={c.id} pincode={c.addressOnFile.pincode} /></Box>
        <Box label="Phone" wide>
          {phone ?? c.phone}
          {!phone && <button type="button" className="link-btn" onClick={onReveal}>Show number (logged)</button>}
        </Box>
        <Box label={`Attempt ${c.attemptNo} failed`} wide>
          {label(REASON, c.reason)}
          {c.remark && <span className="docket-remark">“{c.remark}”</span>}
        </Box>
        <Box label="Language">{label(LANGUAGE, c.language, "Not yet known")}{c.preferredLanguage && c.preferredLanguage !== c.language ? <span className="hint"> TMS says {label(LANGUAGE, c.preferredLanguage)}</span> : null}</Box>
        <Box label="Came from">{label(SOURCE, c.source)}</Box>
        <Box label="Agent step" wide>{STAGE[c.dialogue.stage] ?? c.dialogue.stage}{c.dialogue.pending ? `: ${describePending(c.dialogue.pending)}` : ""}</Box>
      </dl>
      {stamp && (
        <p className="stamp" data-tone={stamp.tone} aria-label={`Outcome: ${stamp.text}${stamp.detail ? `, ${stamp.detail}` : ""}`}>
          <span>{stamp.text}</span>
          {stamp.detail && <small>{stamp.detail}</small>}
        </p>
      )}
    </section>
  );
}

function Box({ label: text, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="box" data-wide={wide || undefined}>
      <dt className="box-label">{text}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function stampFor(d: ConversationDetail): { text: string; detail: string; tone: "rescued" | "rto" | "plain" } | null {
  const c = d.conversation;
  if (c.status === "active" || c.status === "handed_off") return null;
  const applied = [...d.writes].reverse().find((w) => w.status === "applied");
  const detail = applied ? describePayload(applied.action, applied.payload) : c.resolvedAt ? day(c.resolvedAt) : "";
  if (c.outcome === "rto") return { text: "Returning to seller", detail: "", tone: "rto" };
  if (c.outcome && ["reattempt", "address_update", "prepaid"].includes(c.outcome)) return { text: label(OUTCOME, c.outcome), detail, tone: "rescued" };
  return { text: c.outcome ? label(OUTCOME, c.outcome) : label(STATUS, c.status), detail: "", tone: "plain" };
}

function WriteGlyph({ status }: { status: string }) {
  const path = status === "applied" ? "M4 8.5 7 11.5 12.5 5" : status === "rejected" ? "M5 5l6 6M11 5l-6 6" : "M8 4.5V8l2.2 1.6";
  return (
    <svg className="r-glyph" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="currentColor" opacity="0.14" />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const kindOf = (type: string) =>
  type === "tms_write_applied" || type === "tms_write_reconciled" ? "ok"
  : type === "tms_write_rejected" || type === "tms_write_blocked" || type === "opted_out" || type === "handed_to_ops" ? "bad"
  : type.startsWith("human_") || type === "phone_revealed" || type === "chat_link_issued" ? "ops"
  : "plain";

const writeStatus = (s: string) => ({ applied: "Applied", rejected: "Refused", pending: "Sending", unknown: "Checking" })[s] ?? s;

const ymdText = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};

function describePending(p: Record<string, unknown>): string {
  if (p.kind === "reattempt") return `a re-attempt on ${ymdText(String(p.date))}, ${label(SLOT, String(p.slot)).toLowerCase()}`;
  if (p.kind === "address") return `the address ${String(p.line1)}, ${String(p.pincode)}`;
  if (p.kind === "prepaid") return "switching to prepaid";
  return String(p.kind ?? "a change");
}

function describePayload(action: string, p: Record<string, unknown>): string {
  if (action === "reattempt") return `${ymdText(String(p.date))}, ${label(SLOT, String(p.slot)).toLowerCase()}`;
  if (action === "address") return [p.line1, p.landmark, p.pincode].filter(Boolean).map(String).join(", ");
  if (action === "rto") return String(p.reason ?? "");
  return "";
}

function Composer({ onSend }: { onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    await onSend(text.trim());
    setText("");
    setBusy(false);
  };
  return (
    <form className="wa-compose desk-compose" onSubmit={send}>
      <textarea
        className="wa-input" rows={1} value={text} maxLength={2000} placeholder="Write to the customer. No refunds, discounts or free delivery."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(e); } }}
        aria-label="Message to the customer"
      />
      <button className="wa-send" disabled={busy || !text.trim()} aria-label="Send">
        <SendIcon />
      </button>
    </form>
  );
}

type Act = "reattempt" | "address" | "prepaid" | "rto" | "done";

function tomorrowIst(): string {
  const t = new Date(Date.now() + 5.5 * 3600_000 + 86_400_000);
  if (t.getUTCDay() === 0) t.setUTCDate(t.getUTCDate() + 1); // no Sunday deliveries
  return t.toISOString().slice(0, 10);
}

function ActionForm({ conversationId, onAction, onResolve }: { conversationId: string; onAction: (a: Record<string, unknown>) => Promise<void>; onResolve: (b: { status: string; note: string }) => Promise<void> }) {
  const [act, setAct] = useState<Act>("reattempt");
  const [date, setDate] = useState(tomorrowIst);
  const [slot, setSlot] = useState("morning");
  const [line1, setLine1] = useState("");
  const [landmark, setLandmark] = useState("");
  const [pincode, setPincode] = useState("");
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("resolved");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (act === "reattempt") await onAction({ action: "reattempt", date, slot });
    else if (act === "address") await onAction({ action: "address", line1, landmark, pincode });
    else if (act === "prepaid") await onAction({ action: "prepaid" });
    else if (act === "rto") await onAction({ action: "rto", reason });
    else await onResolve({ status, note });
    setBusy(false);
  };

  const choices: [Act, string][] = [["reattempt", "Re-attempt"], ["address", "Address"], ["prepaid", "Prepaid"], ["rto", "Return"], ["done", "Close"]];
  const submitText = { reattempt: "Book re-attempt", address: "Save address", prepaid: "Switch to prepaid", rto: "Return to seller", done: "Mark done" }[act];

  return (
    <form className="form-grid" onSubmit={submit}>
      <div className="segmented" role="group" aria-label="What to do">
        {choices.map(([k, v]) => <button type="button" key={k} aria-pressed={act === k} onClick={() => setAct(k)}>{v}</button>)}
      </div>
      {act === "reattempt" && (
        <div className="two">
          <label className="field"><span>Date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label className="field"><span>Time of day</span>
            <select className="select" value={slot} onChange={(e) => setSlot(e.target.value)}>
              {Object.entries(SLOT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
      )}
      {act === "address" && (
        <>
          <label className="field"><span>House, building and street</span><input className="input" value={line1} onChange={(e) => setLine1(e.target.value)} required maxLength={200} /></label>
          <div className="two">
            <label className="field"><span>Landmark</span><input className="input" value={landmark} onChange={(e) => setLandmark(e.target.value)} required maxLength={200} /></label>
            <label className="field"><span>Pincode</span><input className="input" value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" required pattern="[1-9][0-9]{5}" title="6 digits" /></label>
          </div>
          {pincode.length === 6 ? <PincodeCheck conversationId={conversationId} pincode={pincode} /> : <p className="hint">The pincode is checked with the TMS as you type it, and again when you save.</p>}
        </>
      )}
      {act === "prepaid" && <p className="hint">The TMS sends the customer a payment link. Do this only when the customer has agreed.</p>}
      {act === "rto" && (
        <>
          <label className="field"><span>Why it goes back</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Customer refused: did not order" /></label>
          <p className="hint">A return cannot be undone, and no later re-attempt will be sent.</p>
        </>
      )}
      {act === "done" && (
        <>
          <div className="two">
            <label className="field"><span>Mark as</span>
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed, nothing to do</option>
              </select>
            </label>
          </div>
          <label className="field"><span>Note for the trail</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
        </>
      )}
      <button className={act === "rto" ? "btn btn-danger" : "btn btn-primary"} disabled={busy}>{busy ? "Saving…" : submitText}</button>
    </form>
  );
}
