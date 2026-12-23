import { useEffect, useState, type FormEvent } from "react";
import { Wordmark } from "../components/brand";
import { ChatHeader, SendIcon, Typing } from "../components/chat";
import { api, ApiError } from "../lib/api";
import { Link, navigateSmoothly } from "../lib/router";
import { REASON, REMARK } from "../lib/words";
import { Backdrop } from "../scene/Backdrop";
import { ReasonPicture } from "../scene/Vignettes";

const LANGS: [string, string][] = [
  ["hinglish", "Hinglish"],
  ["hi", "हिन्दी"],
  ["en", "English"],
  ["ta", "தமிழ்"],
  ["auto", "Not on file"],
];

/**
 * The customer's way in: fill in the courier's failed-delivery form (what happened, which language, whose parcel),
 * then hold the phone. The phone beside it shows the slip changing with every choice.
 */
export function TryPage() {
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
      navigateSmoothly(r.path);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? "Too many demo chats were started recently. Try again in a while." : err instanceof Error ? err.message : "Could not start the chat");
      setBusy(false);
    }
  };

  const time = new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  const first = name.trim().split(/\s+/)[0];

  return (
    <main className="try">
      <Backdrop />
      <Wordmark className="page-brand" />

      <section className="sheet try-sheet">
        <header className="sheet-band sheet-band-customer"><span>Customer copy</span><i className="barcode" aria-hidden="true" /></header>
        <div className="sheet-body">
          <h1>What went wrong at the door?</h1>
          {enabled === false ? (
            <p className="notice">The public demo is switched off on this server. <Link href="/console">Open the ops console</Link> instead.</p>
          ) : (
            <form className="try-form" onSubmit={start}>
              <fieldset className="reasons">
                <legend className="sr-only">What happened on the first attempt</legend>
                {Object.entries(REASON).map(([k, v]) => (
                  <label key={k} className="reason">
                    <input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} />
                    <ReasonPicture reason={k} />
                    <span>{v}</span>
                  </label>
                ))}
              </fieldset>

              <div className="try-who">
                <fieldset className="langs">
                  <legend>Language on the customer's profile</legend>
                  <div className="chips">
                    {LANGS.map(([k, v]) => <button type="button" key={k} aria-pressed={language === k} onClick={() => setLanguage(k)}>{v}</button>)}
                  </div>
                </fieldset>
                <label className="field">
                  <span>Customer name</span>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
                </label>
              </div>
              <p className="hint try-hint">The agent opens in this language and switches if you reply in another. You're sending a test shipment through the courier's sandbox, and it shows up in the ops console.</p>

              {error && <p className="error" role="alert">{error}</p>}
              <button className="btn btn-primary btn-big" disabled={busy || enabled === null}>{busy ? "Creating the shipment…" : first ? `Start the chat as ${first}` : "Start the chat"}</button>
            </form>
          )}
        </div>
      </section>

      <div className="try-phone" aria-hidden="true">
        <div className="wa-phone">
          <ChatHeader title="Delivery desk" initial="D" status="typing…" />
          <div className="wa-scroll">
            <p className="wa-day">Today</p>
            <section className="slip">
              <div className="slip-top"><p className="slip-title">Delivery attempt failed</p><p className="slip-time">{time}</p></div>
              <ReasonPicture reason={reason} />
              <p className="slip-remark">“{REMARK[reason]}”</p>
              <dl className="slip-facts">
                <dt>Consignee</dt><dd>{name || "—"}</dd>
                <dt>Payment</dt><dd>Cash on delivery</dd>
              </dl>
            </section>
            <Typing label="The agent is typing" />
          </div>
          <div className="wa-compose wa-compose-still"><span className="wa-input">Message</span><span className="wa-send"><SendIcon /></span></div>
        </div>
      </div>
    </main>
  );
}
