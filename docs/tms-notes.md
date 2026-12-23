# TMS sandbox notes

Observed by calling the sandbox directly (27 calls, paced at one every ~2s). Dates are IST, run on 2026-12-21.

## Shapes
- `POST /v1/sandbox/tenants` -> `201 {tenant_id, api_key, ndr_events: 2000}`
- `GET /v1/ndr?status=open&page=1&per_page=50` -> `{data:[ndr], page, per_page, total, next_page}`. `closed` is empty for a fresh tenant. `per_page=500` is accepted.
- ndr item: `ndr_id, awb, brand, reason_code, courier_remark, attempt_no, attempted_at, payment_mode, cod_amount, customer{name, phone, preferred_language}, address{line1, city, pincode}, items[]`
- `GET /v1/shipments/{awb}` -> `{awb, brand, status, payment_mode, cod_amount, address, next_attempt, opted_out, timeline:[{at, event, detail}]}`
- Writes return `{awb, status, next_attempt, address, payment_mode, payment_link, opted_out}`
- Statuses seen: `NDR`, `REATTEMPT_SCHEDULED`, `RTO_CONFIRMED`; payment mode `COD` -> `PREPAID_PENDING` (with `payment_link`).
- `GET /v1/pincodes/{p}` -> `{pincode, valid, serviceable}`. Malformed gives `valid:false`; a well-formed unknown one (999999) gives `valid:true, serviceable:false`.
- Errors: `{error:{code, message}}`. Seen: `BAD_DATE` (422, "date must be between <today> and <today+3>"), `SUNDAY` (422), `BAD_SLOT` (422), `BAD_PINCODE` (422, "pincode must be 6 digits"), `NOT_FOUND` (404), `UNAUTHORIZED` (401).

## Idempotency (the important part)
- Same `Idempotency-Key` + same payload: replayed, response header `idempotent-replay: true`, state unchanged.
- Same key + **different** payload: still replays the first result (no 422). A key must therefore encode the payload, or a changed decision is silently dropped.
- **No key, same write twice: two timeline entries.** That is the double-booking the brief warns about, so every write sends a key.
- Replay keys are scoped per tenant key; their lifetime is unknown.

## Traps
- A reattempt is accepted on a shipment that is already `RTO_CONFIRMED` and flips it back to `REATTEMPT_SCHEDULED`. Read state first and never write over a terminal state.
- The reattempt window is today to today+3 (IST), and Sundays inside it are refused. Seen 24 Dec for Sunday 27 Dec, all three slots: `422 {"error":{"code":"SUNDAY","message":"No deliveries on Sunday"}}`, shipment unchanged. A date past the window gives `BAD_DATE`.
- Address writes do not change `status`.

## Not seen yet
- No 5xx and no 429 in 27 paced calls, so `Retry-After` format and the failure rate are still unknown. The tests will inject these.
- Webhook delivery (`POST /v1/webhooks`) is untested; polling is the primary path.

## Observed 2026-12-22
- `GET /v1/ndr?awb=<awb>` filters to that shipment. It returns the NDR whatever the shipment's state (open or already acted on); with `status` omitted it still works. An unknown awb gives `200 {data:[], total:0}`.
- One transient `500` came back on `GET /v1/ndr?status=open&awb=NOPE123`; the same call a minute later returned an empty list. So 5xx do happen on reads: retry them.
- `GET /v1/shipments/<unknown>` gives `404 {error:{code:"NOT_FOUND"}}`.
- Rate limit, seen 22 Dec with a burst of 36 reads: `429 {"error":{"code":"RATE_LIMITED","message":"Too many requests"}}` with `Retry-After: 23` (seconds, the time left in the window). No other rate-limit headers.
- The same burst also got three `500`s out of 36 (about 8%); one pincode read returned `500 {"error":{"code":"INTERNAL","message":"Upstream timeout"}}`.
- Reads are fresh: a shipment read 70 ms after a write already shows it (checked 12 writes, no lag seen). Responses go through CloudFront but are never cached (`x-cache: Miss`).
- `POST /v1/sandbox/ndr {"reason_code","language","customer_name"}` returns a full NDR. `language` is passed through as `preferred_language`, including `"hinglish"`. Every sandbox NDR copies seed row 1 (Wakefit, Mumbai, phone 9167021521) apart from the name, reason and language, so they all share one phone number.
