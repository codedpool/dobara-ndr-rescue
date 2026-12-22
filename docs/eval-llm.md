# Eval: language model + rules

Replays the 300 sample conversations through the real orchestrator (in-process, in-memory store, local fake TMS). Score = what reached the TMS and how the conversation ended, compared with the gold label.

> **How to read this.** The 300 samples contain only 140 distinct customer messages, and the language lists were written while looking at them, so this is an in-sample score. It shows the pipeline holds together end to end (reading, dialogue, writes, STOP, reminders). It is not a forecast for unseen customers; see `docs/eval-heldout.md` once the held-out set exists.
> The harness runs in-process against a local fake TMS, so it does not exercise network faults. Those are covered by the ledger and hook tests.

- Run: 2026-12-22T07:59Z, mode: **llm**, model spend this run: $0.0437
- **Action accuracy: 100.0%** (300/300)
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **100.0%** (300/300)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 99.3% (300 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 1344 ms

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


