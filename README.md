# Dobara: NDR rescue agent

[![ci](https://github.com/codedpool/dobara-ndr-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/codedpool/dobara-ndr-rescue/actions/workflows/ci.yml)

*Dobara* is Hindi for "again": the second delivery attempt that goes through.

An agent that saves failed cash-on-delivery shipments for Dellivery. It picks up each failed delivery (NDR) from
the TMS and messages the customer in English, Hindi, Hinglish or Tamil. It finds out what went wrong and fixes it:
a new delivery slot, a corrected address with a pincode check, a switch to online payment, or a return when the
customer refuses. The result is written back to the TMS exactly once, even when the TMS loses responses. An ops
console shows every conversation live and lets a person take over.

> **Status:** built and tested locally; not deployed yet. The live URL and demo link will go here.

## What it does, by milestone

| Brief | How |
|---|---|
| **M1 Discovery** | [docs/discovery.md](docs/discovery.md): users, success metrics with targets, scope, decisions, risks, week-1 plan |
| **M2 TMS integration** | Polls open NDRs into an idempotent inbox; 26 req/min per key with priority lanes so live chats go first; retries with backoff and `Retry-After`; typed responses |
| **M3 Conversation agent** | Opener per failure reason in the customer's language; collects slot, address (house, landmark, serviceable pincode), prepaid or return; confirms back before acting; one reminder, then ops; polite close on refusal or abuse |
| **M4 Write-back** | Every write: look at the shipment first, record intent, send with an idempotency key, settle a lost response by reading the shipment back, reconcile leftovers. Never writes over a return |
| **M5 Ops console** | Live queue with filters, transcript, shipment timeline, TMS writes; take over and reply as support; human actions through the same rules; metrics with cost per rescued shipment |
| **M6 Safety** | PII masked before the model and in logs; replies are templates and a final screen blocks money words; STOP is handled by rules before the model and stops every outbound path |
| **Bonus** | Pincode serviceability check; replies in Tamil and Devanagari script; a public demo where you play the customer |

How each part works and why: [docs/architecture.md](docs/architecture.md). Running it in production, from stuck
writes to rotating keys: [docs/runbook.md](docs/runbook.md).

## Grader hooks

Set `EVAL_HOOKS=1`.

```http
POST /api/eval/conversations
{"awb": "DLV...", "tms_api_key": "..."}
→ {"conversation_id": "…", "messages": [{"text": "…"}]}

POST /api/eval/conversations/{id}/messages
{"text": "kal shaam ko aa jao"}
→ {"messages": [{"text": "…"}]}
```

- **Start** reads the NDR from the TMS with the key it is given. A retried start for a conversation nobody has
  answered yet returns the same conversation.
- **Messages** answers only after the agent has finished acting, TMS write included. If the TMS loses the response
  to a write that succeeded, the agent reads the shipment back instead of writing again. The customer is told
  "done" only once the TMS has the change.
- **Outside the contract**: `POST …/{id}/tick` simulates a customer who never answers (reminder, then hand-off), and
  `GET …/{id}` returns status and outcome.
- Hooks only drive conversations they started.

## Results

Conversations replayed through the real orchestrator against a fake TMS; the score is what reached the TMS and how
the conversation ended.

| Set | Conversations | With the model | Rules only |
|---|---:|---:|---:|
| Public samples | 300 | 100% | 73.0% |
| Held-out v1, written from the brief alone | 186 | 100% (79.0% before fixes) | 60.8% |
| Held-out v2, scored once on first sight | 132 | **97.7%** (100% after fixes) | 40.2% |

- **The honest number is v2's first run.** Nobody on the build side saw those conversations before it was scored.
  The held-out sets cover what the samples never vary: weekday names, clock times, typos, emojis, Tamil typed in
  Latin letters, Sunday requests, changed minds, unserviceable pincodes and prompt injection.
- **No reply has ever mentioned a refund, discount or free delivery**, in any set or run.
- **Live check** against the real TMS sandbox: 12 of 12 checks pass. It covers per-shipment STOP on the shared
  sandbox phone, a Hinglish re-attempt written to the TMS, and Tamil script replies.
- **Model cost** is about $0.00015 per conversation (the 300 samples cost $0.046). The rules-only column is the
  fallback the agent uses when the model is down or over budget.

Reports: [docs/eval-llm.md](docs/eval-llm.md), [docs/eval-heldout-llm.md](docs/eval-heldout-llm.md),
[docs/eval-heldout-v2-llm.md](docs/eval-heldout-v2-llm.md) and their `-rules` versions.

## Run it

Needs Node 22+. Postgres is optional; without `DATABASE_URL` everything runs in memory.

```bash
npm install
cp .env.example .env        # set TMS_API_KEY and OPENAI_API_KEY at least

npm run dev                 # API on :8080 (tsx watch)
npm run dev:client          # UI on :5173, proxies /api to :8080
```

The UI routes: `/` demo (be the customer), `/console` ops desk, `/console/metrics`, and `/c/<token>` customer chat
links. Production is one process serving the built client:

```bash
npm run build && npm start  # http://localhost:8080
```

Or as the container that gets deployed (one image: API, workers and UI; migrations run at startup):

```bash
docker build -t dobara .
docker run --env-file .env -p 8080:8080 dobara
```

### Tests and evals

```bash
npm test                                         # 223 tests, no network
npm run typecheck
PG_TEST=1 DATABASE_URL=postgres://... npm test   # also runs the store tests on Postgres (232)

cd server
npm run eval                                     # samples, rules only, free
npm run eval -- --set=heldout-v2                 # a held-out set
npm run eval:llm -- --set=heldout                # with the model (about $0.04 per run)
npm run eval:llm -- --only=CONV050 --dump=f.json # rerun cases, keep failing transcripts
npm run live-check                               # real TMS sandbox through the hooks
```

### Configuration

Every setting, with its default, is in [.env.example](.env.example). The ones that matter in production:

| Variable | Why |
|---|---|
| `DATABASE_URL` | Postgres; migrations run at startup |
| `TMS_API_KEY`, `OPENAI_API_KEY` | TMS access; without OpenAI the agent runs on rules |
| `CONSOLE_PASSWORD`, `SESSION_SECRET` | Console login, and signing for sessions and chat links |
| `EVAL_HOOKS=1` | Turns the grader hooks on |
| `TRUST_PROXY=1` | Behind Render's proxy, so per-IP limits see real clients |
| `LLM_BUDGET_USD` | Hard spend cap; past it the agent falls back to rules |

## Layout

```
server/
  src/agent/       dialogue state machine, understanding, dates, templates, safety, PII
  src/tms/         TMS client, rate limiter, write ledger, read-back checks
  src/workers/     NDR polling and inbox, reminders, reconciliation
  src/routes/      grader hooks, ops console API, customer chat and demo
  src/store/       Postgres and in-memory stores behind one interface
  src/db/          Drizzle schema; migrations in server/drizzle/
  eval/            held-out conversation sets
  scripts/         eval runner, live sandbox check
  tests/           Vitest suites, fake TMS
client/src/        React: console, metrics, chat, demo
docs/              discovery, architecture, runbook, TMS notes, eval reports
```

## Not done yet

- Deployment. CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every push and pull request: typecheck, the tests on a fresh Postgres, the build, and a Docker build with a health check. It spends nothing on the model or the TMS.
- Per-brand rules: the hook and table exist, but nothing is configured, so every brand allows every action.
- One process only: the conversation lock and the rate limiters are in memory. That fits the brief's volume;
  [architecture.md](docs/architecture.md#choices-and-their-limits) says what changes for more instances.
- The TMS rejecting Sundays hasn't been seen in the sandbox yet. The agent enforces it either way.
- The outbound voice call (bonus) is not built.
