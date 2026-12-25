// Plain-language names for the codes the server uses. One place, so the console and the chat agree.

export const REASON: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: "Couldn't reach customer",
  ADDRESS_ISSUE: "Address problem",
  FUTURE_DELIVERY_REQUESTED: "Asked for a later day",
  CUSTOMER_REFUSED: "Refused at the door",
  COD_NOT_READY: "Cash wasn't ready",
};

/** What the courier wrote on the failed attempt, for the demo slip. */
export const REMARK: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: "Phone switched off, no answer at door",
  ADDRESS_ISSUE: "Address incomplete, house number missing",
  FUTURE_DELIVERY_REQUESTED: "Customer asked to come later",
  CUSTOMER_REFUSED: "Refused at door",
  COD_NOT_READY: "Customer did not have cash",
};

export const STATUS: Record<string, string> = {
  active: "Talking",
  resolved: "Resolved",
  closed: "Closed",
  opted_out: "Opted out",
  handed_off: "With ops",
  no_reply: "No reply",
};

export const OUTCOME: Record<string, string> = {
  reattempt: "Re-attempt booked",
  address_update: "Address corrected",
  prepaid: "Switched to prepaid",
  rto: "Returning to seller",
  opt_out: "Opted out",
  closed: "Closed",
  handed_off: "Handed to ops",
  no_reply: "No reply",
};

export const LANGUAGE: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  "hi-Latn": "Hinglish",
  hinglish: "Hinglish",
  ta: "Tamil",
  "ta-Latn": "Tamil (Latin script)",
  "not yet known": "Not yet known",
};

export const SOURCE: Record<string, string> = { poller: "From the TMS", chat: "Demo chat", eval: "Grader run" };

export const SLOT: Record<string, string> = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

export const ACTION: Record<string, string> = {
  reattempt: "Re-attempt",
  address: "Address",
  "payment-mode": "Prepaid",
  payment_mode: "Prepaid",
  prepaid: "Prepaid",
  rto: "Return to seller",
  "opt-out": "Opt-out",
  opt_out: "Opt-out",
};

export const label = (map: Record<string, string>, key: string | null | undefined, fallback = "—") => (key ? map[key] ?? key : fallback);

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
export const rupees = (n: number, digits = 0) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const talkTime = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} sec` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} sec`);

const CALL_END: Record<string, string> = {
  finished: "all settled", hangup: "the customer hung up", no_input: "nobody spoke", human: "passed to ops", time: "time limit reached",
  failed: "voice trouble", interrupted: "the line dropped",
};
export const callEnd = (reason: string) => CALL_END[reason] ?? reason.replace(/_/g, " ");

/** One line describing a timeline event, for the ops trail. */
export function eventText(type: string, d: Record<string, unknown>): string {
  const act = label(ACTION, d.action as string | undefined, String(d.action ?? ""));
  switch (type) {
    case "conversation_started": return "Conversation opened";
    case "contact_made": return "First message sent to the customer";
    case "contact_deferred": return "Held for quiet hours (9 pm to 7 am)";
    case "contact_skipped": return `Not contacted${d.why ? `: ${String(d.why)}` : ""}`;
    case "customer_message": return `Customer replied${d.intent ? ` (read as ${String(d.intent).replace(/_/g, " ")})` : ""}`;
    case "turn_resumed": return "Picked up where it was cut off by a restart";
    case "reminder_sent": return "Reminder sent";
    case "handed_to_ops": return `Handed to ops${d.reason ? `: ${String(d.reason)}` : ""}`;
    case "human_takeover": return `${String(d.agent ?? "Someone")} took over`;
    case "human_release": return `${String(d.agent ?? "Ops")} handed back to the bot`;
    case "human_lease_expired": return `${String(d.agent ?? "The person")} went quiet for 10 minutes; ${d.waiting ? "back in the queue" : "the agent carries on"}`;
    case "human_message": return `${String(d.agent ?? "Ops")} sent a message`;
    case "booking_approved": return `${String(d.agent ?? "Ops")} approved the booking${d.ok === false ? `, but the TMS refused it (${String(d.reason ?? "")})` : ""}`;
    case "human_action": return `${String(d.agent ?? "Ops")}: ${act.toLowerCase()}${d.ok === false ? ` refused (${String(d.reason ?? "")})` : ""}`;
    case "human_resolved": return `${String(d.agent ?? "Ops")} marked it ${String(d.status ?? "resolved")}${d.note ? `: ${String(d.note)}` : ""}`;
    case "opted_out": return "Customer opted out (STOP)";
    case "call_placed": return d.agent ? `${String(d.agent)} asked the agent to call` : d.trigger === "customer" ? "Customer asked for a call" : "No reply to the reminder, so the agent is calling";
    case "call_answered": return "Customer picked up";
    case "call_missed": return "Call not answered";
    case "call_declined": return "Customer declined the call";
    case "call_ended": return `Call ended${typeof d.seconds === "number" ? ` after ${talkTime(d.seconds)}` : ""}${d.reason ? `: ${callEnd(String(d.reason))}` : ""}`;
    case "message_ignored": return `Message not answered${d.why ? `: ${String(d.why)}` : ""}`;
    case "pincode_checked": return `Pincode ${String(d.pincode)}: ${d.valid === false ? "does not exist" : d.serviceable ? "courier delivers there" : "courier does not deliver there"}`;
    case "pincode_unverified": return "Pincode could not be checked with the TMS";
    case "phone_revealed": return `${String(d.agent ?? "Someone")} viewed the phone number`;
    case "chat_link_issued": return `${String(d.agent ?? "Someone")} opened the customer chat`;
    case "tms_booking_moved": {
      const from = d.from as { date?: string; slot?: string } | undefined;
      return `Already booked for ${from?.date ? day(`${from.date}T12:00:00+05:30`) : "another day"}, ${label(SLOT, from?.slot).toLowerCase()}. Moving it`;
    }
    case "tms_write_started": return `${act}: sending to TMS`;
    case "tms_write_applied": return `${act}: TMS confirmed`;
    case "tms_write_reused": return `${act}: already done, not sent again`;
    case "tms_write_rejected": return `${act}: TMS refused${d.message ? ` (${String(d.message)})` : ""}`;
    case "tms_write_failed": return `${act}: TMS did not answer; will verify`;
    case "tms_write_blocked": return `${act}: not sent (${String(d.reason ?? "blocked")})`;
    case "tms_write_reconciled": return `${act}: verified as applied`;
    case "tms_retry": return `${act}: retrying`;
    default: return type.replace(/_/g, " ");
  }
}
