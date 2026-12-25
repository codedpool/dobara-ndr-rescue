<a href="README.md"><img src="client/public/icon.svg" width="44" alt="Dobara"></a>

# Architecture

[README](README.md) | **Architecture** | [Discovery](docs/discovery.md) | [Runbook](docs/runbook.md) | [TMS notes](docs/tms-notes.md) | [Eval results](docs/evals/README.md)

How Dobara, the NDR rescue agent, is put together, and why. In short:

- One Node process holds a deterministic dialogue state machine.
- A language model only reads customer messages into a fixed form. It never writes a reply.
- Every TMS write goes through a ledger that can survive a lost response.

| To understand | Read |
|---|---|
| The parts and how they connect | [Shape of the system](#shape-of-the-system) |
| What happens to a failed delivery | [Life of an NDR](#life-of-an-ndr) |
| What happens to a reply, and what the model may do | [Life of a customer message](#life-of-a-customer-message) |
| Why nothing is booked twice | [Write-back](#write-back) |
| How the brief's rules are enforced | [Safety layers](#safety-layers) |
| Calls, brands and the desk | [Voice calls](#voice-calls), [Brand rules](#brand-rules), [Ops console](#ops-console-and-human-takeover) |
| What is stored | [Data model](#data-model) |
| What breaks, and what we gave up | [Failure modes](#failure-modes), [Trade-offs](#trade-offs) |
| How it is tested | [Testing](#testing) |

## Shape of the system

```mermaid
flowchart LR
  TMS[(Mock TMS<br/>30 req/min per key<br/>~8% 5xx)]
  subgraph Server [Node 22 · Fastify · one process]
    Poll[Poller + inbox drain] --> Orch
    Hooks[Grader hooks<br/>/api/eval] --> Orch
    Chat[Customer chat<br/>/api/chat] --> Orch
    Console[Ops console API<br/>/api/console] --> Orch
    Voice[Voice call<br/>/api/call] --> Orch
    Brands[Brand rules] --> Dlg
    Orch[Orchestrator<br/>per-conversation lock] --> Und[Understand<br/>mask → model → form]
    Orch --> Dlg[Dialogue state machine<br/>templates only]
    Dlg --> Ledger[Write ledger<br/>idempotency + read-back]
    Ledger --> Client[TMS client<br/>limiter, retries, deadlines]
    Orch --> Events[SSE fan-out]
  end
  Client <--> TMS
  Poll <--> Client
  Und <--> LLM[(OpenAI)]
  Voice <--> Speech[(Rumik · Cartesia<br/>OpenAI transcribe)]
  Orch <--> DB[(Postgres / Neon)]
  Events --> UI[React client:<br/>console, chat, calls, demo]
  classDef outside fill:#f7dc2b,stroke:#14245e,color:#14245e
  classDef core fill:#1f3a93,stroke:#14245e,color:#ffffff
  classDef part fill:#e6ecfb,stroke:#1f3a93,color:#14245e
  style Server fill:none,stroke:#6f8fe0,stroke-width:2px
  class TMS,LLM,Speech,DB,UI outside
  class Orch,Dlg,Ledger core
  class Poll,Hooks,Chat,Console,Voice,Brands,Und,Client,Events part
```

Yellow is outside the process, dark blue is where decisions are made and written.

| Part | File | Job |
|---|---|---|
| TMS client | [server/src/tms/client.ts](server/src/tms/client.ts) | Typed calls, retries with jittered backoff, `Retry-After`, per-call deadlines, read-back after ambiguous writes |
| Rate limiter | [server/src/tms/limiter.ts](server/src/tms/limiter.ts) | Sliding window, 26 per minute per key, priority lanes: chat 0, reconcile 1, poll 2 |
| Write ledger | [server/src/tms/ledger.ts](server/src/tms/ledger.ts) | Look first, record intent, write with an idempotency key, settle lost responses, reconcile |
| Intake | [server/src/workers/ingest.ts](server/src/workers/ingest.ts) | Poll open NDRs into an inbox; drain the inbox into conversations |
| Orchestrator | [server/src/agent/orchestrator.ts](server/src/agent/orchestrator.ts) | One customer turn end to end; openers, reminders, takeover, human actions |
| Understand | [server/src/agent/understand.ts](server/src/agent/understand.ts) | PII masking, model call with a strict schema, rule fallback, spend cap |
| Dialogue | [server/src/agent/dialogue.ts](server/src/agent/dialogue.ts) | State machine: what to ask, what to confirm, when to write |
| Brand rules | [server/src/agent/brand.ts](server/src/agent/brand.ts) | Tone, languages, allowed actions and calls per brand; validated, cached, logged with who changed them |
| Pincodes | [server/src/tms/pincodes.ts](server/src/tms/pincodes.ts) | Serviceability answers from the TMS, cached per account, shared by the agent and the desk |
| Voice | [server/src/voice/](server/src/voice/) | One call: turn taking, listening, speaking, limits, cost |
| Dates | [server/src/agent/dates.ts](server/src/agent/dates.ts) | Day and slot parsing in four languages; window and Sunday rules |
| Safety | [server/src/agent/safety.ts](server/src/agent/safety.ts), [pii.ts](server/src/agent/pii.ts) | STOP detection, money-promise check, masking and log redaction |
| Store | [server/src/store/](server/src/store/) | `Store` interface with Postgres (Drizzle) and in-memory versions that pass the same contract tests |

## Life of an NDR

1. **Poll.** The TMS returns 50 rows a page whatever we ask for, oldest first. With 2,000 open NDRs a full walk is over
   40 requests, more than a minute's allowance. So every 60 s the poller reads the last page, where new NDRs land, goes
   back from there while it keeps finding new ones, and re-reads two older pages in turn. Each NDR goes into `ndr_inbox`
   keyed on `ndr_id`, so the same NDR seen twice is a no-op.
2. **Drain.** While there may be something queued, every 5 s the drain claims up to 10 inbox rows with `FOR UPDATE SKIP LOCKED` and a lease. If the
   process dies mid-claim, the rows come back after the lease. One poll takes in at most 20 new NDRs
   (`POLL_MAX_NEW_PER_CYCLE`), so a 2,000-row backlog doesn't become 2,000 messages at once.
3. **Open.** A conversation is created and the opener is chosen by reason code and courier remark. The language
   is the TMS preference if set; otherwise the city's usual language plus English (31% of the sample NDRs have
   no preference). Real customers are only messaged between 07:00 and 21:00 IST. Outside that window the opener
   is scheduled for the next morning. The grader's hooks and the demo skip the window.
4. **Silence.** One reminder after 120 minutes. If that goes unanswered too, one voice call between 10:00 and 21:00
   IST. If nobody picks up, the conversation goes to the ops desk as `no_reply` and nothing more is sent. Without
   voice keys, or for a brand with calls off, the reminder is followed by the desk. The grader's conversations are
   never called.

**How fast it can contact people.** Every new NDR costs one shipment read before the first message, because the TMS
list doesn't say whether the customer has opted out. Background work may use 18 of our 26 requests a minute; after
polling, that is about 14 new customers a minute, or 400 in 30 minutes, per TMS key. An `opted_out` field in the NDR
list would remove that read; it is the first thing to ask the TMS team for.

**When nothing is happening.** Neon's free plan gives 100 compute hours a month and suspends the database after five
quiet minutes, so a loop that queries it every few seconds would use the month up in about 17 days. The TMS is still
polled every minute, but from memory: the database is only asked about NDR ids this process hasn't seen. The other
loops run at full speed for 10 minutes after any change to a conversation. Then they ask once when the next reminder,
call or takeover is due and leave the database alone until that moment, looking in once an hour regardless
([doze.ts](server/src/workers/doze.ts)).

The grader's hook `POST /api/eval/conversations` skips steps 1–2. It reads the NDR with the key it is given and
starts the conversation directly. A retried start for a conversation nobody has replied to yet returns the same
conversation, not a second one.

## Life of a customer message

Everything below runs inside a per-conversation lock, so two messages for one conversation never interleave. The
whole turn has a 25 s budget, and the model gets at most half of it.

```mermaid
sequenceDiagram
  participant C as Customer
  participant O as Orchestrator
  participant U as Understand
  participant D as Dialogue
  participant L as Ledger
  participant T as TMS
  C->>O: message
  O->>O: store it · opted out? → silent · human holds the lease? → silent
  O->>U: text + state
  U->>U: STOP rule / fast yes-no / mask PII
  U-->>O: Understanding (intent, day words, slot, address parts)
  O->>D: step(state, understanding, raw text)
  D->>D: ground every field in the raw text · compute dates · route
  alt customer confirmed
    D->>L: write request
    L->>T: GET shipment (look first)
    L->>T: POST with Idempotency-Key
    T-->>L: result, or lost response → read back
  end
  D-->>O: new state + template replies
  O->>O: money-promise screen · persist · SSE to console
  O-->>C: replies
```

### The model's job is narrow

<p align="center"><img src="docs/images/code-decides.png" width="720" alt="The message as a form with the surname and phone inked out. Beside it the code ticks off the date, the pincode and the brand's rule, then picks the Hinglish reply card."></p>

The model fills one form ([schema](server/src/agent/understand.ts)): language, script, intent, the
customer's own day words, slot, house line, landmark, pincode, confidence. It never writes a reply, and a
date it suggests is only a last resort (below).

- **Masked first.** Phones, emails, Aadhaar, PAN, card numbers, UPI ids, OTPs and the customer's full name are
  replaced before the call. The address the TMS has on file is never put in a prompt; when we need to describe a
  pending address change, the prompt just says "a corrected delivery address".
- **Grounded after.** A day phrase, house line or landmark from the model only counts if those words are in the
  customer's message. A model that invents "deliver tomorrow" or "12 MG Road" proposes nothing.
- **Checked by rules.** Dates come from our own parser on an injectable IST clock. If the model marks some words as
  the day and the parser can't read them, we match them to a known day word with one typo allowed
  ("nalaikki" → "naalaikku"). That matching is never run on the whole message, where "mall" would become "malai".
- **A last resort for days we have no rule for.** "The day before Christmas" can be said a hundred ways. When our parser
  can't read words the customer did write, the model may point at one of the days on offer. It can't name any other day,
  it is ignored whenever our parser can read the words, and the customer still confirms the date.
- **Optional.** STOP and plain yes/no answers never reach the model. If the model times out, errors or the spend cap
  (`LLM_BUDGET_USD`) is reached, rules read the message instead. On a failed call we retry once on a larger model.

### The dialogue decides

[dialogue.ts](server/src/agent/dialogue.ts) is a plain state machine. Its stages are `collecting`,
`confirming`, `done`, `closed`, `opted_out` and `handed_off`. Every reply is a template in four languages
([i18n.ts](server/src/agent/i18n.ts)).

- **Nothing is written without a confirm-back.** "Wed 23 Dec, evening. Is that right?" A restatement
  ("haan cancel kar do" to a return) counts as yes. A new day or time during any confirmation reopens scheduling,
  so a customer who said "wait, we want it, come tomorrow" is never sent an RTO.
- **The courier's reason picks the first question, not the answer.** On an address NDR, a customer who only wants
  another day gets one. A not-reachable customer who has moved, or wants to pay online, gets that. Leaving the
  reason's flow needs a strong signal: a 6-digit pincode, or a house line with a number in it.
- **Dates follow the TMS rules:** today to today+3, never Sunday, a slot that hasn't already passed today.
  Out-of-window and Sunday requests get the list of valid days.
- **Addresses need a house line, a landmark and a pincode that the TMS's pincode endpoint calls serviceable.** An
  unserviceable pincode gets one more try (fix the pincode or give another address), then ops. "Flat is 403 not
  304" after the read-back swaps just that number.
- **Questions get answers.** "How much do I pay?" and "is this a scam?" are answered from the order, then our question is
  asked again. They don't count as misunderstandings.
- **Corrections change only what was corrected.** "1st floor nahi, ground floor", "flat 2D, not 2C" swap that part of the
  address and read it all back.
- **Three unclear messages in a row hand over to ops** rather than loop.

## Write-back

<p align="center"><img src="docs/images/one-booking.png" width="720" alt="Dobara asks the courier to book the same slot again. The courier's note says it already has it, and the list still shows one booking."></p>

The brief's hardest requirement: the TMS sometimes loses the response to a write that succeeded.
[ledger.ts](server/src/tms/ledger.ts) handles every write, from the bot and from humans alike:

1. **Look first.** Read the shipment. Refuse to write over `RTO_CONFIRMED` (the TMS would accept a re-attempt
   after RTO) or for an opted-out shipment. If the shipment is already in the wanted state, record success and
   send nothing.
2. **Record intent before calling.** `tms_writes` gets a row with a unique idempotency key, status `pending`.
3. **Call with the key.** The key is a hash of conversation, AWB, action, decision number and payload. The TMS
   replays a reused key *with a different payload* silently, so the payload has to be part of the key: a
   customer who changes their mind gets a new key, and a retry of the same decision reuses the old one.
4. **Settle a lost response by reading, not re-sending.** After a timeout, connection error or 5xx on a write,
   the client reads the shipment back and checks it against the intended state (`verify.ts`) before any retry.
   If it landed, we're done. Only if it didn't do we re-send, with the same key.
5. **Reconcile.** Every 2 minutes, writes left `pending` or `unknown` (a crash, or a TMS that stayed down) are
   checked against the shipment and settled. If the customer had been told a person would follow up and no person has
   stepped in, they get the confirmation late instead. A write that never shows up is given up after 6 hours.

### When the process dies mid-turn

A customer's message is stored before it is acted on. Every 15 seconds the service looks for a message that has had
no reply for 45 seconds and runs that turn again. The decision number hasn't moved, so the write gets the same
idempotency key, and the look-first step sees a change that already landed. After three tries the conversation goes
to the desk.

[crash.test.ts](server/tests/crash.test.ts) starts the real server on Postgres and kills it with SIGKILL in the
middle of a write, once after the TMS applied it and once before. Both times the shipment ends up booked once and the
customer gets one confirmation.

The customer is only told "done" after step 3 or 4 succeeds. A definite rejection (4xx) or an ambiguous failure
past the deadline hands the conversation to ops with the reason, and the customer is told a person will follow
up.

A new booking on a shipment that already had one from this conversation is allowed, because customers change their
minds. It is written with a new key and logged on the timeline as a moved booking, so a move never looks like a
double booking.

### Talking to a flaky, rate-limited TMS

- 26 requests per rolling minute per key (the limit is 30), shared by every caller of that key in the process. 8 of the
  26 are kept for live conversations: going first in the queue is no use if polling has already spent the minute.
- Retries: up to 5 attempts, full-jitter exponential backoff (250 ms base, 8 s cap). A 429's `Retry-After` is
  honoured exactly.
- Deadlines: every request carries the turn's deadline. A request still queued for a rate-limit slot when the
  deadline passes is never sent. This matters for writes: we never send one we can no longer report on.

## Safety layers

| Rule from the brief | Where it is enforced | Can the model break it? |
|---|---|---|
| STOP opts out, no more messages | Rule check before any model call; suppression row; the TMS `opt-out` write; check-before-send on every outbound path, including reminders and human replies | No for any wording in the STOP rules: the model is never asked. The model can only add an opt-out for other wordings |
| Never promise refunds or discounts | Replies are templates; a final screen blocks any outbound text with money words and hands to ops | No: it writes no text |
| No phone numbers or addresses in third-party AI logs | Masking before the model; the stored address is never in a prompt; log redaction (pino redact + text scrub) | Tested end to end in `safety.conversations.test.ts` |
| Close politely on abuse | `abuse` intent ends the chat with a template and puts the case in the desk's queue; a model that labels abuse as STOP is overruled unless STOP words are present | — |
| Re-attempt only today+3, no Sundays | Our own date logic, again at write time for human actions | No: it can only point at a day already on offer, and the customer confirms it |

STOP is phone-wide for real customers. Conversations from the grader's hooks and the demo honour STOP per
shipment, because every sandbox NDR has the same phone number. A phone-wide block there would silence unrelated
test customers. Inside a conversation, STOP is always final.

## Voice calls

The call is a second way into the same orchestrator, not a second agent. What the caller says is transcribed and handled
by `handleMessage`, so the state machine, brand rules, STOP and the write ledger all apply. The transcript lands in
the chat.

- **Ringing.** The customer's chat page rings for 45 seconds. They can answer, decline, or type during the call. The
  agent calls after silence, and the desk can ask for a call.
- **Turn taking.** The browser decides when the caller has stopped speaking and streams 16 kHz audio over a WebSocket.
  Talking over the agent stops it. On a loudspeaker the microphone also hears the agent, so when something is heard
  while it speaks it pauses for about half a second first: an echo stops with the speaker, a person does not. Only sound
  heard in the clear can count as an answer, so the agent cannot book a slot from its own words.
- **Listening.** Two transcribers run side by side, Cartesia (fast) and OpenAI (better at Hindi and Tamil). A plain yes
  or no in the current question is taken from the fast one.
- **Speaking.** Rumik for Hindi, Hinglish and English; Cartesia for Tamil and as the fallback. It speaks the reviewed
  templates, reworded for the ear: dates and pincodes spelled out, links and STOP lines left out.
- **Limits.** 4 minutes a call, 100 answered calls a day. A 25-second test call cost ₹0.48, and the cost counts towards
  cost per rescue.
- **Privacy.** We keep no recordings, only the transcript. The audio itself goes to Cartesia and OpenAI, and the text
  the agent speaks goes to Rumik or Cartesia. **Neither can be masked the way chat text is**, so an address spoken
  aloud reaches the speech provider. A brand that can't accept that turns calls off in its rules.
- **Real phone numbers.** A telephony provider with media streams (Exotel, Plivo, Twilio) would connect to the same
  call session in place of the browser. The dialogue wouldn't change. Not built: it needs a business number and DLT
  registration.

## Brand rules

Each brand sets a tone (standard, warm, formal), the languages it replies in, whether the agent may fix addresses,
offer prepaid or send a parcel back, and whether it may call. The page at `/console/brands` previews the opener as it
changes.

- **They bind the agent, not the desk.** A person can still do anything the TMS allows.
- **A switched-off option is never mentioned.** If the customer asks for it anyway, the conversation goes to the desk.
- **Re-attempt can't be switched off;** it is what the agent is for. It can be **held for approval**: the customer's yes
  goes to the desk with the agreed slot, one click books it and sends the customer the confirmation, and nothing is
  written before that. If the customer writes something new first, a person has to read it before anything is booked.
- **A brand without rules** gets every action, language and the standard tone. The evals run that way.

## Ops console and human takeover

- **Live updates.** The console is a React app on the same server. Conversation lists, transcripts, timelines and
  TMS writes update live over Server-Sent Events.
- **Takeover takes a 10-minute lease**, renewed each time the person replies or acts. While someone holds it, the bot stays
  silent. A bot turn checks the lease and then holds the conversation's lock until it has replied, and a takeover waits
  for that lock. So a takeover that lands mid-turn starts right after that one reply, and the bot says nothing more.
  If the lease runs out, the worker ends the takeover within 30 seconds: an open conversation
  goes back to the bot, which answers anything left unanswered and restarts the reminder, and one that needs a
  person goes back in the queue. Handing back does the same.
- **Human actions** (re-attempt, address, prepaid, RTO, close) go through the same ledger and the same date and
  pincode rules as the bot.
- **Phone numbers are masked in the list.** Revealing one is logged with the person's name.
- **Metrics**: share rescued (a customer-confirmed fix the TMS accepted), contact within 30 minutes of the failed attempt
  (sending hours only), median time to resolve, opt-outs, no-replies, items waiting for a person, breakdowns by language, reason and
  brand. Cost per rescued shipment uses actual model spend plus a stated per-message channel cost.
- **Auth.** Console sessions and customer chat links are HMAC-signed tokens. The password is compared in constant
  time. Public endpoints (chat, demo) have per-conversation, per-IP and global rate limits.

## Data model

Postgres via Drizzle; migrations run at startup. All tables are in [schema.ts](server/src/db/schema.ts).

| Table | Holds |
|---|---|
| `ndr_inbox` | Every NDR seen, keyed by `ndr_id`; claim status and lease |
| `poll_cursor` | Not used at present: the poller keeps its place in memory, since losing it costs nothing |
| `conversations` | One per NDR contact: dialogue state (JSON), status, outcome, language, takeover lease, reminder due time |
| `messages` | Transcript: customer, bot, support |
| `timeline_events` | Everything that happened to a shipment, in order; shown in the console |
| `tms_writes` | The ledger: idempotency key, payload, status (`pending`, `applied`, `rejected`, `unknown`), attempts, response |
| `suppressions` | STOPs, by phone hash (and AWB for test sources) |
| `llm_calls` | Model, tokens, cost and latency per call; seeds the spend cap on restart |
| `calls` | Every voice call: who asked for it, how it ended, length, turns, cost |
| `brands` | Each brand's rules, and who changed them last |

TMS keys are stored per conversation so a grader's key is used for that grader's writes. Logs and suppressions
only ever use the key's hash.

## Failure modes

| What goes wrong | What happens |
|---|---|
| Write succeeds, response lost | Read-back finds it applied; customer told "done"; no second write |
| TMS returns 5xx or 429 for a while | Retries inside the turn budget; then hand to ops with the reason; reconcile settles later |
| Process killed mid-write, before or after the TMS applied it | The turn is run again with the same key; booked once, one confirmation |
| Process killed while starting a conversation | The inbox lease expires and the NDR is picked up again |
| Speech provider fails during a call | The other voice takes over; without either, the words show on screen and the caller can type |
| Model slow, down or over budget | Rules read the message; turn still finishes in budget |
| Model fooled by prompt injection | It can only fill fields; ungrounded fields are dropped; replies are templates |
| Customer replies after STOP | Stored, never answered |
| Customer changes mind after a write | New decision number → new idempotency key → new write; the old one is never replayed |
| Two messages arrive at once | Per-conversation lock serialises them |
| Human takes over mid-turn | The turn in progress finishes; the takeover starts right after it, and the bot is silent from then on |
| The customer's yes comes after the slot has gone by | Checked again at the yes: nothing is booked, and the customer picks another slot |
| The customer answers after the case went to the desk for silence | The bot picks up from the question it was on, and the case leaves the queue |

## Trade-offs

- **One service for the UI and the API.** The client and server are separate workspaces with separate builds; the
  client compiles to static files that Fastify serves from the same origin as `/api`. Same origin keeps the
  console session in an HttpOnly, SameSite cookie (two `onrender.com` hosts are different sites to a browser, so
  that cookie would be blocked or would have to become a token in JavaScript), needs no CORS, and ships the UI and
  the API in one deploy so they can't drift apart. If the UI ever needs a CDN, it moves to a static host that
  forwards `/api/*` here; no code changes.

- **A sleeping database over instant recovery.** Letting the database sleep keeps the pilot free, at a price: a write
  still unsettled 10 minutes after the last activity is checked hourly instead of every two minutes, and the first
  request after a quiet spell waits for the database to wake. A paid database would not need this.
- **One process.** The conversation lock is in-process (`KeyedMutex`), and so are the TMS rate limiter and the
  public rate limits. That is right for one Render instance and the brief's volume (2,000 NDRs). Two instances
  would need Postgres advisory locks for conversations and a shared limiter (Postgres or Redis); the `Store`
  interface already keeps that change in one place. The inbox claims already work with several workers.
- **STOP covers the phone number for real customers, and one shipment for sandbox and grader runs.** Every sandbox
  NDR shares one phone number, so a STOP in one test would otherwise silence all the others.
- **Web chat instead of WhatsApp.** The brief asks for a WhatsApp-style web chat. The send window, single reminder
  and STOP handling follow WhatsApp Business rules, so a real channel would plug in at the orchestrator's message
  boundary.

## Testing

- **Unit and integration tests** (Vitest, 458): dialogue flows, date parsing, ledger behaviour against a fake TMS
  that loses responses and returns 429s and 5xx, store contract tests run against both stores, routes, takeover
  races, and an end-to-end safety suite with a scripted, deliberately fooled model.
- **Load test** ([load.test.ts](server/tests/load.test.ts)): 2,000 NDRs through a TMS that fails and loses
  responses. In the last run, 3,160 requests met 479 injected faults; all 300 customers who replied were booked, none
  twice.
- **Kill test** ([crash.test.ts](server/tests/crash.test.ts)): described above.
- **Conversation evals** ([server/scripts/eval.ts](server/scripts/eval.ts)) replay scripted conversations
  through the real orchestrator and score what reached the TMS: the 300 public samples, and held-out sets written
  from the brief alone, without sight of the agent code. Reports carry a confusion matrix, 95% intervals and
  cost per rescue, and are in [docs/evals](docs/evals/README.md).
- **Live check** ([server/scripts/live-check.ts](server/scripts/live-check.ts)) creates fresh NDRs in the real
  sandbox and talks to them through the grader's hooks.
