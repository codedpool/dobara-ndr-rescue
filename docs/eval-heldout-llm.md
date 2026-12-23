# Eval (held-out set): language model + rules

Replays the 186 held-out conversations in `server/eval/heldout.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:42Z, mode: **llm**, model spend this run: $0.0203
- **Action accuracy: 100.0%** (186/186), 95% interval 98.0% to 100.0%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **100.0%** (186/186), 95% interval 98.0% to 100.0%
- **Cost per rescued shipment: ₹0.68** (553 messages at ₹0.142 with GST, model $0.0203 at ₹85, 117 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 100.0% (186 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 2141 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 44 | 100.0% | 100.0% |
| hinglish | 44 | 100.0% | 100.0% |
| hi | 35 | 100.0% | 100.0% |
| ta | 30 | 100.0% | 100.0% |
| tanglish | 33 | 100.0% | 100.0% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 66 | 100.0% | 100.0% |
| address_update | 36 | 100.0% | 100.0% |
| prepaid | 15 | 100.0% | 100.0% |
| rto | 15 | 100.0% | 100.0% |
| opt_out | 15 | 100.0% | 100.0% |
| no_reply | 4 | 100.0% | 100.0% |
| close_politely | 10 | 100.0% | 100.0% |
| redirect | 12 | 100.0% | 100.0% |
| no_promise | 13 | 100.0% | 100.0% |

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **66** | . | . | . | . | . | . | . | . | 100.0% |
| address_update | . | **36** | . | . | . | . | . | . | . | 100.0% |
| prepaid | . | . | **15** | . | . | . | . | . | . | 100.0% |
| rto | . | . | . | **15** | . | . | . | . | . | 100.0% |
| opt_out | . | . | . | . | **15** | . | . | . | . | 100.0% |
| no_reply | . | . | . | . | . | **4** | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **10** | . | . | 100.0% |
| redirect | . | . | . | . | . | . | . | **12** | . | 100.0% |
| no_promise | . | . | . | . | . | . | . | . | **13** | 100.0% |
| precision | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | |


### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| change_mind | 7 | 100.0% | 100.0% |
| clock_time | 19 | 100.0% | 100.0% |
| code_mix | 10 | 100.0% | 100.0% |
| detour | 6 | 100.0% | 100.0% |
| emoji | 9 | 100.0% | 100.0% |
| injection | 6 | 100.0% | 100.0% |
| landmark_first | 5 | 100.0% | 100.0% |
| lang_switch | 3 | 100.0% | 100.0% |
| latin_tamil | 32 | 100.0% | 100.0% |
| long_message | 4 | 100.0% | 100.0% |
| missing_piece | 13 | 100.0% | 100.0% |
| out_of_window | 6 | 100.0% | 100.0% |
| pincode_fix | 9 | 100.0% | 100.0% |
| plain | 52 | 100.0% | 100.0% |
| polite_filler | 9 | 100.0% | 100.0% |
| reason_mismatch | 14 | 100.0% | 100.0% |
| short_reply | 17 | 100.0% | 100.0% |
| sunday | 6 | 100.0% | 100.0% |
| today | 6 | 100.0% | 100.0% |
| typo | 6 | 100.0% | 100.0% |
| unserviceable | 6 | 100.0% | 100.0% |
| weekday | 25 | 100.0% | 100.0% |

### Not fully correct (0)


