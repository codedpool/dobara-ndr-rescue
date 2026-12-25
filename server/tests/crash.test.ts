import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validDates } from "../src/agent/dates.js";
import { connect, runMigrations } from "../src/db/index.js";
import { PgStore } from "../src/store/pg.js";
import { FakeTms, type Fault } from "./helpers/fakeTms.js";

/**
 * The real server, killed with SIGKILL while the TMS is holding its write, then started again on the same database.
 * Needs Postgres (PG_TEST=1), because what is being tested is what survives in it.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const freePort = () => new Promise<number>((ok) => { const s = net.createServer().listen(0, () => { const { port } = s.address() as net.AddressInfo; s.close(() => ok(port)); }); });
const until = async <T>(what: () => Promise<T | null | false | undefined>, ms = 25_000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await what().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 150));
  }
};

describe.runIf(process.env.PG_TEST === "1")("killed in the middle of a write", { timeout: 60_000 }, () => {
  const tms = new FakeTms(0);
  let conn: ReturnType<typeof connect>;
  let store: PgStore;
  const children: ChildProcess[] = [];
  const awbs: string[] = [];

  beforeAll(async () => {
    await tms.start();
    conn = connect();
    await runMigrations(conn.db);
    store = new PgStore(conn.db);
  }, 60_000);
  afterAll(async () => {
    for (const c of children) c.kill("SIGKILL");
    await tms.stop();
    for (const awb of awbs) for (const c of await store.conversationsByAwb(awb)) await store.updateConversation(c.id, { status: "closed", outcome: "closed", reminderDueAt: null });
    await conn.close();
  });

  async function boot() {
    const port = await freePort();
    const child = spawn(process.execPath, ["--import", "tsx", "server/src/index.ts"], {
      cwd: root, stdio: "ignore",
      env: { ...process.env, NODE_ENV: "test", PORT: String(port), TMS_BASE_URL: tms.baseUrl, TMS_API_KEY: "crash-key", TMS_API_KEYS: "", OPENAI_API_KEY: "", POLL_ENABLED: "false", VOICE_ENABLED: "false", EVAL_HOOKS: "true", RECOVER_AFTER_SEC: "1", LOG_LEVEL: "silent" },
    });
    children.push(child);
    const base = `http://127.0.0.1:${port}`;
    await until(async () => (await fetch(`${base}/api/health`)).ok);
    const post = async (url: string, body: object) => (await fetch(base + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<{ conversation_id: string; messages: { text: string }[] }>;
    return { child, post };
  }

  for (const [fault, story] of [["hang_after_apply", "the TMS had already booked it"], ["hang_before", "the TMS never saw it"]] as [Fault, string][]) {
    it(`${story}: booked exactly once, and the customer still gets the confirmation`, async () => {
      const made = await (await fetch(`${tms.baseUrl}/v1/sandbox/ndr`, { method: "POST", body: JSON.stringify({ reason_code: "CUSTOMER_NOT_REACHABLE", language: "en" }) })).json() as { awb: string };
      awbs.push(made.awb);
      // earlier runs left rows for the same made-up AWB: only this conversation counts
      const a = await boot();
      const { conversation_id: id } = await a.post("/api/eval/conversations", { awb: made.awb, tms_api_key: "crash-key" });
      // the last day on offer is never a Sunday and never over, whatever day this runs
      const day = new Date(`${validDates().at(-1)!}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
      const asked = await a.post(`/api/eval/conversations/${id}/messages`, { text: `${day} morning` });
      expect(asked.messages[0]!.text).toMatch(/^To confirm/);

      tms.queueFaults(fault);
      const hung = new Promise<void>((ok) => { tms.onHang = ok; });
      const lost = a.post(`/api/eval/conversations/${id}/messages`, { text: "yes" }).catch(() => "connection lost");
      await hung;
      a.child.kill("SIGKILL");
      expect(await lost).toBe("connection lost");
      const mid = (await store.getConversation(id))!;
      expect(mid.status).toBe("active"); // it died before it could record anything
      expect((await store.listWrites({ awb: made.awb })).filter((w) => w.conversationId === id).map((w) => w.status)).toEqual(["pending"]);

      await boot();
      const after = await until(async () => { const c = await store.getConversation(id); return c?.status === "resolved" ? c : null; });
      expect(after.outcome).toBe("reattempt");
      expect(tms.appliedFor(made.awb, "reattempt")).toHaveLength(1);
      expect((await store.listWrites({ awb: made.awb })).filter((w) => w.conversationId === id).map((w) => w.status)).toEqual(["applied"]);
      const said = (await store.listMessages(id)).filter((m) => m.role === "agent" && /^Done!/.test(m.text));
      expect(said).toHaveLength(1);
      expect((await store.listMessages(id)).filter((m) => m.role === "customer" && m.text === "yes")).toHaveLength(1);
    });
  }
});
