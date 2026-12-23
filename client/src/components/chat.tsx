import type { ReactNode } from "react";
import { clock } from "../lib/words";

/** Calendar day in IST, for grouping messages under a date chip. */
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export function dayChip(iso: string, now = new Date()): string {
  const d = istDay(new Date(iso));
  if (d === istDay(now)) return "Today";
  if (d === istDay(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
}

export function ChatHeader({ title, status, initial, action }: { title: string; status: ReactNode; initial: string; action?: ReactNode }) {
  return (
    <header className="wa-head">
      <span className="wa-avatar" aria-hidden="true">{initial}</span>
      <div className="wa-head-text">
        <h1>{title}</h1>
        <p aria-live="polite">{status}</p>
      </div>
      {action}
    </header>
  );
}

export type Tick = "sending" | "sent" | "read";

function TickIcon({ tick }: { tick: Tick }) {
  if (tick === "sending") {
    return (
      <svg className="wa-tick" data-tick="sending" viewBox="0 0 16 16" width="14" height="14" aria-label="Sending">
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 4.5V8l2.2 1.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="wa-tick" data-tick={tick} viewBox="0 0 18 12" width="17" height="12" aria-label={tick === "read" ? "Read" : "Sent"}>
      <path d="M1 6.5 4.5 10 11 2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      {tick === "read" && <path d="M7.5 9.2 8.5 10 15 2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

/**
 * One bubble. `tail` marks the first message of a run from the same side. `tone` says who wrote it when the side
 * alone does not (the ops console shows the customer on the left, but still on yellow).
 */
export function Bubble({ side, tail, who, text, at, tick, tone, spoken }: {
  side: "in" | "out"; tail: boolean; who?: string; text: string; at?: string; tick?: Tick; tone?: "customer" | "agent" | "human"; spoken?: boolean;
}) {
  return (
    <div className="wa-msg" data-side={side} data-tail={tail || undefined} data-tone={tone}>
      {who && <span className="wa-who">{who}</span>}
      <p>{text}<span className="wa-meta-space" aria-hidden="true" /></p>
      <span className="wa-meta">
        {spoken && <svg className="wa-spoken" viewBox="0 0 24 24" width="11" height="11" role="img" aria-label="Said on a call"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25c1.1.37 2.3.57 3.6.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" fill="currentColor" /></svg>}
        {at && <time dateTime={at}>{clock(at)}</time>}
        {tick && <TickIcon tick={tick} />}
      </span>
    </div>
  );
}

export function Typing({ label }: { label: string }) {
  return <div className="wa-typing" role="status" aria-label={label}><span /><span /><span /></div>;
}

export const SendIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12 3.39 13.87z" fill="currentColor" /></svg>
);
