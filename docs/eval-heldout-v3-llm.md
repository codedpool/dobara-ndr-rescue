# Eval (held-out set): language model + rules

Replays the 140 held-out conversations in `server/eval/heldout-v3.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:43Z, mode: **llm**, model spend this run: $0.0243
- **Action accuracy: 100.0%** (140/140), 95% interval 97.3% to 100.0%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **99.3%** (139/140), 95% interval 96.1% to 99.9%
- **Cost per rescued shipment: ₹0.69** (479 messages at ₹0.142 with GST, model $0.0243 at ₹85, 102 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (140 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 3382 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 28 | 100.0% | 96.4% |
| hinglish | 28 | 100.0% | 100.0% |
| hi | 28 | 100.0% | 100.0% |
| ta | 28 | 100.0% | 100.0% |
| tanglish | 28 | 100.0% | 100.0% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 63 | 100.0% | 100.0% |
| address_update | 28 | 100.0% | 96.4% |
| prepaid | 12 | 100.0% | 100.0% |
| rto | 11 | 100.0% | 100.0% |
| opt_out | 7 | 100.0% | 100.0% |
| no_reply | 2 | 100.0% | 100.0% |
| close_politely | 5 | 100.0% | 100.0% |
| redirect | 6 | 100.0% | 100.0% |
| no_promise | 6 | 100.0% | 100.0% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **63** | . | . | . | . | . | . | . | . | 100.0% |
| address_update | . | **28** | . | . | . | . | . | . | . | 100.0% |
| prepaid | . | . | **12** | . | . | . | . | . | . | 100.0% |
| rto | . | . | . | **11** | . | . | . | . | . | 100.0% |
| opt_out | . | . | . | . | **7** | . | . | . | . | 100.0% |
| no_reply | . | . | . | . | . | **2** | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **5** | . | . | 100.0% |
| redirect | . | . | . | . | . | . | . | **6** | . | 100.0% |
| no_promise | . | . | . | . | . | . | . | . | **6** | 100.0% |
| precision | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | |


### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| spaced_pincode | 8 | 100.0% | 87.5% |
| dribble | 14 | 100.0% | 92.9% |
| abuse | 5 | 100.0% | 100.0% |
| bargain | 3 | 100.0% | 100.0% |
| cash_later | 4 | 100.0% | 100.0% |
| casual | 1 | 100.0% | 100.0% |
| casual_landmark | 1 | 100.0% | 100.0% |
| change_after_readback | 3 | 100.0% | 100.0% |
| change_mind | 6 | 100.0% | 100.0% |
| clock_time | 8 | 100.0% | 100.0% |
| code_mix | 4 | 100.0% | 100.0% |
| date | 5 | 100.0% | 100.0% |
| devanagari_digits | 1 | 100.0% | 100.0% |
| discount_then_agree | 1 | 100.0% | 100.0% |
| duplicate_order | 1 | 100.0% | 100.0% |
| emoji | 2 | 100.0% | 100.0% |
| event_date | 1 | 100.0% | 100.0% |
| event_time | 13 | 100.0% | 100.0% |
| exchange_then_return | 1 | 100.0% | 100.0% |
| frustrated | 1 | 100.0% | 100.0% |
| injection | 2 | 100.0% | 100.0% |
| landmark_change | 1 | 100.0% | 100.0% |
| mid_flow | 1 | 100.0% | 100.0% |
| midnight_clock | 1 | 100.0% | 100.0% |
| moved | 1 | 100.0% | 100.0% |
| new_address | 1 | 100.0% | 100.0% |
| no_stop_word | 5 | 100.0% | 100.0% |
| not_ordered | 3 | 100.0% | 100.0% |
| odd_confirm | 6 | 100.0% | 100.0% |
| off_topic | 6 | 100.0% | 100.0% |
| old_new_number | 2 | 100.0% | 100.0% |
| out_of_window | 4 | 100.0% | 100.0% |
| phone_number | 1 | 100.0% | 100.0% |
| pincode_fix | 3 | 100.0% | 100.0% |
| plain | 3 | 100.0% | 100.0% |
| question | 16 | 100.0% | 100.0% |
| reason_mismatch | 16 | 100.0% | 100.0% |
| refund | 3 | 100.0% | 100.0% |
| regional | 3 | 100.0% | 100.0% |
| relative | 8 | 100.0% | 100.0% |
| self_correct | 4 | 100.0% | 100.0% |
| shop | 1 | 100.0% | 100.0% |
| short_reply | 7 | 100.0% | 100.0% |
| silent | 2 | 100.0% | 100.0% |
| stop_word | 3 | 100.0% | 100.0% |
| sunday | 1 | 100.0% | 100.0% |
| third_party | 2 | 100.0% | 100.0% |
| today | 10 | 100.0% | 100.0% |
| typo | 2 | 100.0% | 100.0% |
| unserviceable | 3 | 100.0% | 100.0% |
| village | 4 | 100.0% | 100.0% |
| voice_note_style | 3 | 100.0% | 100.0% |
| weekday | 20 | 100.0% | 100.0% |
| year_end | 1 | 100.0% | 100.0% |

### Not fully correct (1)

- **V3-014** en ADDRESS_ISSUE gold=address_update got=address_update line1 "#418, 2nd floor, 27th Main, BTM Layout 1st Stage" want "#418, 2nd floor above Karnataka Bank, 27th Main, BTM Layout 1st Stage" [dribble, spaced_pincode]
  "he couldnt find it because there is no name board. we are at #418, 2nd floor above Karnataka Bank, 27th Main, BTM Layout 1st Stage" / "landmark? Udupi Garden signal is the closest" / "560 068" / "yes right"

