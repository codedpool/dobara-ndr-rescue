<a href="../README.md"><img src="../client/public/icon.svg" width="44" alt="Dobara"></a>

# TMS sandbox notes

[README](../README.md) | [Architecture](../ARCHITECTURE.md) | [Discovery](discovery.md) | [Runbook](runbook.md) | **TMS notes** | [Eval results](evals/README.md)

What the sandbox does when you call it, where the docs are silent. Observed on 21, 22 and 24 December 2026; dates are IST.

## Traps

These four shaped the design of the [write ledger](../ARCHITECTURE.md#write-back).

| Trap | What it means for us |
|---|---|
| **The same idempotency key with a different payload replays the first result.** No error | The key has to include the payload, or a changed decision is silently dropped |
| **The same write twice without a key makes two timeline entries** | This is the double booking the brief warns about, so every write sends a key |
| **A re-attempt is accepted on a shipment that is already `RTO_CONFIRMED`** and flips it back to `REATTEMPT_SCHEDULED` | Read the shipment first, and never write over a return |
| **Every sandbox NDR has the same phone number** | A phone-wide STOP in one test would silence all the others, so sandbox STOPs cover one shipment |

## Endpoints

| Call | Returns |
|---|---|
| `POST /v1/sandbox/tenants` | `201 {tenant_id, api_key, ndr_events: 2000}` |
| `POST /v1/sandbox/ndr` with `{reason_code, language, customer_name}` | A full NDR. `language` comes back as `preferred_language`, `"hinglish"` included. Everything else is copied from the first seed row (Wakefit, Mumbai) |
| `GET /v1/ndr?status=open&page=1&per_page=50` | `{data: [ndr], page, per_page, total, next_page}`. A page holds 50 rows, even if you ask for more. `closed` is empty for a fresh tenant |
| `GET /v1/ndr?awb=<awb>` | That shipment's NDR, whatever state it is in. An unknown AWB gives `200 {data: [], total: 0}` |
| `GET /v1/shipments/{awb}` | `{awb, brand, status, payment_mode, cod_amount, address, next_attempt, opted_out, timeline: [{at, event, detail}]}` |
| `GET /v1/pincodes/{pincode}` | `{pincode, valid, serviceable}`. A malformed one gives `valid: false`; a well-formed unknown one (999999) gives `valid: true, serviceable: false` |
| Any write | `{awb, status, next_attempt, address, payment_mode, payment_link, opted_out}` |

- **An NDR item:** `ndr_id, awb, brand, reason_code, courier_remark, attempt_no, attempted_at, payment_mode, cod_amount,
  customer {name, phone, preferred_language}, address {line1, city, pincode}, items[]`.
- **Statuses seen:** `NDR`, `REATTEMPT_SCHEDULED`, `RTO_CONFIRMED`. Payment mode goes from `COD` to `PREPAID_PENDING`, with
  a `payment_link`. An address write does not change `status`.

## Idempotency

- Same `Idempotency-Key`, same payload: replayed, with the response header `idempotent-replay: true` and nothing changed.
- Keys are scoped to the tenant's API key. How long they last is unknown.

## Errors

The body is always `{error: {code, message}}`.

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Bad key |
| 404 | `NOT_FOUND` | Unknown shipment |
| 422 | `BAD_DATE` | A date outside today to today+3 |
| 422 | `SUNDAY` | A Sunday inside the window ("No deliveries on Sunday"), whatever the slot; the shipment is unchanged |
| 422 | `BAD_SLOT` | Unknown slot |
| 422 | `BAD_PINCODE` | Not 6 digits |
| 429 | `RATE_LIMITED` | More than 30 requests in a minute. `Retry-After` gives the seconds left in the window; there are no other rate-limit headers |
| 500 | `INTERNAL` | "Upstream timeout" and the like |

- **How often it fails:** none in the first 27 paced calls, then 3 of 36 (about 8%) in a burst. Reads fail too, so retry them.

## Freshness

A shipment read 70 ms after a write already shows it (12 writes checked, no lag seen). Responses go through CloudFront
but are never cached (`x-cache: Miss`).

## Not tested

Webhook delivery (`POST /v1/webhooks`). Polling is the primary path.
