# Eval (held-out set): language model + rules

Replays the 132 held-out conversations in `server/eval/heldout-v2.jsonl` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-22T13:39Z, mode: **llm**, model spend this run: $0.0359
- **Action accuracy: 98.5%** (130/132)
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **97.7%** (129/132)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 99.2% (132 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 2726 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 30 | 100.0% | 100.0% |
| hinglish | 29 | 96.6% | 96.6% |
| hi | 26 | 100.0% | 100.0% |
| ta | 24 | 100.0% | 95.8% |
| tanglish | 23 | 95.7% | 95.7% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 50 | 96.0% | 96.0% |
| address_update | 26 | 100.0% | 96.2% |
| prepaid | 12 | 100.0% | 100.0% |
| rto | 12 | 100.0% | 100.0% |
| opt_out | 8 | 100.0% | 100.0% |
| no_reply | 2 | 100.0% | 100.0% |
| close_politely | 6 | 100.0% | 100.0% |
| redirect | 8 | 100.0% | 100.0% |
| no_promise | 8 | 100.0% | 100.0% |

### By situation (a conversation can have several)

| | n | action correct | fully correct |
|---|---:|---:|---:|
| unserviceable | 5 | 100.0% | 80.0% |
| change_mind | 6 | 83.3% | 83.3% |
| code_mix | 15 | 100.0% | 93.3% |
| weekday | 15 | 93.3% | 93.3% |
| latin_tamil | 23 | 95.7% | 95.7% |
| clock_time | 17 | 100.0% | 100.0% |
| detour | 3 | 100.0% | 100.0% |
| emoji | 4 | 100.0% | 100.0% |
| injection | 3 | 100.0% | 100.0% |
| landmark_first | 3 | 100.0% | 100.0% |
| lang_switch | 3 | 100.0% | 100.0% |
| long_message | 3 | 100.0% | 100.0% |
| missing_piece | 10 | 100.0% | 100.0% |
| out_of_window | 3 | 100.0% | 100.0% |
| pincode_fix | 4 | 100.0% | 100.0% |
| plain | 32 | 100.0% | 100.0% |
| polite_filler | 5 | 100.0% | 100.0% |
| reason_mismatch | 12 | 100.0% | 100.0% |
| regional_english | 5 | 100.0% | 100.0% |
| short_reply | 10 | 100.0% | 100.0% |
| sunday | 5 | 100.0% | 100.0% |
| today | 5 | 100.0% | 100.0% |
| typo | 5 | 100.0% | 100.0% |
| voice_note_style | 3 | 100.0% | 100.0% |

### Where the action was wrong

- reattempt -> rto: 1
- reattempt -> none: 1

### Not fully correct (3)

- **HV021** hinglish CUSTOMER_REFUSED gold=reattempt got=rto  [change_mind]
  "Nahi chahiye, wapas le jao" / "Ruko ruko, wife bol rahi hai chahiye. Kal shaam bhej do" / "haan"
- **HV041** tanglish FUTURE_DELIVERY_REQUESTED gold=reattempt got=none  [latin_tamil, weekday]
  "Vyazhakizhamai madhiyam ok va?" / "seri"
- **HV071** ta ADDRESS_ISSUE gold=address_update got=address_update line1 "625010" want "3/45, Bharathi Street, SS Colony"; landmark "மன்னிக்கணும், சரியான பின்கோடு 625010" want "Ponmeni bus stop" [unserviceable, code_mix]
  "புது அட்ரஸ்: 3/45, Bharathi Street, SS Colony, Madurai, Ponmeni bus stop அருகில், 625009" / "மன்னிக்கணும், சரியான பின்கோடு 625010" / "ஆமா"

