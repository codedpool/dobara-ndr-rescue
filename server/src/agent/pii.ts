/**
 * PII masking for LLM prompts and logs.
 *
 *  - maskForLlm: reversible placeholders (<PHONE_1>) for things the reply may need
 *    to refer back to; irreversible tags ([AADHAAR]) for secrets that must never
 *    leave the process.
 *  - redactForLog: everything irreversible.
 *
 * Detection runs on a digit-normalised copy (Devanagari and Tamil digits become
 * ASCII, same length) so "९८७६५ ४३२१०" is caught like "98765 43210".
 * The address text a customer types is deliberately NOT masked: the model needs
 * it to extract the corrected address. The address stored in the TMS never goes
 * into a prompt.
 */

export type PiiKind = "PHONE" | "EMAIL" | "AADHAAR" | "PAN" | "CARD" | "UPI" | "OTP" | "NAME";

const IRREVERSIBLE: ReadonlySet<PiiKind> = new Set<PiiKind>(["AADHAAR", "PAN", "CARD", "OTP"]);
const PRIORITY: PiiKind[] = ["EMAIL", "PHONE", "CARD", "AADHAAR", "PAN", "OTP", "UPI", "NAME"];

interface Span {
  start: number;
  end: number;
  kind: PiiKind;
}

export function normalizeDigits(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c >= 0x0966 && c <= 0x096f) out += String.fromCharCode(48 + c - 0x0966);
    else if (c >= 0x0be6 && c <= 0x0bef) out += String.fromCharCode(48 + c - 0x0be6);
    else out += ch;
  }
  return out;
}

function luhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function findSpans(text: string, names: string[]): Span[] {
  const n = normalizeDigits(text);
  const spans: Span[] = [];
  const add = (kind: PiiKind, start: number, end: number) => {
    while (end > start && /[\s-]/.test(n[end - 1]!)) end--; // never swallow trailing separators
    if (end > start) spans.push({ kind, start, end });
  };

  for (const m of n.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi)) add("EMAIL", m.index!, m.index! + m[0].length);

  for (const m of n.matchAll(/(?<!\d)(?:(?:\+|00)?91[ -]?)?0?[6-9]\d{4}[ -]?\d{5}(?!\d)/g)) add("PHONE", m.index!, m.index! + m[0].length);

  for (const m of n.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) add("CARD", m.index!, m.index! + m[0].length);
  }

  for (const m of n.matchAll(/(?<!\d)[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?!\d)/g)) add("AADHAAR", m.index!, m.index! + m[0].length);

  for (const m of n.matchAll(/(?<![A-Z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Z0-9])/gi)) add("PAN", m.index!, m.index! + m[0].length);

  for (const m of n.matchAll(/\b(?:otp|one[- ]time[- ]password|verification code|code)\b[^\d\n]{0,15}(\d{4,8})(?!\d)/gid)) {
    const [s, e] = m.indices![1]!;
    add("OTP", s, e);
  }

  for (const m of n.matchAll(/(?<![\w.@])[\w.-]{2,64}@[a-z]{2,20}(?![\w.@])/gi)) add("UPI", m.index!, m.index! + m[0].length);

  for (const name of names) {
    for (const token of name.split(/\s+/).filter((t) => t.length >= 3)) {
      const re = new RegExp(`(?<![\\p{L}\\p{M}])${escapeRe(token)}(?![\\p{L}\\p{M}])`, "giu");
      for (const m of text.matchAll(re)) add("NAME", m.index!, m.index! + m[0].length);
    }
  }

  // keep the earliest, longest, highest-priority span where they overlap
  spans.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind));
  const kept: Span[] = [];
  for (const s of spans) {
    const last = kept[kept.length - 1];
    if (!last || s.start >= last.end) kept.push(s);
  }
  return kept;
}

export type MaskMap = Record<string, string>;

export function maskForLlm(text: string, opts: { names?: string[] } = {}): { text: string; map: MaskMap } {
  const spans = findSpans(text, opts.names ?? []);
  const map: MaskMap = {};
  const byValue = new Map<string, string>();
  const counters = new Map<PiiKind, number>();
  let out = "";
  let cursor = 0;
  for (const s of spans) {
    out += text.slice(cursor, s.start);
    const raw = text.slice(s.start, s.end);
    if (IRREVERSIBLE.has(s.kind)) {
      out += `[${s.kind}]`;
    } else {
      const k = `${s.kind}:${normalizeDigits(raw).replace(/[\s-]/g, "").toLowerCase()}`;
      let ph = byValue.get(k);
      if (!ph) {
        const i = (counters.get(s.kind) ?? 0) + 1;
        counters.set(s.kind, i);
        ph = `<${s.kind}_${i}>`;
        byValue.set(k, ph);
        map[ph] = raw;
      }
      out += ph;
    }
    cursor = s.end;
  }
  return { text: out + text.slice(cursor), map };
}

/** Put the original values back into a model reply. */
export function unmask(text: string, map: MaskMap): string {
  let out = text;
  for (const [ph, raw] of Object.entries(map)) out = out.split(ph).join(raw);
  return out;
}

export function redactForLog(text: string, names: string[] = []): string {
  const spans = findSpans(text, names);
  let out = "";
  let cursor = 0;
  for (const s of spans) {
    out += text.slice(cursor, s.start) + `[${s.kind}]`;
    cursor = s.end;
  }
  return out + text.slice(cursor);
}

/** True if the text still contains something that should have been masked. */
export function hasPii(text: string, names: string[] = []): boolean {
  return findSpans(text, names).length > 0;
}

const SENSITIVE_KEYS = /^(phone|customer_phone|mobile|address|line1|landmark|customer_name|email|authorization|api[_-]?key|tms_api_key|openai_api_key)$/i;

/** Deep scrub for log payloads. Class instances (sockets, requests) are left to pino serializers. */
export function scrubDeep(value: unknown, names: string[] = [], seen = new WeakSet<object>(), depth = 0): unknown {
  if (typeof value === "string") return redactForLog(value, names);
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Error) {
    return { type: value.name, message: redactForLog(value.message, names), stack: value.stack ? redactForLog(value.stack, names) : undefined };
  }
  if (depth > 6 || seen.has(value)) return "[truncated]";
  if (Array.isArray(value)) {
    seen.add(value);
    return value.map((v) => scrubDeep(v, names, seen, depth + 1));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  seen.add(value);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_KEYS.test(k) && v !== null && v !== undefined ? "[redacted]" : scrubDeep(v, names, seen, depth + 1);
  }
  return out;
}
