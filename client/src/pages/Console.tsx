import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError, type ConversationDetail, type ConversationSummary } from "../lib/api";
import { useLive, useThrottled } from "../lib/live";
import { Link } from "../lib/router";
import { ACTION, ago, clock, day, eventText, label, LANGUAGE, OUTCOME, REASON, rupees, SLOT, SOURCE, STATUS } from "../lib/words";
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

  if (me === undefined) return null;
  if (me === null) return <Login onIn={setMe} />;

  const onMetrics = path.startsWith("/console/metrics");
  const selected = /^\/console\/c\/([0-9a-f-]{36})/i.exec(path)?.[1] ?? null;

  const logout = async () => {
    await api("/api/console/logout", { method: "POST" }).catch(() => undefined);
    setMe(null);
  };

  return (
    <div className="shell">
      <header className="topbar">
        <Link className="wordmark" href="/console">NDR desk</Link>
        <nav className="tabs" aria-label="Console">
          <Link className="tab" href="/console" aria-current={!onMetrics ? "page" : undefined}>Conversations</Link>
          <Link className="tab" href="/console/metrics" aria-current={onMetrics ? "page" : undefined}>Metrics</Link>
        </nav>
        <div className="me">
          <span>Signed in as {me}</span>
          <button className="btn btn-quiet" onClick={logout}>Sign out</button>
        </div>
      </header>
      {onMetrics ? <MetricsPage /> : <Desk me={me} selected={selected} tick={tick} />}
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
      <form onSubmit={submit}>
        <h1>NDR desk</h1>
        <p className="hint">Failed deliveries the agent is working on, and the ones that need you.</p>
        <label className="field">
          <span>Your name (shown on everything you do)</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={40} />
        </label>
        <label className="field">
          <span>Desk password</span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={busy || !name.trim()}>{busy ? "Signing in…" : "Sign in"}</button>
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
  needsHuman: boolean;
  q: string;
}

const NO_FILTERS: Filters = { status: "", reason: "", language: "", source: "", needsHuman: false, q: "" };

function Desk({ me, selected, tick }: { me: string; selected: string | null; tick: number }) {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (filters.status) p.set("status", filters.status);
    if (filters.reason) p.set("reason", filters.reason);
    if (filters.language) p.set("language", filters.language);
    if (filters.source) p.set("source", filters.source);
    if (filters.needsHuman) p.set("needsHuman", "true");
    if (filters.q.trim()) p.set("q", filters.q.trim());
    p.set("limit", "200");
    return p.toString();
  }, [filters]);

  const load = useCallback(() => {
    api<{ items: ConversationSummary[] }>(`/api/console/conversations?${query}`).then(
      (r) => {
        setItems(r.items);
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

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  return (
    <div className="desk" data-open={selected ? "true" : "false"}>
      <section className="queue" aria-label="Conversations">
        <div className="filters">
          <input className="input" type="search" placeholder="Search by AWB" value={filters.q} onChange={(e) => set("q", e.target.value)} aria-label="Search by AWB" />
          <div className="row">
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
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <label className="check">
              <input type="checkbox" checked={filters.needsHuman} onChange={(e) => set("needsHuman", e.target.checked)} />
              Needs a person
            </label>
            <span className="live-dot" data-on={live} style={{ marginLeft: "auto" }}>{live ? "Live" : "Reconnecting"}</span>
          </div>
        </div>
        <QueueList items={items} error={listError} selected={selected} filtered={filtered} onClear={() => setFilters(NO_FILTERS)} tick={tick} />
      </section>
      <section className="detail" aria-label="Conversation">
        {selected ? (
          <Detail key={selected} id={selected} me={me} version={detailVersion} />
        ) : (
          <div className="empty">
            <p>Pick a conversation to read it, take over, or fix the shipment yourself.</p>
            <p>Marked rows need a person, or waited more than 30 minutes for a first message.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function QueueList(p: { items: ConversationSummary[] | null; error: string | null; selected: string | null; filtered: boolean; onClear: () => void; tick: number }) {
  if (p.error) return <div className="empty"><p className="error">{p.error}</p></div>;
  if (!p.items) return <div className="empty"><p>Loading…</p></div>;
  if (!p.items.length) {
    return (
      <div className="empty">
        {p.filtered ? (
          <>
            <p>No conversations match these filters.</p>
            <button className="btn" onClick={p.onClear}>Clear filters</button>
          </>
        ) : (
          <>
            <p>No conversations yet. New failed deliveries from the TMS appear here within a minute.</p>
            <Link className="btn" href="/">Start a demo chat</Link>
          </>
        )}
      </div>
    );
  }
  return (
    <ul className="queue-list">
      {p.items.map((c) => {
        const flagged = c.needsHuman || (c.slaBreached && !c.firstContactAt);
        const ownedBySomeone = c.mode === "human" && c.humanOwner && c.leaseUntil && new Date(c.leaseUntil).getTime() > Date.now();
        return (
          <li key={c.id} className="queue-item">
            <Link href={`/console/c/${c.id}`} aria-current={p.selected === c.id ? "true" : undefined}>
              <span className="line1">
                <span className="name">{flagged ? <span className="marker">{c.customerName}</span> : c.customerName}</span>
                <span className="age">{ago(c.lastMessageAt ?? c.startedAt)}</span>
              </span>
              <span className="line2">
                <StatusPill c={c} />
                <span>{label(REASON, c.reason)}</span>
                <span>{c.awb}</span>
                {c.language && <span>{label(LANGUAGE, c.language)}</span>}
              </span>
              {flagged && <span className="flag">{c.needsHuman ? c.needsHumanReason ?? "Needs a person" : "No first message after 30 min"}</span>}
              {ownedBySomeone && <span className="flag">{c.humanOwner} is handling this</span>}
              {c.lastMessage && <span className="snippet">{c.lastMessage.role === "customer" ? "Customer: " : ""}{c.lastMessage.text}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function StatusPill({ c }: { c: Pick<ConversationSummary, "status" | "outcome"> }) {
  const cls = c.outcome === "rto" ? "pill pill-rto" : c.status === "resolved" ? "pill pill-resolved" : c.status === "handed_off" ? "pill pill-human" : "pill";
  const text = c.status === "resolved" && c.outcome ? label(OUTCOME, c.outcome) : label(STATUS, c.status);
  return <span className={cls}>{text}</span>;
}

// ---- one conversation -------------------------------------------------------------------

function Detail({ id, me, version }: { id: string; me: string; version: number }) {
  const [d, setD] = useState<ConversationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [phone, setPhone] = useState<string | null>(null);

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
  const leaseLive = c.mode === "human" && c.leaseUntil !== null && new Date(c.leaseUntil).getTime() > Date.now();
  const mine = leaseLive && c.humanOwner === me;
  const someoneElse = leaseLive && c.humanOwner !== me;
  const closed = c.status === "opted_out";
  const post = (p: string, body?: unknown) => api(`/api/console/conversations/${id}/${p}`, { method: "POST", body });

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

  return (
    <>
      <div className="detail-head">
        <Link className="btn btn-quiet desk-back" href="/console" aria-label="Back to the list">Back</Link>
        <div>
          <h1>{c.customerName}</h1>
          <p className="sub">
            {c.brand}, AWB {c.awb}, COD {rupees(c.codAmount)}, attempt {c.attemptNo}
          </p>
        </div>
        <StatusPill c={c} />
        {c.mode === "human" && leaseLive ? <span className="pill pill-human">{mine ? "You are handling this" : `${c.humanOwner} is handling this`}</span> : <span className="pill">Bot is replying</span>}
        <div className="actions">
          {mine ? (
            <button className="btn" onClick={() => run(() => post("release"), "Handed back to the bot")}>Hand back to bot</button>
          ) : (
            <button className="btn btn-primary" disabled={someoneElse || closed} onClick={() => run(() => post("takeover"), "You have the conversation. The bot will stay quiet.")}>Take over</button>
          )}
          <button className="btn" onClick={openChat}>Open customer chat</button>
        </div>
      </div>

      <div className="detail-body">
        <div className="transcript">
          <div className="messages" aria-live="polite">
            {d.messages.map((m) => (
              <div key={m.id} className="msg" data-role={m.role}>
                <span className="who">
                  {m.role === "customer" ? c.customerName.split(" ")[0] : m.role === "human" ? String(m.meta.agent ?? "Ops") : m.role === "agent" ? "Bot" : "System"}, {clock(m.at)}
                </span>
                <span className="bubble">{m.text}</span>
              </div>
            ))}
            {!d.messages.length && <p className="hint">Nothing sent yet. {c.reminderDueAt ? `First message goes out ${day(c.reminderDueAt)}, ${clock(c.reminderDueAt)}.` : ""}</p>}
          </div>
          {mine && !closed ? (
            <Composer onSend={(text) => run(() => post("messages", { text }))} />
          ) : (
            <p className="composer-note">
              {closed ? "The customer opted out. Nobody can message them about this shipment." : someoneElse ? `${c.humanOwner} is replying to this customer.` : "Take over to reply yourself. The bot stops replying while you have it."}
            </p>
          )}
        </div>

        <aside className="side">
          {flash && <div className="section"><p className={flash.ok ? "notice notice-ok" : "notice notice-bad"} role="status">{flash.text}</p></div>}

          <div className="section">
            <h2>Shipment</h2>
            <dl className="facts">
              <dt>Failure</dt><dd>{label(REASON, c.reason)}{c.remark ? `: "${c.remark}"` : ""}</dd>
              <dt>Address</dt><dd>{c.addressOnFile.line1}, {c.addressOnFile.city} {c.addressOnFile.pincode}</dd>
              <dt>Phone</dt>
              <dd>
                {phone ?? c.phone}{" "}
                {!phone && (
                  <button className="btn btn-quiet" style={{ minHeight: 0, padding: "0 4px" }} onClick={() => api<{ phone: string }>(`/api/console/conversations/${id}/contact`).then((r) => setPhone(r.phone), () => undefined)}>
                    Show (logged)
                  </button>
                )}
              </dd>
              <dt>Language</dt><dd>{label(LANGUAGE, c.language, "Not yet known")}{c.preferredLanguage ? ` (TMS says ${c.preferredLanguage})` : ""}</dd>
              <dt>Source</dt><dd>{label(SOURCE, c.source)}</dd>
              <dt>Agent state</dt><dd>{c.dialogue.stage}{c.dialogue.pending ? `, waiting for a yes on ${describePending(c.dialogue.pending)}` : ""}</dd>
              {c.needsHuman && <><dt>Flag</dt><dd><span className="marker">{c.needsHumanReason ?? "Needs a person"}</span></dd></>}
            </dl>
          </div>

          <div className="section">
            <h2>Fix it yourself</h2>
            {mine ? (
              <ActionForm onAction={(a) => run(() => post("actions", a), "Saved in the TMS")} onResolve={(b) => run(() => post("resolve", b), "Marked done")} />
            ) : (
              <p className="hint">Take over first. Changes go to the TMS through the same checks the bot uses: no Sundays, pincode must be serviceable, nothing after a return is confirmed.</p>
            )}
          </div>

          <div className="section">
            <h2>TMS writes</h2>
            {d.writes.length ? (
              <table className="writes">
                <thead><tr><th>Change</th><th>Result</th><th>Tries</th></tr></thead>
                <tbody>
                  {d.writes.map((w) => (
                    <tr key={w.id}>
                      <td>{label(ACTION, w.action)}<br /><span className="hint">{describePayload(w.action, w.payload)}</span></td>
                      <td>
                        <span className={w.status === "applied" ? "pill pill-resolved" : w.status === "rejected" ? "pill pill-rto" : "pill"}>{writeStatus(w.status)}</span>
                        {w.error && <><br /><span className="hint">{w.error}</span></>}
                      </td>
                      <td>{w.attempts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="hint">Nothing written to the TMS yet.</p>
            )}
          </div>

          <div className="section">
            <h2>What happened</h2>
            <ol className="trail">
              {d.timeline.map((t) => (
                <li key={t.id} data-kind={kindOf(t.type)}>
                  <span className="t">{clock(t.at)}</span>
                  <span className="e">{eventText(t.type, t.detail)}</span>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>
    </>
  );
}

const kindOf = (type: string) =>
  type === "tms_write_applied" || type === "tms_write_reconciled" ? "ok"
  : type === "tms_write_rejected" || type === "tms_write_blocked" || type === "opted_out" || type === "handed_to_ops" ? "bad"
  : type.startsWith("human_") || type === "phone_revealed" || type === "chat_link_issued" ? "ops"
  : "plain";

const writeStatus = (s: string) => ({ applied: "Applied", rejected: "Refused", pending: "Sending", unknown: "Checking" })[s] ?? s;

function describePending(p: Record<string, unknown>): string {
  if (p.kind === "reattempt") return `a re-attempt on ${String(p.date)}, ${label(SLOT, String(p.slot)).toLowerCase()}`;
  if (p.kind === "address") return `the address ${String(p.line1)}, ${String(p.pincode)}`;
  if (p.kind === "prepaid") return "switching to prepaid";
  return String(p.kind ?? "a change");
}

function describePayload(action: string, p: Record<string, unknown>): string {
  if (action === "reattempt") return `${String(p.date)}, ${label(SLOT, String(p.slot)).toLowerCase()}`;
  if (action === "address") return `${String(p.line1)}, ${String(p.landmark ?? "")} ${String(p.pincode)}`;
  if (action === "rto") return String(p.reason ?? "");
  return "";
}

function Composer({ onSend }: { onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    await onSend(text.trim());
    setText("");
    setBusy(false);
  };
  return (
    <form className="composer" onSubmit={send}>
      <textarea
        className="textarea" rows={2} value={text} maxLength={2000} placeholder="Write to the customer. No refunds, discounts or free delivery."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(e); } }}
        aria-label="Message to the customer"
      />
      <button className="btn btn-primary" disabled={busy || !text.trim()}>Send</button>
    </form>
  );
}

type Act = "reattempt" | "address" | "prepaid" | "rto" | "done";

function tomorrowIst(): string {
  const t = new Date(Date.now() + 5.5 * 3600_000 + 86_400_000);
  if (t.getUTCDay() === 0) t.setUTCDate(t.getUTCDate() + 1); // no Sunday deliveries
  return t.toISOString().slice(0, 10);
}

function ActionForm({ onAction, onResolve }: { onAction: (a: Record<string, unknown>) => Promise<void>; onResolve: (b: { status: string; note: string }) => Promise<void> }) {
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
          <p className="hint">The pincode is checked with the TMS before anything is saved.</p>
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
