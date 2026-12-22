import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, type ChatView } from "../lib/api";
import { useLive } from "../lib/live";
import { clock } from "../lib/words";

/** The customer's side: a phone-sized chat with the brand's delivery desk. */
export function ChatPage({ token }: { token: string }) {
  const [view, setView] = useState<ChatView | null>(null);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api<ChatView>(`/api/chat/${token}`).then(setView, (e: unknown) => {
      if (e instanceof ApiError && e.status === 404) setMissing(true);
    });
  }, [token]);
  useEffect(load, [load]);
  useLive(missing ? null : `/api/chat/${token}/events`, "update", load);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view?.messages.length, pending]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || pending) return;
    setPending(text);
    setDraft("");
    setError(null);
    try {
      setView(await api<ChatView>(`/api/chat/${token}/messages`, { method: "POST", body: { text } }));
    } catch (err) {
      setDraft(text);
      setError(err instanceof ApiError && err.status === 429 ? `Too many messages at once. Try again in ${err.retryAfter ?? 30} seconds.` : "Your message didn't send. Check your connection and try again.");
    } finally {
      setPending(null);
    }
  };

  if (missing) {
    return (
      <main className="phone">
        <div className="chat-gone">
          <h1>This chat link has expired</h1>
          <p>Links work for 7 days. If your delivery still needs sorting out, reply to the latest message from the courier and you'll get a new link.</p>
        </div>
      </main>
    );
  }
  if (!view) return <main className="phone" aria-busy="true" />;

  const c = view.conversation;
  return (
    <main className="phone">
      <header className="chat-head">
        <span className="avatar" aria-hidden="true">{c.brand.slice(0, 1)}</span>
        <div>
          <h1>{c.brand} delivery</h1>
          <p>Order {c.awb}, cash on delivery {`₹${c.codAmount.toLocaleString("en-IN")}`}</p>
        </div>
      </header>

      <div className="chat-scroll" ref={scroller} aria-live="polite">
        <p className="chat-day">Messages about your delivery. Reply in English, हिन्दी, Hinglish or தமிழ்.</p>
        {view.messages.map((m) => (
          <div key={m.id} className="cmsg" data-from={m.from}>
            {m.from === "support" && <span className="cmsg-who">Support team</span>}
            <p>{m.text}</p>
            <time dateTime={m.at}>{clock(m.at)}</time>
          </div>
        ))}
        {pending && (
          <>
            <div className="cmsg" data-from="customer" data-pending="true">
              <p>{pending}</p>
              <time>Sending</time>
            </div>
            <div className="typing" aria-label={`${c.brand} is typing`}><span /><span /><span /></div>
          </>
        )}
        {c.optedOut && <p className="chat-day">You won't get any more messages about this delivery.</p>}
      </div>

      {error && <p className="chat-error" role="alert">{error}</p>}
      <form className="chat-compose" onSubmit={send}>
        <input
          className="chat-input" value={draft} maxLength={1000} onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message" aria-label="Type a message" autoComplete="off" enterKeyHint="send"
        />
        <button className="chat-send" disabled={!draft.trim() || !!pending} aria-label="Send">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M3 20.5 21 12 3 3.5v6.6l12 1.9-12 1.9z" fill="currentColor" /></svg>
        </button>
      </form>
    </main>
  );
}
