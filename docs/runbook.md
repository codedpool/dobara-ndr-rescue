<a href="../README.md"><img src="../client/public/icon.svg" width="44" alt="Dobara"></a>

# Runbook

[README](../README.md) | [Architecture](../ARCHITECTURE.md) | [Discovery](discovery.md) | **Runbook** | [TMS notes](tms-notes.md) | [Eval results](evals/README.md)

For whoever keeps Dobara running. Each section is something that happens, what the service already does about
it, and what you do. SQL is for Postgres (Neon); run it in the Neon SQL editor or `psql "$DATABASE_URL"`.

> [!IMPORTANT]
> **Fix shipments through the ops console, not the database.** Console actions go through the same ledger as the bot
> (look first, idempotency key, read-back), so they can't double-write or overwrite a return. Edit tables by hand only
> where a section below says so.

## What do you need?

| Something is wrong | A routine job |
|---|---|
| [The TMS is failing](#the-tms-is-failing-5xx-timeouts-429) | [Deploy and roll back](#deploy-and-roll-back) |
| [Writes are stuck](#stuck-writes) | [Change what the agent may do for a brand](#change-what-the-agent-may-do-for-a-brand) |
| [A customer says we booked the wrong slot](#a-customer-says-we-booked-the-wrong-slot) | [Stop messages to someone who asked by phone or email](#someone-asks-to-stop-messages-outside-the-chat) |
| [The model is down, slow or over budget](#model-problems-openai-down-slow-or-the-budget-is-used-up) | [Erase a customer's data](#personal-data) |
| [Calls aren't going out, or sound wrong](#voice-calls) | [Rotate secrets](#rotate-secrets) |
| [The service restarted or crashed](#restarts-and-crashes) | [Replay NDRs](#replay-ndrs) |
| [An alert fired](#log-lines-worth-alerting-on) | [Run a second instance](#scaling) |

## At a glance

| What | Where and how |
|---|---|
| Runs as | One Docker container ([Dockerfile](../Dockerfile)): API, workers and the built UI in one Node process |
| Hosting | Render free web service, Ohio ([render.yaml](../render.yaml)); Neon Postgres, us-east-2 (same region) |
| Health | `GET /api/health` → `{"ok":true}`; the image has a `HEALTHCHECK` on it; UptimeRobot pings it every 5 minutes |
| Console | `/console` (password `CONSOLE_PASSWORD`), metrics at `/console/metrics`, brand rules at `/console/brands` |
| Logs | JSON lines (pino) on stdout; phone numbers, emails and other PII are redacted before they are written |
| Settings | [.env.example](../.env.example), every variable with its default |
| Background loops | Poll NDRs every 60 s · drain inbox every 5 s · reminders and calls every 30 s · unanswered turns every 15 s · reconcile writes every 2 min. All but polling pause when nothing is happening ([why](../ARCHITECTURE.md#life-of-an-ndr)) |

## Deploy and roll back

0. **First time only.** In Render, New → Blueprint → this repo. [render.yaml](../render.yaml) creates the
   service (free, Ohio, Docker, health check on `/api/health`) and asks for the secrets: `DATABASE_URL`
   (Neon's pooled URL), `OPENAI_API_KEY`, `TMS_API_KEY`, `CONSOLE_PASSWORD`, and for voice calls `CARTESIA_API_KEY`
   and `RUMIK_API_KEY`. `SESSION_SECRET` is generated.
1. **Build.** Push to the main branch; once CI passes on the commit, Render builds the Dockerfile. To check locally:
   `docker build -t dobara . && docker run --env-file .env -p 8080:8080 dobara`.
2. **Migrate.** Migrations run automatically at startup (`server/drizzle/`). A failed migration stops the boot;
   the old deploy keeps serving.
3. **Check.** After a deploy, confirm the health check is green and the `ready` log line is there (it shows
   whether eval hooks, workers and polling are on). Then check the end to end path:
   `cd server && node --env-file=../.env ../node_modules/tsx/dist/cli.mjs scripts/live-check.ts --url=https://<host>`
   (needs `EVAL_HOOKS=1` on the server). It creates a few sandbox NDRs and uses about 3 model calls.
4. **Roll back.** Use Render's Rollback to the previous deploy. Migrations only add things, so older code runs
   on a newer schema. If a migration ever drops or renames something, it must ship in two deploys, with the code
   change first.

**Shutdown is graceful:** on SIGTERM the workers stop taking new work and in-flight turns finish. A turn cut off
anyway is picked up again within a minute, with the same idempotency key (see "Restarts and crashes").

> [!NOTE]
> **The Render free tier sleeps after 15 idle minutes.** UptimeRobot's ping keeps it awake. While it sleeps, nothing
> polls and no reminders go out; they catch up on wake, because reminders are stored with a due time.

> [!WARNING]
> **Keep an eye on two monthly allowances.** Neon: 100 compute hours a project; when they run out the database stops
> until the next month (Neon console → project → usage). Render: 750 free hours a workspace, shared by every free
> service in it.

## The TMS is failing (5xx, timeouts, 429)

**What the service already does:**
- **Retries.** Every call retries up to 5 times with jittered backoff, and honours `Retry-After` on a 429.
- **Priority for customers.** Live customer turns jump the queue ahead of polling, and 8 of the 26 requests a minute are
  kept for them.
- **Deadline.** A turn that can't finish its TMS work within 25 s tells the customer a person will follow up.
  The conversation goes to the console as **Needs a person**, with the reason.
- **No double writes.** A write whose response was lost is checked by reading the shipment back, never blindly
  re-sent.

**What you do:**
1. Look for these log lines: `turn ran past its budget`, `pincode lookup failed`, `could not start conversation;
   will retry`, and timeline events `tms_write_failed`.
2. Nothing else while it lasts. Polling resumes on its own, and inbox rows that failed are retried, up to 5
   attempts each.
3. When the TMS is back, work the **Needs a person** queue in the console: take over, check the shipment, act.
   Then check for stuck writes (next section).

Our own rate is capped at 26 requests a minute per key. A burst of 429s means something else is using the same
key, or several instances are running (see "Scaling").

## Stuck writes

A write is `pending` (recorded, outcome not known yet) or `unknown` (the TMS may or may not have applied it). The
reconciler re-reads the shipment for these every 2 minutes and marks them `applied` when the TMS shows the change. One
that hasn't shown up after 6 hours is marked `rejected`, "never reached the TMS".

```sql
-- writes not settled for 10+ minutes
select id, awb, action, status, attempts, error, created_at
from tms_writes
where status in ('pending', 'unknown') and created_at < now() - interval '10 minutes'
order by created_at;
```

For each row:
1. Read the shipment: `GET /v1/shipments/{awb}` with the TMS key.
2. **The change is there:** the reconciler will settle it within 2 minutes. Its key hash is on the
   conversation. If it doesn't, the conversation's TMS key no longer works (see "Rotate secrets").
3. **The change is not there:** the write never landed. Make the change from the console's action panel on that
   conversation; it uses a new idempotency key. Then mark the old row so it stops being retried:
   ```sql
   update tms_writes set status = 'rejected', error = 'not applied; redone by hand from the console', updated_at = now()
   where id = '<id>';
   ```

> [!CAUTION]
> Never re-send a write with `curl` using its old idempotency key and a different body. The TMS silently replays the old
> result.

## A customer says we booked the wrong slot

1. **Find it.** Console → search the AWB. Read the transcript next to the timeline.
2. **Was it confirmed?** Every write follows a confirm-back. The transcript shows the exact day and slot read back
   ("Wed 23 Dec, evening. Is that right?") and the customer's reply. The **TMS writes** panel shows what was sent
   and whether it was a replay or a read-back.
3. **Fix it first.** Take over, agree the right slot with the customer in the chat, and use **Re-attempt** in the
   action panel. It is a new decision with a new key; the TMS takes the latest one.
4. **Find the cause.** Was it a misread (the read-back was wrong and the customer said yes anyway), a customer
   change of mind after confirming, or a TMS problem (the shipment shows something other than what we sent)?
5. **If we misread it,** copy the customer's messages into `server/eval/heldout.jsonl` as a new case with the right
   gold label. Run `npm run eval:llm -- --set=heldout` to confirm it fails, then fix the general cause rather than
   that one phrasing, and run every set before shipping. The safety suite and the held-out sets are what
   keep a fix from breaking something else.

## Someone asks to stop messages outside the chat

STOP inside the chat is automatic. For a request by phone or email, block the number by hand. Polled customers
are matched on a hash of their phone number's last 10 digits:

```bash
node -e 'const c=require("crypto");const d=process.argv[1].replace(/\D/g,"").slice(-10);console.log(c.createHash("sha256").update("ndr|"+d).digest("hex").slice(0,32))' "<phone>"
```

```sql
insert into suppressions (phone_hash, awb, reason) values ('<hash>', '<any AWB of theirs>', 'manual')
on conflict do nothing;
```

Then close their open conversations from the console. Every send path checks suppressions before sending,
reminders included. Also mark the shipment opted out in the TMS, so other systems know:

```bash
curl -X POST "$TMS_BASE_URL/v1/shipments/<awb>/opt-out" -H "Authorization: Bearer $TMS_API_KEY" \
  -H "Idempotency-Key: manual-optout-<awb>" -H "Content-Type: application/json" -d '{}'
```

## Model problems (OpenAI down, slow, or the budget is used up)

- **Down or slow:** the agent reads messages with its rules (the "Rules only" column in [eval results](evals/README.md) shows how well). STOP and
  yes/no never needed the model. Logs show `understanding call failed`.
- **Budget:** spend is capped at `LLM_BUDGET_USD`. The running total is reloaded from the database at startup, so
  restarts don't reset it. It only knows spend recorded in this database: calls made from a laptop (evals, local
  runs) are not in it, which is why [render.yaml](../render.yaml) sets the cap below what the key holds.
  ```sql
  select round(sum(cost_usd)::numeric, 4) as usd, count(*) as calls, round(avg(latency_ms)) as avg_ms from llm_calls;
  ```
  To raise it, set a new `LLM_BUDGET_USD` and redeploy.
- **Quality dropped** (the needs-a-person queue grows, or more "Sorry, I didn't quite get that" in transcripts):
  run `npm run eval:llm -- --set=heldout-v2` against the current model and compare with
  [the last report](evals/heldout-v2-llm.md).

## Voice calls

- **Nobody is being called.** Check, in order: `CARTESIA_API_KEY` is set (no key, no calls); `VOICE_ENABLED` is 1; the
  brand has calls on; it is between 10:00 and 21:00 IST; the day's 100 answered calls (`VOICE_CALLS_PER_DAY`) aren't
  used up. The agent only calls after an unanswered reminder.
- **Hindi or English sounds different.** Rumik is failing and Cartesia is speaking instead. Check the Rumik key and
  balance.
- **The agent mishears.** The transcript in the console shows what it heard. Nothing is booked without a read-back.
- **Turn it off** for everyone with `VOICE_ENABLED=0` and a redeploy, or for one brand at `/console/brands`.

```sql
select status, end_reason, count(*) from calls where created_at > now() - interval '1 day' group by 1, 2;
```

## Change what the agent may do for a brand

Use `/console/brands`. A change applies to the next message, in open conversations too, and records who made it. If a
brand asks for something to stop at once (say, returns), switch that action off: customers who ask for it go to the
desk, where a person can still do it.

**If the agent is booking wrong slots,** switch on "Hold each booking for approval". From then on every yes lands in the
queue as "Booking waiting for approval": read the chat, then press *Approve and book*, or take over and agree another
slot. The customer is told only once it is booked.

## Personal data

- **What we hold:** name, phone, address and the transcript, in Postgres. Call audio is never stored.
- **Who else sees it:** OpenAI reads chat messages with phones, emails, ids and the full name masked. On a call, the
  audio goes to Cartesia and OpenAI unmasked, and the agent's words go to Rumik or Cartesia.
- **How long:** nothing is deleted automatically yet. We suggest 90 days after a conversation closes, to be agreed
  with legal under the DPDP Act. STOP records must be kept: they hold only a hash, and deleting one would start the
  messages again.
- **A customer asks to be erased.** Close the conversation in the console, then blank the text. Bookings keep their
  AWB:
  ```sql
  begin;
  update messages set text = '[erased]' where conversation_id = '<id>';
  update conversations set customer_name = '[erased]', customer_phone = '' where id = '<id>';
  commit;
  ```
  The original NDR in `ndr_inbox.payload`, the address in `tms_writes` and `conversations.state`, and the detail in `timeline_events` for that
  AWB need the same treatment.

## Rotate secrets

| Secret | Steps | Side effects |
|---|---|---|
| `OPENAI_API_KEY` | Set the new key, redeploy | None |
| `CARTESIA_API_KEY`, `RUMIK_API_KEY` | Set the new key, redeploy | A call in progress drops; the chat carries on |
| `DATABASE_URL` | Reset the Neon password, set the new URL, redeploy | A few seconds of failed requests during the switch |
| `CONSOLE_PASSWORD` | Set, redeploy | Existing console sessions stay valid up to 12 h. To end them now, rotate `SESSION_SECRET` too |
| `SESSION_SECRET` | Set a new random value (`openssl rand -hex 32`), redeploy | Logs everyone out of the console **and invalidates every customer chat link** (links last 7 days). Customers who open an old link see "link expired". Avoid while conversations are active, or re-send links from the console |
| `TMS_API_KEY` | See below | Conversations keep the key they started with |

**TMS key.** Each conversation stores the key it was started with, so a grader's key is used for that grader's
writes. After switching the env var, move open conversations onto the new key, or their writes will fail once
the old key is revoked:

```bash
node -e 'console.log(require("crypto").createHash("sha256").update(process.argv[1]).digest("hex").slice(0,16))' "<key>"
```

```sql
update conversations set tms_api_key = '<new key>', tms_key_hash = '<new hash>', updated_at = now()
where tms_key_hash = '<old hash>' and status = 'active';
```

Inbox rows are tracked per key hash. The new key starts polling afresh, and inbox entries
are unique by NDR id, so nothing gets a second conversation.

## Replay NDRs

The inbox records every NDR seen, and its status: `new`, `claimed`, `done`, `failed` or `skipped`.

```sql
select status, count(*) from ndr_inbox group by status;
select ndr_id, awb, attempts, last_error from ndr_inbox where status = 'failed' order by received_at desc limit 50;
```

- **Retry failed rows** once the cause is fixed. The drain picks them up within seconds; an NDR that already has a
  conversation is marked done, not started twice:
  ```sql
  update ndr_inbox set status = 'new', attempts = 0, claimed_until = null, last_error = null where status = 'failed';
  ```
- **`skipped`** means the shipment was no longer an NDR, or the customer had opted out. That is correct; leave it.
- **NDRs missing entirely:** every poll reads the newest page and two older ones, so a missed NDR shows up within about 20 minutes
  as long as the TMS still lists it as open.

## Restarts and crashes

What survives a restart:
- **Conversations and messages** are in Postgres.
- **A turn cut off halfway** is run again after 45 seconds (`RECOVER_AFTER_SEC`), with the same idempotency key, so nothing
  is booked twice. The timeline shows `turn_resumed`. After three tries it goes to the desk.
- **Writes** recorded as `pending` are reconciled.
- **Inbox claims** return after their 2-minute lease.
- **Reminders** go out when due.
- **Human takeover leases** stay until they expire; then the bot, or the queue, gets the conversation back.
- **Model spend** is reloaded.

What doesn't: a voice call in progress drops (what was said is in the chat), and the in-memory rate limiters reset. After a restart the TMS limiter starts empty, so the first minute can
draw a few 429s if the previous minute was busy; those are retried using `Retry-After`. Public chat and demo
limits also start over.

## Scaling

One instance is the supported setup. Conversation locks and rate limiters are in-process, so a second instance
could let two turns of one conversation interleave, and the two instances together could exceed the TMS rate
limit. Before running two:
- **Locks:** move the conversation lock to Postgres advisory locks.
- **Limiter:** move the TMS limiter to Postgres or Redis.

The inbox drain already works safely with several workers (`FOR UPDATE SKIP LOCKED`).

## Log lines worth alerting on

| Message | Meaning | Do |
|---|---|---|
| `worker run failed` | A background loop threw; the next run retries | Look at `err`; repeated = investigate |
| `turn ran past its budget` | A customer waited over 25 s | TMS or model slow; check both |
| `reply blocked by the money-promise check` | A reply contained money words and was replaced by a hand-off | Should never happen; read the conversation and fix the template |
| `understanding call failed` | Model call failed; rules answered | Fine occasionally; many = OpenAI trouble |
| `could not start conversation; will retry` | An NDR could not be started | Usually the TMS; check `ndr_inbox.last_error` |
| `CONSOLE_PASSWORD is not set` | Console is open to anyone | Set it before going live |
