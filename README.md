# Dobara: NDR rescue agent

[![ci](https://github.com/codedpool/dobara-ndr-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/codedpool/dobara-ndr-rescue/actions/workflows/ci.yml)

*Dobara* is Hindi for "again": the second delivery attempt that goes through.

An agent that saves failed cash-on-delivery shipments for Dellivery. It picks up each failed delivery (NDR) from
the TMS and messages the customer in English, Hindi, Hinglish or Tamil. It finds out what went wrong and fixes it:
a new delivery slot, a corrected address with a pincode check, a switch to online payment, or a return when the
customer refuses. The result is written back to the TMS exactly once, even when the TMS loses responses. An ops
console shows every conversation live and lets a person take over.

**Live:** https://dobara-ndr-rescue.onrender.com. Pick "customer" to play the person whose parcel didn't arrive, or
"agent" for the ops desk.

## Test login

| Where | Login |
|---|---|
| Customer side: `/`, `/try` and the chat links | None |
| Ops console: [`/console`](https://dobara-ndr-rescue.onrender.com/console) | Any name (it is shown on what you do), password `Dobara@123` |

The password is public on purpose: the console holds sandbox shipments only.

## Feature status

Everything in the brief is built and working on the live link.

| Brief | Status | How |
|---|---|---|
| **M1 Discovery** | Done | [docs/discovery.md](docs/discovery.md): users, success metrics with targets, scope, decisions, risks, week-1 plan |
| **M2 TMS integration** | Live | Polls open NDRs into an idempotent inbox; 26 req/min per key, 8 of them reserved for live chats; retries with backoff and `Retry-After`; typed responses |
| **M3 Conversation agent** | Live | Opener per failure reason in the customer's language; collects slot, address (house, landmark, serviceable pincode), prepaid or return; confirms back before acting; one reminder, one voice call, then ops; polite close on refusal or abuse |
| **M4 Write-back** | Live | Every write: look at the shipment first, record intent, send with an idempotency key, settle a lost response by reading the shipment back, reconcile leftovers. Never writes over a return |
| **M5 Ops console** | Live | Live queue with filters, transcript, shipment timeline, TMS writes; take over and reply as support; human actions through the same rules; metrics with cost per rescued shipment |
| **M6 Safety** | Live | PII masked before the model and in logs; replies are templates and a final screen blocks money words; STOP is handled by rules before the model and stops every outbound path |
| **Bonus: voice call** | Live | A customer who stays silent after the reminder gets a call from the agent, in the browser, in their language. They can talk, type or decline. It runs the same dialogue, rules and ledger as the chat |
| **Bonus: pincode check** | Live | An address is only accepted once the TMS calls its pincode serviceable; the desk sees the same check as it types |
| **Bonus: scripts** | Live | Replies in Tamil and Devanagari script, following whichever script the customer writes in |
| **Good to have** | Live | Per-brand tone, languages, allowed actions and calls, with a live preview at `/console/brands`; an eval harness with confidence ranges and cost per rescue |

How each part works and why: [ARCHITECTURE.md](ARCHITECTURE.md), with the diagram, data model and trade-offs. Running it in production, from stuck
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

| Set | Conversations | First sight | Now | Rules only |
|---|---:|---:|---:|---:|
| Public samples | 300 | | 100% | 73.0% |
| Held-out v1 | 186 | 79.0% | 100% | 64.0% |
| Held-out v2 | 132 | 97.7% | 100% | 65.2% |
| Held-out v3 | 140 | 87.9% | 99.3% | 62.9% |
| Held-out v4 | 100 | 92.0% | 98.0% | 50.0% |
| Held-out v5 | 80 | **98.8%** | | 52.5% |

"Correct" means the right action, the right details (day, slot, house, landmark, pincode) and the required behaviour, such
as one confirmation after STOP.

- **The honest number is v5's first run: 98.8%, with a 95% interval of 93.3% to 99.8%.** Each held-out set was written
  from the brief alone, without access to the agent's code, and scored once before anyone read it. After that its
  failures were fixed at the cause, so the "Now" column is no longer blind. v5 has had no fixes.
- **What the sets cover that the samples don't:** spoken day names, clock times, typos, Tamil in Latin letters, relatives
  answering, changed minds, corrected addresses, unserviceable pincodes and prompt injection.
- **Cost per rescued shipment is about ₹0.70** against the brief's ₹10: model spend plus ₹0.12 and GST per message. The
  message rate is an assumption. A voice call adds about ₹0.50.
- **No reply has ever mentioned a refund, discount or free delivery**, in any set or run.
- **Live check** against the real TMS sandbox: 12 of 12 checks pass. It covers per-shipment STOP on the shared
  sandbox phone, a Hinglish re-attempt written to the TMS, and Tamil script replies.
- **Model cost** is about $0.00015 per conversation (the 300 samples cost $0.03 to $0.05). The rules-only column is the
  fallback the agent uses when the model is down or over budget.

Reports: [docs/eval-llm.md](docs/eval-llm.md), [docs/eval-heldout-llm.md](docs/eval-heldout-llm.md),
[v5's first run](docs/eval-heldout-v5-llm-first-run.md) and the other `docs/eval-*` files. Each has a confusion matrix,
95% intervals and the cost.

## Run it

Needs Node 22+. Postgres is optional; without `DATABASE_URL` everything runs in memory.

```bash
npm install
cp .env.example .env        # set TMS_API_KEY and OPENAI_API_KEY at least

npm run dev                 # API on :8080 (tsx watch)
npm run dev:client          # UI on :5173, proxies /api to :8080
```

The UI routes: `/` landing page, `/try` demo (be the customer), `/console` ops desk, `/console/metrics`,
`/console/brands`, and `/c/<token>` customer chat links. Production is one process serving the built client:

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
npm test                                         # 444 tests, no network
npm run typecheck
PG_TEST=1 DATABASE_URL=postgres://... npm test   # adds the store tests and the kill test on Postgres

cd server
npm run eval                                     # samples, rules only, free
npm run eval -- --set=heldout-v2                 # a held-out set
npm run eval:llm -- --set=heldout                # with the model (about $0.04 per run)
npm run eval:llm -- --repeat=3                   # every conversation three times, to see what is luck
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
| `CARTESIA_API_KEY`, `RUMIK_API_KEY` | Voice calls. Without the first there are no calls and silence goes from the reminder straight to ops |

## Layout

```
server/
  src/agent/       dialogue state machine, understanding, dates, templates, safety, PII
  src/tms/         TMS client, rate limiter, write ledger, read-back checks, pincode directory
  src/voice/       calls: listening, speaking, turn taking, cost
  src/workers/     NDR polling and inbox, reminders, calls, reconciliation, crash recovery
  src/routes/      grader hooks, ops console API, customer chat and demo
  src/store/       Postgres and in-memory stores behind one interface
  src/db/          Drizzle schema; migrations in server/drizzle/
  eval/            held-out conversation sets
  scripts/         eval runner, live sandbox check
  tests/           Vitest suites, fake TMS
client/src/        React: landing page, demo, chat and call, console, metrics, brand rules
ARCHITECTURE.md    design, diagram, data model, trade-offs
docs/              discovery, runbook, TMS notes, eval reports
```

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every push and pull request: typecheck, the tests on
a fresh Postgres, the build, and a Docker build with a health check. Render deploys a commit only once CI passes. It
spends nothing on the model or the TMS.

## AI usage log

| Where | What AI did |
|---|---|
| Building it | An AI coding assistant was used throughout. It wrote most of the code, tests, docs and artwork, under my direction |
| My part | Set the scope and priorities, chose between the options it proposed, directed the design, deployed the app and tested it by hand. That testing found bugs such as "cod" being misread and the call agent hearing its own voice |
| Inside the product | OpenAI models read customer messages into a fixed form and transcribe calls; Cartesia and Rumik handle speech. No model writes a reply: every one is a template |

## Known limits

- One process only: the conversation lock and the rate limiters are in memory. That fits the brief's volume;
  [ARCHITECTURE.md](ARCHITECTURE.md#trade-offs) says what changes for more instances.
- Calls ring in the customer's browser, on the chat link. Ringing a real phone number needs a telephony provider;
  [ARCHITECTURE.md](ARCHITECTURE.md#voice-calls) says where it plugs in.
- Hindi and Tamil templates have not been reviewed by a native speaker.
- After ten quiet minutes the database is left to sleep, so the first message after a lull takes a little longer.
- Nothing is deleted automatically; the [runbook](docs/runbook.md#personal-data) has the query and the retention we suggest.
