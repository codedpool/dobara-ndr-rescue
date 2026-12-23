# Discovery: NDR rescue pilot

About 18% of Dellivery's cash-on-delivery shipments fail on the first attempt. Each one that ends as a return to origin (RTO) costs the brand ₹150 to ₹200 in freight, and brands are leaving over RTO rates. This pilot puts an agent between the failed attempt and the return: it messages the customer within minutes, in their language, fixes what can be fixed, and writes the result into the TMS before the courier's next run.

## Who it is for

| Who | What they need from this |
|---|---|
| Ritu, head of last-mile ops (buyer) | Fewer RTOs, a rescue rate she can show brands, a cost per rescue she can defend to finance (at most ₹10) |
| Fatima's NDR desk, 40 people in Gurugram | One screen with every conversation; take over any of them; only the hard cases land on them |
| End customers (COD buyers) | A short chat in English, Hindi, Hinglish or Tamil; never chased after saying STOP; no false promises |
| Karan, TMS engineer | No load beyond 30 requests a minute per key, and no re-attempt booked twice |
| Brands, legal, finance | No refund or discount promises; no phone numbers or addresses in third-party AI logs; a cost per rescue |

## How it works today

The desk calls customers from a spreadsheet and reaches about 35% of them, often after the courier has already marked the shipment for return. Nothing structured goes back into the TMS, so the courier app does not see what was agreed. In the 2,000-event sample, 41% of failures (813) happen between 21:00 and 07:00 IST and 20% (401) fall on a Sunday, so a day-shift calling desk starts most of its work hours late.

## What success means

Targets come from the client brief and kick-off call; the definitions are ours.

| Metric | Definition | Target |
|---|---|---|
| RTO rate | NDR shipments on pilot brands that end `RTO_CONFIRMED`, per brand per week | 31% → under 24% in 4 weeks |
| Re-attempt success | Re-attempts booked through the agent that end delivered on that attempt (TMS status after the run; not visible in the sandbox) | over 70% |
| Rescued % (leading) | Contacted customers whose fix (new slot, corrected address, prepaid switch) the TMS accepted | trend up week on week |
| Contact within 30 min | First message sent within 30 minutes of the failed attempt, counting only sending hours (07:00 to 21:00 IST) | over 90% |
| Time to resolve | First message to the TMS accepting the outcome; median and p90 | median under 2 h |
| Cost per rescued shipment | (model cost + messages × per-message rate + 18% GST) ÷ rescued | at most ₹10 |
| Guardrails | Wrong reschedules, double bookings, messages after STOP, money promises sent | 0 for the last three; wrong reschedules under 1% |

The console shows all of these except re-attempt success and RTO rate, which need delivery outcomes the sandbox does not produce. The per-message rate (₹0.12 + GST) is an assumption until the WhatsApp provider's rate card is known.

## Scope

**In:** all five failure reasons (not reachable, address issue, later delivery, refused, cash not ready); English, Hindi (Devanagari), Hinglish and Tamil; a WhatsApp-style web chat; polling the TMS NDR feed; write-backs for re-attempt, address, prepaid switch, RTO and opt-out; one reminder, one voice call in the browser, then hand-off to the desk; per-brand tone, languages and allowed actions; an ops console with live list, takeover, human write-backs and metrics; PII masking, no-promise checks and STOP.

**Not in this pilot:** real WhatsApp onboarding (business verification, template approval, the 24-hour window), taking payments (the TMS sends the link), courier routing, confirming delivery, calls to real phone numbers (telephony provider, DLT registration), and running more than one server instance.

## Decisions we made where the brief was silent

| Question | Decision |
|---|---|
| What counts as "rescued"? | A customer-confirmed fix the TMS accepted. An RTO is a resolution, not a rescue. |
| 30-minute contact vs. night failures | No messages 21:00 to 07:00 IST; night failures queue to 07:00. Grader runs ignore quiet hours. |
| Webhook or polling? | Polling every minute, since the TMS team says the webhook drops events. |
| What does the model decide? | It only reads the message into a form (intent, date words, slot, address parts). Code checks dates, pincodes and rules; every reply is a reviewed template. |
| When is something written? | Only after the customer confirms it back. Dates: today to 3 days ahead, never Sunday. |
| Unknown language (31% of events) | Open in the city's usual language plus English, then follow the customer's first reply. |
| Silence | One reminder after 2 hours (configurable), then one call, then the desk. |
| STOP scope | Real customers: the phone is suppressed for every shipment, and the TMS opt-out is called. Sandbox and grader conversations: per shipment, because every sandbox NDR shares one phone number. |
| PII and the model | Phone, email, ids and the customer's full name are masked. The address the customer types is read by the model; the address on file never is. Call audio cannot be masked, so a brand can switch calls off; no recordings are kept. |

## Risks

| Risk | Mitigation |
|---|---|
| Wrong reschedule (wrong day or slot booked) | Dates parsed in code from the customer's own words, confirmed back before writing; the model cannot add a date the customer did not write. Wrong-reschedule rate tracked as a guardrail. |
| Double-booked re-attempt when a response is lost | Idempotency key per decision, read the shipment before writing, verify instead of resending after an ambiguous failure. |
| TMS flakiness and the 30/min limit | Retries with backoff, a 26/min limiter with chat traffic ahead of polling, a 25-second budget per customer message. |
| False promises | Templates only; every outgoing message, including the desk's, is checked for refund, discount and free-delivery wording. |
| PII to the model or logs | Masking before every model call and scrubbing on every log line, both covered by tests. Retention (we suggest 90 days) to be agreed with legal under the DPDP Act. |
| "I never ordered this" (sometimes a relative did) | Confirm once, then RTO without arguing, as the desk does today. |
| Abuse | Polite close, flagged for the desk, nothing written. |
| Language quality, especially Tamil and romanised text | Templates in all four languages; native-speaker review is still pending. |
| Model cost or outage | Spend cap; past it, or when the model fails, rules take over. |

## Week 1 of a real rollout

Start with two brands and watch daily:

- **Stop immediately if** any re-attempt is double-booked, anyone is messaged after STOP, or any message promises money.
- **Wrong reschedules:** the desk audits 50 resolved conversations a day; above 2%, every re-attempt goes to a person before writing.
- **Reach:** share contacted within 30 minutes of sending hours, reply rate, rescued %.
- **Desk load:** hand-off rate (keep under 20% of conversations) and time to first human reply.
- **TMS health:** 5xx and 429 rates, and writes still unverified after 10 minutes.
- **Cost per rescue** against the ₹10 line, and opt-out and complaint rates by language.

The week-1 numbers become the baseline for the 4-week RTO and re-attempt targets, which need delivery outcomes to measure.
