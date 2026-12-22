import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { Link, navigate } from "../lib/router";
import { REASON, REMARK } from "../lib/words";

const LANGS: [string, string][] = [
  ["en", "English"],
  ["hi", "हिन्दी"],
  ["hinglish", "Hinglish"],
  ["ta", "தமிழ்"],
  ["auto", "Not on file"],
];

/**
 * Public demo. The hero is the thing every one of these conversations starts from:
 * the courier's failed-delivery slip. Pick what went wrong, then talk to the agent as the customer.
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

  const today = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  return (
    <main className="demo">
      <section className="slip" aria-label="Failed delivery notice">
        <div className="slip-top">
          <p className="slip-title">Delivery attempt failed</p>
          <p className="slip-date">{today}</p>
        </div>
        <p className="slip-remark">“{REMARK[reason]}”</p>
        <dl className="slip-facts">
          <dt>Consignee</dt><dd>{name || "—"}</dd>
          <dt>Payment</dt><dd>Cash on delivery</dd>
          <dt>Next step</dt><dd>Customer will be messaged to fix it</dd>
        </dl>
        <div className="slip-barcode" aria-hidden="true" />
      </section>

      <section className="demo-copy">
        <h1>Talk to the delivery agent as the customer</h1>
        <p>
          Every day, cash-on-delivery parcels fail at the door. This agent messages the customer, sorts out what went wrong, and updates the
          courier's system. Choose what happened and reply however you like, in English, Hindi, Hinglish or Tamil.
        </p>

        {enabled === false ? (
          <p className="notice">The public demo is switched off on this server. <Link href="/console">Open the ops console</Link> instead.</p>
        ) : (
          <form className="form-grid demo-form" onSubmit={start}>
            <fieldset className="choice">
              <legend>What went wrong at the door</legend>
              {Object.entries(REASON).map(([k, v]) => (
                <label key={k} className="choice-row">
                  <input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} />
                  <span>{v}</span>
                </label>
              ))}
            </fieldset>
            <fieldset className="choice">
              <legend>Language on the customer's profile</legend>
              <div className="segmented">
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
              <button className="btn btn-primary" disabled={busy || enabled === null}>{busy ? "Creating the shipment…" : "Start the customer chat"}</button>
              <Link href="/console">Open the ops console</Link>
            </div>
            <p className="hint">This creates a test shipment in the courier's sandbox. Anything you agree to is written back to it, and shows up in the ops console.</p>
          </form>
        )}
      </section>
    </main>
  );
}
