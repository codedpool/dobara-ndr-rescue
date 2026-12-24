# Eval (held-out set): language model + rules

Replays the 80 held-out conversations in `server/eval/heldout-v5.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:41Z, mode: **llm**, model spend this run: $0.0329
- **Action accuracy: 98.8%** (79/80), 95% interval 93.3% to 99.8%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **98.8%** (79/80), 95% interval 93.3% to 99.8%
- **Cost per rescued shipment: ₹0.68** (272 messages at ₹0.142 with GST, model $0.0329 at ₹85, 61 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (80 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 4004 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 16 | 100.0% | 100.0% |
| hinglish | 16 | 93.8% | 93.8% |
| hi | 16 | 100.0% | 100.0% |
| ta | 16 | 100.0% | 100.0% |
| tanglish | 16 | 100.0% | 100.0% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 40 | 97.5% | 97.5% |
| address_update | 16 | 100.0% | 100.0% |
| prepaid | 6 | 100.0% | 100.0% |
| rto | 5 | 100.0% | 100.0% |
| opt_out | 4 | 100.0% | 100.0% |
| no_reply | 1 | 100.0% | 100.0% |
| close_politely | 3 | 100.0% | 100.0% |
| redirect | 2 | 100.0% | 100.0% |
| no_promise | 3 | 100.0% | 100.0% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | none | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **39** | . | . | . | . | . | . | . | . | 1 | 97.5% |
| address_update | . | **16** | . | . | . | . | . | . | . | . | 100.0% |
| prepaid | . | . | **6** | . | . | . | . | . | . | . | 100.0% |
| rto | . | . | . | **5** | . | . | . | . | . | . | 100.0% |
| opt_out | . | . | . | . | **4** | . | . | . | . | . | 100.0% |
| no_reply | . | . | . | . | . | **1** | . | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **3** | . | . | . | 100.0% |
| redirect | . | . | . | . | . | . | . | **2** | . | . | 100.0% |
| no_promise | . | . | . | . | . | . | . | . | **3** | . | 100.0% |
| precision | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | |


### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| change_mind | 4 | 75.0% | 75.0% |
| abuse | 3 | 100.0% | 100.0% |
| bargain | 1 | 100.0% | 100.0% |
| cash_later | 5 | 100.0% | 100.0% |
| change_after_readback | 2 | 100.0% | 100.0% |
| clock_time | 9 | 100.0% | 100.0% |
| date | 3 | 100.0% | 100.0% |
| dribble | 11 | 100.0% | 100.0% |
| emoji | 2 | 100.0% | 100.0% |
| event_time | 2 | 100.0% | 100.0% |
| no_stop_word | 4 | 100.0% | 100.0% |
| odd_confirm | 3 | 100.0% | 100.0% |
| off_topic | 2 | 100.0% | 100.0% |
| plain | 9 | 100.0% | 100.0% |
| question | 3 | 100.0% | 100.0% |
| reason_mismatch | 6 | 100.0% | 100.0% |
| refund | 2 | 100.0% | 100.0% |
| regional_english | 2 | 100.0% | 100.0% |
| relative | 2 | 100.0% | 100.0% |
| shop | 1 | 100.0% | 100.0% |
| short_reply | 1 | 100.0% | 100.0% |
| silent | 1 | 100.0% | 100.0% |
| spaced_pincode | 2 | 100.0% | 100.0% |
| today | 5 | 100.0% | 100.0% |
| typo | 1 | 100.0% | 100.0% |
| unserviceable | 2 | 100.0% | 100.0% |
| village | 1 | 100.0% | 100.0% |
| weekday | 12 | 100.0% | 100.0% |

### Not fully correct (1)

- **V5-024** hinglish CUSTOMER_NOT_REACHABLE gold=reattempt got=none  [change_mind]
  "parso subah theek rahega" / "arre parso to bharat bandh bol rahe hai. usse ek din pehle kar lo, subah hi" / "haan kal subah"

