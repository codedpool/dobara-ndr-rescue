<a href="../README.md"><img src="../client/public/icon.svg" width="44" alt="Dobara"></a>

# Discovery: NDR rescue pilot

[README](../README.md) | [Architecture](../ARCHITECTURE.md) | **Discovery** | [Runbook](runbook.md) | [TMS notes](tms-notes.md) | [Eval results](evals/README.md)

About 18% of Dellivery's cash-on-delivery shipments fail on the first attempt. Each one that ends as a return to origin (RTO) costs the brand ₹150 to ₹200 in freight, and brands are leaving over RTO rates. This pilot puts an agent between the failed attempt and the return: it messages the customer within minutes, in their language, fixes what it can, and writes the result into the TMS before the courier's next run.

## Who it is for

- **Ritu, head of last-mile ops (buyer):** fewer RTOs, a rescue rate she can show brands, and a cost per rescue she can defend to finance (at most ₹10).
- **Fatima's NDR desk, 40 people:** one screen with every conversation, takeover of any of them, and only the hard cases landing on them.
- **End customers (COD buyers):** a short chat in English, Hindi, Hinglish or Tamil; nothing after STOP.
- **Karan, TMS engineer:** at most 30 requests a minute per key, and no re-attempt booked twice.
- **Brands and legal:** no refund or discount promises; no phone numbers or addresses in third-party AI logs.

## How it works today

The desk calls customers from a spreadsheet and reaches about 35% of them, often after the courier has already marked the shipment for return. Nothing structured goes back into the TMS, so the courier app does not see what was agreed. In the 2,000-event sample, 41% of failures (813) happen between 21:00 and 07:00 IST and 20% (401) fall on a Sunday, so a day-shift desk starts most of its work hours late.

## What success means

The RTO, re-attempt, time and cost targets are the client's; the rest, and the definitions, are ours.

| Metric | Definition | Target |
|---|---|---|
| RTO rate | NDR shipments on pilot brands that end `RTO_CONFIRMED`, per brand per week | 31% → under 24% in 4 weeks |
| Re-attempt success | Re-attempts booked through the agent that end delivered on that attempt | over 70% |
| Rescued % (leading) | Contacted customers whose confirmed fix (new slot, corrected address, prepaid switch) the TMS accepted; an RTO is a resolution, not a rescue | up week on week |
| Contact within 30 min | First message within 30 minutes of the failed attempt, counting only sending hours (07:00 to 21:00 IST) | over 90% |
| Time to resolve | Median from first message to the TMS accepting the outcome | under 2 h |
| Cost per rescue | (model cost + messages × rate + 18% GST) ÷ rescued | at most ₹10 |
| Guardrails | Double bookings, messages after STOP, money promises | 0 |
| Wrong reschedules | Re-attempts booked for the wrong day or slot | under 1% |

The console shows rescued %, contact within 30 minutes, median time to resolve and cost per rescue. RTO rate and re-attempt success need delivery outcomes the sandbox lacks, wrong reschedules come from the desk's daily audit, and the guardrails are held by tests on every push. The rate (₹0.12 a message + GST) is assumed until the WhatsApp provider's rate card is known.

## Scope

**In:** all five failure reasons (not reachable, address issue, later delivery, refused, cash not ready); the four languages above; a WhatsApp-style web chat; write-backs for re-attempt, address, prepaid switch, RTO and opt-out; one reminder, one voice call in the browser, then hand-off to the desk; per-brand tone, languages and allowed actions; an ops console with live list, takeover, human write-backs and metrics; PII masking, no-promise checks and STOP.

**Not in this pilot:** real WhatsApp onboarding (business verification, template approval, the 24-hour window), taking payments (the TMS sends the link), courier routing, confirming delivery, calls to real phone numbers (telephony provider, DLT registration), or more than one server instance.

**Decisions that shape this scope, where the brief was silent:**

- **Night failures:** no messages from 21:00 to 07:00 IST; they queue to 07:00.
- **Polling, not webhook:** we poll every minute, since the TMS team says the webhook drops events.
- **What the model decides:** it only reads the message into a form (intent, date words, slot, address parts). Code checks dates, pincodes and rules; every reply is a fixed template.
- **When we write:** only after the customer confirms.

## Risks

| Risk | Mitigation |
|---|---|
| Wrong day or slot | Code parses dates from the customer's own words and confirms them back before writing; the model cannot add a date they did not write |
| Double booking | Idempotency key per decision; read the shipment before writing; after a lost response, verify instead of resending |
| TMS failures | Retries with backoff; capped at 26 requests/min, chat ahead of polling |
| False promises | Every outgoing message, including the desk's, is checked for refund, discount and free-delivery wording |
| PII leaks | Phone, email, ids and full name masked before every model call; it sees an address only if the customer types one. Every log line scrubbed; retention to be agreed with legal |
| Disputes, abuse | "I never ordered this": confirm once, then RTO without arguing. Abuse: polite close, flagged for the desk, nothing written |
| Language | Templates in all four languages; native-speaker review is still pending |
| Model down | Spend cap; past it, or when the model fails, rules take over |

## Week 1 of a real rollout

Start with two brands, watched daily. Week 1 is the baseline for the 4-week RTO and re-attempt targets.

- **Stop immediately on** any double booking, any message after STOP, or any money promise.
- **Wrong reschedules:** the desk audits 50 resolved conversations a day; above 2%, every re-attempt goes to a person before writing (the brand's "hold each booking for approval" switch).
- **Reach:** share contacted within 30 minutes of sending hours, reply rate, rescued %.
- **Desk load:** hand-off rate (keep under 20% of conversations) and time to first human reply.
- **Cost and complaints:** cost per rescue against ₹10; opt-out and complaint rates by language.
