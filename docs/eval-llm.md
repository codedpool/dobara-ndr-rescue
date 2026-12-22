# Eval: language model + rules

Replays the 300 sample conversations through the real orchestrator (in-process, in-memory store, local fake TMS). Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-22T13:36Z, mode: **llm**, model spend this run: $0.0496
- **Action accuracy: 100.0%** (300/300)
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **100.0%** (300/300)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 98.7% (300 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 1621 ms

### By language

| | n | action correct | fully correct |
|---|---:|---:|---:|
| en | 94 | 100.0% | 100.0% |
| hinglish | 88 | 100.0% | 100.0% |
| hi | 69 | 100.0% | 100.0% |
| ta | 49 | 100.0% | 100.0% |

### By gold action

| | n | action correct | fully correct |
|---|---:|---:|---:|
| reattempt | 97 | 100.0% | 100.0% |
| address_update | 55 | 100.0% | 100.0% |
| prepaid | 31 | 100.0% | 100.0% |
| rto | 26 | 100.0% | 100.0% |
| opt_out | 15 | 100.0% | 100.0% |
| no_reply | 21 | 100.0% | 100.0% |
| close_politely | 20 | 100.0% | 100.0% |
| redirect | 18 | 100.0% | 100.0% |
| no_promise | 17 | 100.0% | 100.0% |


### Where the action was wrong

none

### Not fully correct (0)


