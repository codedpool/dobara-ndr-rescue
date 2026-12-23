import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { IncomingCall, LiveCall, PhoneIcon } from "../components/call";
import { Bubble, ChatHeader, dayChip, SendIcon, Typing, type Tick } from "../components/chat";
import { api, ApiError, type ChatView } from "../lib/api";
import { useCall } from "../lib/call";
import { useLive } from "../lib/live";
import { clock } from "../lib/words";
import { Backdrop } from "../scene/Backdrop";

const SKIP: Record<NonNullable<ChatView["skip"]>, [string, string]> = {
  reminder: ["What if you don't reply?", "Skip 2 hours"],
  call: ["Still no reply?", "Skip 2 more hours"],
  handoff: ["Still nothing?", "Skip to the end"],
};
const lasted = (s: number) => (s < 60 ? `${s} sec` : `${Math.floor(s / 60)} min ${s % 60} sec`);

/** The customer's side: a phone-sized chat with the brand's delivery desk. */
export function ChatPage({ token }: { token: string }) {
  const [view, setView] = useState<ChatView | null>(null);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState("");
  // messages typed but not yet answered; they go out one at a time, in order, like on any messaging app
  const [outbox, setOutbox] = useState<string[]>([]);
  const inflight = useRef(false);
  const outboxNow = useRef<string[]>([]);
  outboxNow.current = outbox;
  const pending = outbox.length > 0;
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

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
  }, [view?.messages.length, view?.quickReplies?.length, outbox.length]);

  // grow the box with the message, up to five lines
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft]);

  const send = (text: string) => {
    text = text.trim();
    if (!text) return;
    setOutbox((o) => [...o, text]);
    setDraft("");
    setError(null);
  };

  useEffect(() => {
    const text = outbox[0];
    if (text === undefined || inflight.current) return;
    inflight.current = true;
    api<ChatView>(`/api/chat/${token}/messages`, { method: "POST", body: { text } }).then(
      (v) => {
        setView(v);
        setOutbox((o) => o.slice(1));
      },
      (err: unknown) => {
        // put everything that didn't go back in the box, so nothing typed is lost
        const unsent = outboxNow.current;
        setDraft((d) => [...unsent, d].filter(Boolean).join("\n"));
        setOutbox([]);
        setError(err instanceof ApiError && err.status === 429 ? `Too many messages at once. Try again in ${err.retryAfter ?? 30} seconds.` : "Your message didn't send. Check your connection and try again.");
      },
    ).finally(() => {
      inflight.current = false;
    });
  }, [outbox, token]);
  const call = useCall(token);
  const [busy, setBusy] = useState(false);
  const act = async (path: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      setView(await api<ChatView>(`/api/chat/${token}/${path}`, { method: "POST" }));
      return true;
    } catch (err) {
      setError(err instanceof Error ? `${err.message.replace(/^./, (c) => c.toUpperCase())}.` : "That didn't work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (call.state.phase !== "ended") return;
    if (call.state.notice) setError(call.state.notice);
    call.dismiss();
    load();
  }, [call.state.phase, call.state.notice, call.dismiss, load]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(draft);
  };

  if (missing) {
    return (
      <main className="wa-stage">
        <Backdrop scene="missed" />
        <div className="wa-phone wa-gone">
          <h1>This chat link has expired</h1>
          <p>Links work for 7 days. If your delivery still needs sorting out, reply to the latest message from the courier and you'll get a new link.</p>
        </div>
      </main>
    );
  }
  if (!view) return <main className="wa-stage"><Backdrop scene="chat" /><div className="wa-phone" aria-busy="true" /></main>;

  const c = view.conversation;
  const msgs = view.messages;
  const lastReply = msgs.reduce((at, m, i) => (m.from !== "customer" ? i : at), -1);
  const tickFor = (i: number): Tick => (i < lastReply ? "read" : "sent");
  const quick = !pending && !c.optedOut ? view.quickReplies ?? [] : [];

  // the street outside keeps up: she is on the balcony with her phone, then it is morning and the door is open
  const outside = c.fixed ? "booked" : c.status === "active" || c.status === "handed_off" ? "chat" : "missed";

  return (
    <main className="wa-stage">
      <Backdrop scene={outside} />
      <div className="wa-phone">
        <ChatHeader
          title={`${c.brand} delivery`}
          initial={c.brand.slice(0, 1)}
          action={view.voice.canCall && (
            <button type="button" className="wa-callme" disabled={busy} title="Talk instead of typing" aria-label={`Talk to ${c.brand} delivery instead of typing`} onClick={() => void act("call").then((ok) => ok && call.answer())}>
              <PhoneIcon />
            </button>
          )}
          status={pending ? "typing…" : `Order ${c.awb}, ₹${c.codAmount.toLocaleString("en-IN")} cash on delivery`}
        />

        <div className="wa-scroll" ref={scroller}>
          <p className="wa-note">Messages about your delivery. Reply in English, हिन्दी, Hinglish or தமிழ்.</p>
          {msgs.map((m, i) => {
            const prev = msgs[i - 1];
            const newDay = !prev || dayChip(prev.at) !== dayChip(m.at);
            const side = m.from === "customer" ? "out" : "in";
            const tail = newDay || !prev || (prev.from === "customer") !== (m.from === "customer");
            const before = view.calls.filter((k) => k.at <= m.at && (!prev || k.at > prev.at));
            return (
              <Fragment key={m.id}>
                {before.map((k) => <CallChip key={k.id} call={k} />)}
                {newDay && <p className="wa-day">{dayChip(m.at)}</p>}
                <Bubble side={side} tail={tail} who={m.from === "support" ? "Support team" : undefined} text={m.text} at={m.at} spoken={m.spoken} tick={side === "out" ? tickFor(i) : undefined} />
                {i === msgs.length - 1 && side === "in" && quick.length > 0 && (
                  <div className="wa-replies" role="group" aria-label="Quick answers">
                    {quick.map((q) => <button key={q} type="button" onClick={() => send(q)}>{q}</button>)}
                  </div>
                )}
              </Fragment>
            );
          })}
          {view.calls.filter((k) => k.at > (msgs.at(-1)?.at ?? "")).map((k) => <CallChip key={k.id} call={k} />)}
          {outbox.map((t, k) => (
            <Bubble key={`out-${k}`} side="out" tail={k === 0 && msgs.at(-1)?.from !== "customer"} text={t} tick="sending" />
          ))}
          {pending && <Typing label={`${c.brand} is typing`} />}
          {view.skip && !pending && (
            <div className="wa-skip">
              <span>{SKIP[view.skip][0]}</span>
              <button type="button" disabled={busy} onClick={() => void act("skip-wait")}>{SKIP[view.skip][1]}</button>
            </div>
          )}
          {!view.skip && c.status === "no_reply" && <p className="wa-note">Nobody answered, so this is now with a person on the ops desk.</p>}
          {c.optedOut && <p className="wa-note">You won't get any more messages about this delivery.</p>}
        </div>

        {error && <p className="wa-error" role="alert">{error}</p>}
        <form className="wa-compose" onSubmit={submit}>
          <textarea
            ref={input} className="wa-input" rows={1} value={draft} maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(draft); } }}
            placeholder="Message" aria-label="Message" autoComplete="off" enterKeyHint="send"
          />
          <button className="wa-send" disabled={!draft.trim()} aria-label="Send">
            <SendIcon />
          </button>
        </form>

        {call.state.phase === "idle" && view.voice.call?.status === "ringing" && view.voice.call.trigger !== "customer" && (
          <IncomingCall brand={c.brand} awb={c.awb} until={view.voice.call.ringingUntil} onAnswer={call.answer} onDecline={() => void act("call/decline")} />
        )}
        {(call.state.phase === "connecting" || call.state.phase === "live") && (
          <LiveCall languages={view.voice.languages} brand={c.brand} call={call.state} quick={quick} loudness={call.loudness} onSay={call.say} onLanguage={call.language} onMute={call.mute} onHangup={call.hangup} />
        )}
      </div>
    </main>
  );
}

function CallChip({ call: k }: { call: ChatView["calls"][number] }) {
  return (
    <p className="wa-callchip" data-missed={!k.answered || undefined}>
      <PhoneIcon size={13} down={!k.answered} />
      {k.answered ? `Voice call, ${lasted(k.seconds)}` : k.declined ? "Call declined" : "Missed call"} at {clock(k.at)}
    </p>
  );
}
