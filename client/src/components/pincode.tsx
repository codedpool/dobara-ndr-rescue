import { useEffect, useState } from "react";
import { api, ApiError } from "../lib/api";

type Answer = { valid: boolean; serviceable: boolean };

/** Asks the TMS whether the courier delivers to a pincode. The server remembers answers, so asking is cheap. */
export function PincodeCheck({ conversationId, pincode }: { conversationId: string; pincode: string }) {
  const [state, setState] = useState<Answer | "asking" | "down" | null>(null);
  useEffect(() => {
    if (!/^[1-9]\d{5}$/.test(pincode)) return setState(pincode.length === 6 ? { valid: false, serviceable: false } : null);
    let live = true;
    setState("asking");
    api<Answer>(`/api/console/conversations/${conversationId}/pincode/${pincode}`).then(
      (r) => { if (live) setState(r); },
      (e: unknown) => { if (live) setState(e instanceof ApiError && e.status === 400 ? { valid: false, serviceable: false } : "down"); },
    );
    return () => { live = false; };
  }, [conversationId, pincode]);

  if (!state) return null;
  const [tone, text] =
    state === "asking" ? ["wait", `Checking ${pincode}…`]
    : state === "down" ? ["wait", "The TMS did not answer. It is checked again when you save"]
    : !state.valid ? ["no", `${pincode} is not a real pincode`]
    : !state.serviceable ? ["no", `The courier does not deliver to ${pincode}`]
    : ["yes", `The courier delivers to ${pincode}`];
  return (
    <span className="pin-check" data-tone={tone} role="status">
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d={tone === "yes" ? "M3 8.5 6.5 12 13 4.5" : tone === "no" ? "M4 4l8 8M12 4l-8 8" : "M8 3.5V8l3 2"} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      {text}
    </span>
  );
}
