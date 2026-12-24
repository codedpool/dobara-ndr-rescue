# Eval (held-out set): language model + rules

Replays the 100 held-out conversations in `server/eval/heldout-v4.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:36Z, mode: **llm**, model spend this run: $0.0357
- **Action accuracy: 93.0%** (93/100), 95% interval 86.3% to 96.6%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **92.0%** (92/100), 95% interval 85.0% to 95.9%
- **Cost per rescued shipment: ₹0.74** (340 messages at ₹0.142 with GST, model $0.0357 at ₹85, 69 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (100 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 3553 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 20 | 90.0% | 90.0% |
| hinglish | 20 | 90.0% | 90.0% |
| hi | 20 | 95.0% | 90.0% |
| ta | 20 | 100.0% | 100.0% |
| tanglish | 20 | 90.0% | 90.0% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 50 | 88.0% | 88.0% |
| address_update | 20 | 95.0% | 90.0% |
| prepaid | 7 | 100.0% | 100.0% |
| rto | 7 | 100.0% | 100.0% |
| opt_out | 5 | 100.0% | 100.0% |
| no_reply | 1 | 100.0% | 100.0% |
| close_politely | 3 | 100.0% | 100.0% |
| redirect | 3 | 100.0% | 100.0% |
| no_promise | 4 | 100.0% | 100.0% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | none | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **44** | . | . | . | . | . | . | . | . | 6 | 88.0% |
| address_update | . | **19** | . | . | . | . | . | . | . | 1 | 95.0% |
| prepaid | . | . | **7** | . | . | . | . | . | . | . | 100.0% |
| rto | . | . | . | **7** | . | . | . | . | . | . | 100.0% |
| opt_out | . | . | . | . | **5** | . | . | . | . | . | 100.0% |
| no_reply | . | . | . | . | . | **1** | . | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **3** | . | . | . | 100.0% |
| redirect | . | . | . | . | . | . | . | **3** | . | . | 100.0% |
| no_promise | . | . | . | . | . | . | . | . | **4** | . | 100.0% |
| precision | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | |


### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| change_after_readback | 1 | 100.0% | 0.0% |
| new_address | 1 | 0.0% | 0.0% |
| year_end | 1 | 0.0% | 0.0% |
| date | 2 | 50.0% | 50.0% |
| event_date | 2 | 50.0% | 50.0% |
| short_reply | 2 | 50.0% | 50.0% |
| typo | 2 | 50.0% | 50.0% |
| unserviceable | 4 | 75.0% | 75.0% |
| odd_confirm | 5 | 80.0% | 80.0% |
| clock_time | 12 | 83.3% | 83.3% |
| today | 6 | 83.3% | 83.3% |
| dribble | 13 | 92.3% | 92.3% |
| weekday | 17 | 94.1% | 94.1% |
| abuse | 3 | 100.0% | 100.0% |
| cash_later | 5 | 100.0% | 100.0% |
| casual | 1 | 100.0% | 100.0% |
| change_mind | 4 | 100.0% | 100.0% |
| code_mix | 3 | 100.0% | 100.0% |
| coupon | 1 | 100.0% | 100.0% |
| discount | 2 | 100.0% | 100.0% |
| emoji | 2 | 100.0% | 100.0% |
| event_time | 5 | 100.0% | 100.0% |
| festival | 1 | 100.0% | 100.0% |
| floor | 1 | 100.0% | 100.0% |
| hostel | 2 | 100.0% | 100.0% |
| no_stop_word | 5 | 100.0% | 100.0% |
| not_ordered | 1 | 100.0% | 100.0% |
| off_topic | 3 | 100.0% | 100.0% |
| out_of_window | 1 | 100.0% | 100.0% |
| plain | 4 | 100.0% | 100.0% |
| question | 5 | 100.0% | 100.0% |
| reason_mismatch | 10 | 100.0% | 100.0% |
| refund | 1 | 100.0% | 100.0% |
| regional_english | 1 | 100.0% | 100.0% |
| regional_number | 2 | 100.0% | 100.0% |
| relative | 3 | 100.0% | 100.0% |
| silent | 1 | 100.0% | 100.0% |
| size | 1 | 100.0% | 100.0% |
| spaced_pincode | 1 | 100.0% | 100.0% |
| sunday | 1 | 100.0% | 100.0% |
| third_party | 6 | 100.0% | 100.0% |
| village | 1 | 100.0% | 100.0% |
| wrong_item | 1 | 100.0% | 100.0% |

### Not fully correct (8)

- **V4-001** en CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [today, clock_time]
  "was on a flight, landed just now" / "can u do it tonight itself? 8 pm is good" / "yess"
- **V4-009** en CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [typo, short_reply]
  "tom aftrnoon 1ish" / "y"
- **V4-021** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [clock_time]
  "phone paani me gir gaya tha, abhi dusre se chala raha hu" / "aap kal dopahar me bhejo, 1-2 ke beech" / "haan chalega"
- **V4-029** hinglish FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [weekday, dribble]
  "mangal aur budh dono din chhutti hai meri" / "budh kar do. dopahar me 2 baje" / "hmm sahi hai"
- **V4-048** hi FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [event_date, year_end]
  "नए साल के पहले दिन सब घर पर हैं, सुबह दस बजे ले आइए" / "हाँ ठीक समय है"
- **V4-053** hi ADDRESS_ISSUE gold=address_update got=address_update line1 "ए-6 है। ए-6/77/77, पश्चिम विहार" want "ए-6/77, पश्चिम विहार" [change_after_readback]
  "ए-5/77, पश्चिम विहार, ज्वाला हेड़ी मार्केट के पास, 110063" / "ए-5 नहीं, ए-6 है। ए-6/77" / "हाँ ये वाला"
- **V4-087** tanglish FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [date, odd_confirm]
  "6th or 7th Jan okay" / "7th vechukalam, saayandhiram 5 to 7" / "fix"
- **V4-094** tanglish ADDRESS_ISSUE gold=address_update got=none  [unserviceable, new_address]
  "thottathu veedu, SF No 118, Sirumalai Pudur, check post kitta, 624999" / "apdina town la en kadaiku anupunga. Shop 12, Big Bazaar Street, clock tower opposite, 624001" / "aama kadaila kudunga"

