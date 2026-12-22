/** Quiet hours: we only message customers inside a daily window, in IST. */
const IST_MS = 5.5 * 3600_000;

export interface SendWindow {
  start: string; // "07:00"
  end: string; // "21:00"
}

const minutesOf = (hm: string): number => {
  const [h, m] = hm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

const istMinutes = (t: Date): number => {
  const d = new Date(t.getTime() + IST_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

export function inSendWindow(t: Date, w: SendWindow): boolean {
  const m = istMinutes(t);
  return m >= minutesOf(w.start) && m < minutesOf(w.end);
}

/** The first moment at or after `t` when messaging is allowed. */
export function nextWindowOpen(t: Date, w: SendWindow): Date {
  if (inSendWindow(t, w)) return t;
  const ist = new Date(t.getTime() + IST_MS);
  const startMin = minutesOf(w.start);
  const dayOffset = istMinutes(t) < startMin ? 0 : 1;
  const openIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + dayOffset, Math.floor(startMin / 60), startMin % 60);
  return new Date(openIst - IST_MS);
}
