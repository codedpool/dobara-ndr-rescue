import { useEffect, useState, type FormEvent } from "react";
import { ChatHeader, Typing } from "../components/chat";
import { api, ApiError } from "../lib/api";
import { Link, navigate } from "../lib/router";
import { REASON, REMARK } from "../lib/words";

const LANGS: [string, string][] = [
  ["hinglish", "Hinglish"],
  ["hi", "हिन्दी"],
  ["en", "English"],
  ["ta", "தமிழ்"],
  ["auto", "Not on file"],
];

/**
 * Public demo. On the right, the phone the customer holds: the courier's failed-delivery slip arrives first and the
 * agent is already typing. On the left, what went wrong and who the customer is; the slip follows every choice.
 */
export function DemoPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [reason, setReason] = useState("CUSTOMER_NOT_REACHABLE");
  const [language, setLanguage] = useState("hinglish");
  const [name, setName] = useState("Kavya Sharma");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ enabled: boolean }>("/api/demo").then((r) => setEnabled(r.enabled), () => setEnabled(false));
  }, []);

  const start = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ path: string }>("/api/demo/start", { method: "POST", body: { reason, language, name } });
      navigate(r.path);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? "Too many demo chats were started recently. Try again in a while." : err instanceof Error ? err.message : "Could not start the chat");
      setBusy(false);
    }
  };

  const now = new Date();
  const time = now.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

  return (
    <main className="demo">
      <section className="demo-copy">
        <p className="demo-mark">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#1f3a93" /><path d="M8 21h16M8 16h10M8 11h13" stroke="#f7dc2b" strokeWidth="3" strokeLinecap="round" /></svg>
          Dobara
        </p>
        <h1>A failed delivery, fixed in the chat</h1>
        <p className="demo-lede">
          When a cash-on-delivery parcel can't be handed over, the agent messages the customer, sorts out what went wrong and updates the courier's
          system. Be the customer: pick what happened at the door, then reply however you like, in English, Hindi, Hinglish or Tamil.
        </p>

        {enabled === false ? (
          <p className="notice">The public demo is switched off on this server. <Link href="/console">Open the ops console</Link> instead.</p>
        ) : (
          <form className="demo-form" onSubmit={start}>
            <fieldset className="demo-list">
              <legend>What happened at the door</legend>
              <div className="demo-rows">
                {Object.entries(REASON).map(([k, v]) => (
                  <label key={k} className="demo-row">
                    <span>{v}</span>
                    <input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} />
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="demo-langs">
              <legend>Language on the customer's profile</legend>
              <div className="chips">
                {LANGS.map(([k, v]) => <button type="button" key={k} aria-pressed={language === k} onClick={() => setLanguage(k)}>{v}</button>)}
              </div>
              <p className="hint">The agent opens in this language and switches if you reply in another.</p>
            </fieldset>

            <label className="field">
              <span>Customer name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
            </label>

            {error && <p className="error" role="alert">{error}</p>}
            <div className="demo-go">
              <button className="btn btn-primary" disabled={busy || enabled === null}>{busy ? "Creating the shipment…" : "Start the chat as the customer"}</button>
              <Link href="/console">Open the ops console</Link>
            </div>
            <p className="hint">This creates a test shipment in the courier's sandbox. Whatever you agree to is written back to it and shows up in the ops console.</p>
          </form>
        )}
      </section>

      <div className="demo-phone" aria-hidden="true">
        <div className="wa-phone">
          <ChatHeader title="Delivery desk" initial="D" status="typing…" />
          <div className="wa-scroll">
            <p className="wa-day">Today</p>
            <section className="slip">
              <div className="slip-top">
                <p className="slip-title">Delivery attempt failed</p>
                <p className="slip-time">{time}</p>
              </div>
              <p className="slip-remark">“{REMARK[reason]}”</p>
              <dl className="slip-facts">
                <dt>Consignee</dt><dd>{name || "—"}</dd>
                <dt>Payment</dt><dd>Cash on delivery</dd>
              </dl>
              <div className="slip-barcode" />
            </section>
            <Typing label="The agent is typing" />
          </div>
          <div className="wa-compose wa-compose-still">
            <span className="wa-input">Message</span>
            <span className="wa-send"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12 3.39 13.87z" fill="currentColor" /></svg></span>
          </div>
        </div>
      </div>
    </main>
  );
}
