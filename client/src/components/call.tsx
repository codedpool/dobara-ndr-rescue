import { useEffect, useRef, useState, type FormEvent } from "react";
import { ringTone, type CallLang, type CallState } from "../lib/call";
import { SendIcon } from "./chat";

const LANGS: [CallLang, string][] = [["hi", "हिन्दी"], ["en", "English"], ["ta", "தமிழ்"]];

export const PhoneIcon = ({ down = false, size = 24 }: { down?: boolean; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" style={down ? { transform: "rotate(135deg)" } : undefined}>
    <path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25c1.1.37 2.3.57 3.6.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" fill="currentColor" />
  </svg>
);
const MicIcon = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />{off && <path d="M4 4l16 16" strokeWidth="2.4" />}
  </svg>
);
const KeysIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" /></svg>
);

/** The brand's own mark, ringing: a parcel label with sound coming off it. */
function Dial({ initial, loudness, ringing }: { initial: string; loudness?: () => number; ringing?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!loudness) return;
    let raf = 0;
    let shown = 0;
    const tick = () => {
      shown += (loudness() - shown) * 0.3;
      el.current?.style.setProperty("--loud", shown.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [loudness]);
  return <div className="dial" ref={el} data-ringing={ringing || undefined} aria-hidden="true"><i /><i /><i /><b>{initial}</b></div>;
}

export function IncomingCall({ brand, awb, until, onAnswer, onDecline }: { brand: string; awb: string; until: string; onAnswer: () => void; onDecline: () => void }) {
  const [gone, setGone] = useState(false);
  useEffect(() => ringTone(), []);
  useEffect(() => {
    const t = setTimeout(() => setGone(true), Math.max(0, new Date(until).getTime() - Date.now()));
    return () => clearTimeout(t);
  }, [until]);
  if (gone) return null;
  return (
    <section className="call" role="dialog" aria-label={`Incoming call from ${brand} delivery`}>
      <header className="call-who"><h2>{brand} delivery</h2><p>Calling about order {awb}</p></header>
      <Dial initial={brand.slice(0, 1)} ringing />
      <p className="call-small">You'll be speaking to an automated assistant. Your voice is turned into text to understand you. We don't keep a recording.</p>
      <div className="call-keys">
        <div><button type="button" className="call-key" data-kind="end" onClick={onDecline} aria-label="Decline"><PhoneIcon down size={28} /></button><span>Decline</span></div>
        <div><button type="button" className="call-key" data-kind="answer" onClick={onAnswer} aria-label="Answer" autoFocus><PhoneIcon size={28} /></button><span>Answer</span></div>
      </div>
    </section>
  );
}

const DOING: Record<CallState["doing"], string> = { speaking: "Speaking", listening: "Listening to you", thinking: "Working on it" };

function Clock({ since }: { since: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = since ? Math.floor((Date.now() - since) / 1000) : 0;
  return <>{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</>;
}

export function LiveCall({ languages, brand, call, quick, loudness, onSay, onLanguage, onMute, onHangup }: {
  languages: string[]; brand: string; call: CallState; quick: string[]; loudness: () => number;
  onSay: (t: string) => void; onLanguage: (l: CallLang) => void; onMute: (on: boolean) => void; onHangup: () => void;
}) {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const noMic = call.mic === "off";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) onSay(draft);
    setDraft("");
  };
  const live = call.phase === "live";
  const spokenLang = call.lang === "hinglish" ? "hi" : call.lang;
  return (
    <section className="call" role="dialog" aria-label={`Call with ${brand} delivery`} data-live>
      <header className="call-who">
        <h2>{brand} delivery</h2>
        <p>{live ? <><Clock since={call.since} /><span className="call-doing">{call.mic === "muted" && call.doing === "listening" ? "You're muted" : DOING[call.doing]}</span></> : "Connecting"}</p>
      </header>
      <Dial initial={brand.slice(0, 1)} loudness={loudness} />
      <div className="call-lines">
        <p className="call-line" aria-live="polite" lang={call.lang === "ta" ? "ta" : call.lang === "hi" ? "hi" : "en"}>{call.line}</p>
        {call.heard && <p className="call-heard"><span className="sr-only">You said: </span>{call.heard}</p>}
      </div>
      {quick.length > 0 && <div className="call-quick">{quick.map((q) => <button key={q} type="button" onClick={() => onSay(q)}>{q}</button>)}</div>}
      <div className="call-langs" role="group" aria-label="Language">
        {LANGS.filter(([l]) => languages.includes(l) || (l === "hi" && languages.includes("hinglish"))).map(([l, name]) => <button key={l} type="button" lang={l} aria-pressed={spokenLang === l} disabled={!live} onClick={() => spokenLang !== l && onLanguage(l)}>{name}</button>)}
      </div>
      {(typing || noMic) && (
        <form className="call-type" onSubmit={submit}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={noMic ? "No microphone. Type what you'd say" : "Type instead of talking"} aria-label="Type instead of talking" maxLength={500} autoFocus={typing} />
          <button aria-label="Send" disabled={!draft.trim()}><SendIcon /></button>
        </form>
      )}
      <div className="call-keys">
        <div><button type="button" className="call-key" aria-pressed={call.mic === "muted"} disabled={noMic || !live} onClick={() => onMute(call.mic !== "muted")} aria-label="Mute"><MicIcon off={call.mic !== "on"} /></button><span>{call.mic === "muted" ? "Unmute" : "Mute"}</span></div>
        <div><button type="button" className="call-key" data-kind="end" onClick={onHangup} aria-label="End call"><PhoneIcon down size={28} /></button><span>End</span></div>
        <div><button type="button" className="call-key" aria-pressed={typing} disabled={noMic} onClick={() => setTyping((t) => !t)} aria-label="Type instead"><KeysIcon /></button><span>Type</span></div>
      </div>
    </section>
  );
}
