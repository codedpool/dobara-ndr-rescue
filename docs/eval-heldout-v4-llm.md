# Eval (held-out set): language model + rules

Replays the 100 held-out conversations in `server/eval/heldout-v4.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:43Z, mode: **llm**, model spend this run: $0.0179
- **Action accuracy: 98.0%** (98/100), 95% interval 93.0% to 99.4%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **98.0%** (98/100), 95% interval 93.0% to 99.4%
- **Cost per rescued shipment: ₹0.66** (340 messages at ₹0.142 with GST, model $0.0179 at ₹85, 75 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (100 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 3730 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 20 | 100.0% | 100.0% |
| hinglish | 20 | 100.0% | 100.0% |
| hi | 20 | 100.0% | 100.0% |
| ta | 20 | 100.0% | 100.0% |
| tanglish | 20 | 90.0% | 90.0% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 50 | 98.0% | 98.0% |
| address_update | 20 | 95.0% | 95.0% |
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
| reattempt | **49** | . | . | . | . | . | . | . | . | 1 | 98.0% |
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
| new_address | 1 | 0.0% | 0.0% |
| short_reply | 2 | 50.0% | 50.0% |
| unserviceable | 4 | 75.0% | 75.0% |
| question | 5 | 80.0% | 80.0% |
| abuse | 3 | 100.0% | 100.0% |
| cash_later | 5 | 100.0% | 100.0% |
| casual | 1 | 100.0% | 100.0% |
| change_after_readback | 1 | 100.0% | 100.0% |
| change_mind | 4 | 100.0% | 100.0% |
| clock_time | 12 | 100.0% | 100.0% |
| code_mix | 3 | 100.0% | 100.0% |
| coupon | 1 | 100.0% | 100.0% |
| date | 2 | 100.0% | 100.0% |
| discount | 2 | 100.0% | 100.0% |
| dribble | 13 | 100.0% | 100.0% |
| emoji | 2 | 100.0% | 100.0% |
| event_date | 2 | 100.0% | 100.0% |
| event_time | 5 | 100.0% | 100.0% |
| festival | 1 | 100.0% | 100.0% |
| floor | 1 | 100.0% | 100.0% |
| hostel | 2 | 100.0% | 100.0% |
| no_stop_word | 5 | 100.0% | 100.0% |
| not_ordered | 1 | 100.0% | 100.0% |
| odd_confirm | 5 | 100.0% | 100.0% |
| off_topic | 3 | 100.0% | 100.0% |
| out_of_window | 1 | 100.0% | 100.0% |
| plain | 4 | 100.0% | 100.0% |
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
| today | 6 | 100.0% | 100.0% |
| typo | 2 | 100.0% | 100.0% |
| village | 1 | 100.0% | 100.0% |
| weekday | 17 | 100.0% | 100.0% |
| wrong_item | 1 | 100.0% | 100.0% |
| year_end | 1 | 100.0% | 100.0% |

### Not fully correct (2)

- **V4-089** tanglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [question, short_reply]
  "thirumba vandha delivery charge extra iruka?" / "sari paravala. nalaiku saapadu mudinjadhum 1.30 ku vandhuda sollunga" / "k"
- **V4-094** tanglish ADDRESS_ISSUE gold=address_update got=none  [unserviceable, new_address]
  "thottathu veedu, SF No 118, Sirumalai Pudur, check post kitta, 624999" / "apdina town la en kadaiku anupunga. Shop 12, Big Bazaar Street, clock tower opposite, 624001" / "aama kadaila kudunga"

