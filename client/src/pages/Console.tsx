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
import { ReasonPicture } from "../scene/Vignettes";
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

  if (me === undefined) return <main className="login"><Backdrop scene="chat" /></main>;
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
        <Link className="wordmark" href="/console" aria-label="Dobara, conversations"><Logo size={28} /><span className="wm-text">Dobara</span></Link>
        <nav className="tabs" aria-label="Console">
          <Link className="tab" href="/console" aria-current={!onMetrics && !onBrands ? "page" : undefined}>Conversations</Link>
          <Link className="tab" href="/console/metrics" aria-current={onMetrics ? "page" : undefined}>Metrics</Link>
          <Link className="tab" href="/console/brands" aria-current={onBrands ? "page" : undefined}>Brands</Link>
        </nav>
        <div className="me">
          <span className="me-name" title={`Signed in as ${me}`}>{me}</span>
          <button className="btn btn-onink" onClick={logout} title="Sign out">
            <svg className="out-icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M8 3H4v14h4M9 10h8M14 6.500 17.500 10 14 13.500" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span className="out-text">Sign out</span>
          </button>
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
      <Backdrop scene="chat" />
      <Wordmark className="page-brand" />
      <form className="sheet login-sheet" onSubmit={submit}>
        <div className="sheet-band sheet-band-desk"><span>For the ops team</span><i className="barcode" aria-hidden="true" /></div>
        <div className="sheet-body">
          <h1>Sign in to the desk</h1>
          <label className="field">
            <span>Your name, shown on everything you do</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={40} />
          </label>
          <label className="field">
            <span>Desk password</span>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          <p className="hint">Trying the demo? Use any name and the password <strong>Dobara@123</strong>.</p>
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
type Group = "mine" | "needs" | "other" | "talking" | "waiting" | "done";

const GROUPS: { key: Group; title: string; note: string }[] = [
  { key: "mine", title: "With you", note: "" },
  { key: "needs", title: "Needs a person", note: "" },
  { key: "other", title: "With a colleague", note: "" },
  { key: "talking", title: "Agent is talking", note: "" },
  { key: "waiting", title: "Not messaged yet", note: "Held for quiet hours (9 pm to 7 am) or queued." },
  { key: "done", title: "Finished", note: "" },
];

/** Reasons are stored lower-case for the trail; shown on their own they start with a capital. */
const sentence = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : null);

const leaseLive = (c: Pick<ConversationSummary, "mode" | "leaseUntil">) =>
  c.mode === "human" && c.leaseUntil !== null && new Date(c.leaseUntil).getTime() > Date.now();

/**
 * Unsolved, and nobody has it. A hand-off that somebody took over and then left (the hold on it runs out) counts too:
 * it is not finished until the delivery is fixed or a person marks it done.
 */
const needsPerson = (c: Pick<ConversationSummary, "mode" | "leaseUntil" | "status" | "needsHuman">) =>
  !leaseLive(c) && (c.status === "handed_off" || c.status === "no_reply" || (c.status === "active" && c.needsHuman));

function groupOf(c: ConversationSummary, me: string): Group {
  if (leaseLive(c)) return c.humanOwner === me ? "mine" : "other";
  if (needsPerson(c)) return "needs";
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
  // a safety net if the live stream drops; a tab nobody is looking at waits until they come back
  useEffect(() => {
    const visible = () => { if (!document.hidden) load(); };
    const t = setInterval(visible, 30_000);
    document.addEventListener("visibilitychange", visible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", visible); };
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
            <input className="input search" type="search" placeholder="Name, AWB or brand" value={filters.q} onChange={(e) => set("q", e.target.value)} aria-label="Search by name, AWB or brand" />
            <button type="button" className="btn btn-quiet filter-toggle" aria-expanded={showFilters} aria-controls="queue-filters" onClick={() => setShowFilters((v) => !v)}>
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
          {!live && <p className="live-off">Reconnecting to live updates…</p>}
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
      <Backdrop scene={n === 0 ? "quiet" : "waiting"} />
      <h2>{!items ? "" : n === 0 ? "Nothing is waiting for you." : n === 1 ? "1 customer is waiting for you." : `${n} customers are waiting for you.`}</h2>
      {items && <p>{n === 0 ? "The agent is handling everything. Open any conversation to read along." : `${n === 1 ? "It is" : "They are"} at the top of the list.`}</p>}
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
  const snippet = c.lastMessage ? `${c.lastMessage.role === "customer" ? "" : c.lastMessage.role === "human" ? "Ops: " : "Agent: "}${c.lastMessage.text}` : "No messages yet";
  const line = someoneElse ? `${someoneElse} is replying`
    : group === "needs" ? sentence(c.needsHumanReason) ?? "Needs a person"
    : group === "done" ? (c.outcome ? label(OUTCOME, c.outcome) : label(STATUS, c.status))
    : group === "waiting" ? `${label(REASON, c.reason)}${c.slaBreached ? ", over 30 min" : ""}` : snippet;
  return (
    <li className="queue-item">
      <Link href={`/console/c/${c.id}`} aria-current={selected ? "true" : undefined} title={`${c.awb}, ${c.brand}. ${label(REASON, c.reason)}`}>
        <ReasonPicture reason={c.reason} />
        <span className="q-name">{c.customerName}</span>
        <span className="q-age">{ago(c.lastMessageAt ?? c.startedAt)}</span>
        <span className="q-line" data-tone={tone} data-from={c.lastMessage?.role ?? "none"}>{line}</span>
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
  const who = ringing?.status === "in_progress" ? `The agent is on the phone with ${first}` : mine ? "You are replying. The agent is paused." : someoneElse ? `${c.humanOwner} is replying` : closed ? "Opted out. Nobody can message them." : needsPerson(c) ? "Waiting for a person" : c.status === "active" ? "The agent is replying" : label(STATUS, c.status);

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
          <div className="desk-head-text">
            <h1>{c.customerName}</h1>
            <p data-mode={mine ? "mine" : someoneElse ? "other" : "bot"}>{who}</p>
          </div>
          <div className="actions">
            {ringing ? <span className="calling" role="status"><PhoneIcon size={14} />{ringing.status === "ringing" ? "Ringing…" : "On the call"}</span>
              : d.canCall && !someoneElse && <button className="btn btn-quiet" onClick={() => run(() => post("call"), `Calling ${first}. The agent does the talking; the words appear here.`)} title={`The agent rings ${first} and settles it by voice`}>Have the agent call</button>}
            <button className="btn btn-quiet" onClick={openChat} title="Opens the customer's view in a new tab (logged)">Customer view</button>
            {mine && <button className="btn" onClick={() => run(() => post("release"), "Handed back to the agent")}>Hand back</button>}
          </div>
        </header>
        <div className="messages" aria-live="polite">
          <Messages d={d} />
          {!d.messages.length && (
            <p className="wa-note">Nothing sent yet.{c.reminderDueAt ? ` The first message goes out ${day(c.reminderDueAt)}, ${clock(c.reminderDueAt)}.` : ""}</p>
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
                : c.status === "active" ? `Take over to reply or change the shipment. The agent pauses while you have it.`
                : needsPerson(c) ? `${first} is waiting for a person. Take over to reply.`
                : "Finished. Take over if the customer needs something more."}
            </p>
            {!closed && !someoneElse && <button className="btn btn-primary" onClick={takeover}>Take over</button>}
          </div>
        )}
      </div>

      <aside className="side" aria-label="Shipment and history">
        <Docket d={d} phone={phone} onReveal={() => api<{ phone: string }>(`/api/console/conversations/${id}/contact`).then((r) => setPhone(r.phone), () => undefined)} />

        {c.dialogue.held && c.dialogue.pending && !someoneElse && (
          <section className="section">
            <h2>Approve this booking</h2>
            <p className="hint">{first} said yes to {describePending(c.dialogue.pending)}. Nothing is booked yet.</p>
            <button className="btn btn-primary" onClick={() => run(() => post("approve"), `Booked. ${first} has been told.`)}>Approve and book</button>
          </section>
        )}

        {mine && (
          <section className="section">
            <h2>Change the shipment</h2>
            <ActionForm conversationId={id} onAction={(a) => run(() => post("actions", a), "Saved in the TMS")} onResolve={(b) => run(() => post("resolve", b), "Marked done")} />
          </section>
        )}

        {(d.writes.length > 0 || d.calls.length > 0) && (
          <section className="section">
            <h2>Done so far</h2>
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
              {d.calls.map((k) => <CallRow key={k.id} k={k} />)}
            </ul>
          </section>
        )}

        <details className="section more">
          <summary>Everything that happened<span>{d.timeline.length}</span></summary>
          <ol className="trail">
            {d.timeline.map((t) => (
              <li key={t.id} data-kind={kindOf(t.type)}>
                <span className="t">{clock(t.at)}</span>
                <span className="e">{eventText(t.type, t.detail)}</span>
              </li>
            ))}
          </ol>
        </details>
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

/** The transcript: their words on yellow at the left, ours on the right. */
function Messages({ d }: { d: ConversationDetail }) {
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
        const who = m.role === "human" ? String(m.meta.agent ?? "Ops") : undefined;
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

/** The waybill: how it stands, then what a person needs to act on it. The rest is one click away. */
function Docket({ d, phone, onReveal }: { d: ConversationDetail; phone: string | null; onReveal: () => void }) {
  const c = d.conversation;
  const needs = needsPerson(c);
  const stamp = needs ? null : stampFor(d);
  return (
    <section className="docket" aria-label="Shipment">
      <header className="docket-top"><h2>{c.awb}</h2><i className="barcode" aria-hidden="true" /></header>
      <div className="docket-state">
        {stamp ? (
          <p className="stamp" data-tone={stamp.tone}><span>{stamp.text}</span>{stamp.detail && <small>{stamp.detail}</small>}</p>
        ) : (
          <p>{needs ? <span className="marker">{sentence(c.needsHumanReason) ?? "Needs a person"}</span> : STAGE[c.dialogue.stage] ?? "Open"}{!needs && c.dialogue.pending && <small>{describePending(c.dialogue.pending)}</small>}</p>
        )}
      </div>
      <dl className="facts">
        <Fact label="Why it failed" wide><ReasonPicture reason={c.reason} />{label(REASON, c.reason)}{c.remark && <small>“{c.remark}”</small>}</Fact>
        <Fact label="Address" wide>{c.addressOnFile.line1}, {c.addressOnFile.city} {c.addressOnFile.pincode}<PincodeCheck conversationId={c.id} pincode={c.addressOnFile.pincode} /></Fact>
        <Fact label="Cash to collect"><b>{rupees(c.codAmount)}</b></Fact>
        <Fact label="Phone">{phone ?? c.phone}{!phone && <button type="button" className="link-btn" onClick={onReveal} title="Showing the number is logged">Show</button>}</Fact>
      </dl>
      <details className="more">
        <summary>More about this shipment</summary>
        <dl className="facts">
          <Fact label="Brand">{c.brand}</Fact>
          <Fact label="Failed attempts">{c.attemptNo}</Fact>
          <Fact label="Language">{label(LANGUAGE, c.language, "Not yet known")}{c.preferredLanguage && c.preferredLanguage !== c.language ? <small>TMS says {label(LANGUAGE, c.preferredLanguage)}</small> : null}</Fact>
          <Fact label="Came from">{label(SOURCE, c.source)}</Fact>
          <Fact label="Agent step" wide>{STAGE[c.dialogue.stage] ?? c.dialogue.stage}</Fact>
        </dl>
      </details>
    </section>
  );
}

const Fact = ({ label: text, wide, children }: { label: string; wide?: boolean; children: ReactNode }) => <div data-wide={wide || undefined}><dt>{text}</dt><dd>{children}</dd></div>;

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

const writeStatus = (s: string) => ({ applied: "Confirmed by the TMS", rejected: "Refused", pending: "Sending", unknown: "Checking" })[s] ?? s;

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
