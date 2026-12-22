import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Signed, stateless session tokens: base64url(payload).signature. */
export class Signer {
  private readonly key: Buffer;
  constructor(secret?: string) {
    this.key = secret ? Buffer.from(secret) : randomBytes(32);
  }

  sign(payload: Record<string, unknown>): string {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${body}.${this.mac(body)}`;
  }

  verify<T extends Record<string, unknown>>(token: string | undefined): T | null {
    if (!token) return null;
    const [body, sig] = token.split(".");
    if (!body || !sig) return null;
    const want = Buffer.from(this.mac(body));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    try {
      const p = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp?: number };
      if (typeof p.exp === "number" && p.exp < Date.now()) return null;
      return p;
    } catch {
      return null;
    }
  }

  private mac(body: string): string {
    return createHmac("sha256", this.key).update(body).digest("base64url");
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function sessionCookie(name: string, value: string, maxAgeSec: number, secure: boolean): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`;
}

/** Constant-time string comparison for the shared console password. */
export function samePassword(a: string, b: string): boolean {
  const x = createHmac("sha256", "pw").update(a).digest();
  const y = createHmac("sha256", "pw").update(b).digest();
  return timingSafeEqual(x, y);
}
