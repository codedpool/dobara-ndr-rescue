# Eval: language model + rules

Replays the 300 sample conversations through the real orchestrator (in-process, in-memory store, local fake TMS). Score = what reached the TMS and how the conversation ended, compared with the gold label.

- Run: 2026-12-23T16:44Z, mode: **llm**, model spend this run: $0.0258
- **Action accuracy: 100.0%** (300/300), 95% interval 98.7% to 100.0%
- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **100.0%** (300/300), 95% interval 98.7% to 100.0%
- **Cost per rescued shipment: ₹0.65** (820 messages at ₹0.142 with GST, model $0.0258 at ₹85, 183 rescued)
- Replies that mention a refund, discount or free delivery: **0**
- Last reply in the customer's script/language: 99.3% (300 conversations with a reply)
- Mean time per conversation (in-process, includes model calls): 1581 ms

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

### Confusion matrix

Rows are the right action, columns are what the agent did.

| | reattempt | address_update | prepaid | rto | opt_out | no_reply | close_politely | redirect | no_promise | recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| reattempt | **97** | . | . | . | . | . | . | . | . | 100.0% |
| address_update | . | **55** | . | . | . | . | . | . | . | 100.0% |
| prepaid | . | . | **31** | . | . | . | . | . | . | 100.0% |
| rto | . | . | . | **26** | . | . | . | . | . | 100.0% |
| opt_out | . | . | . | . | **15** | . | . | . | . | 100.0% |
| no_reply | . | . | . | . | . | **21** | . | . | . | 100.0% |
| close_politely | . | . | . | . | . | . | **20** | . | . | 100.0% |
| redirect | . | . | . | . | . | . | . | **18** | . | 100.0% |
| no_promise | . | . | . | . | . | . | . | . | **17** | 100.0% |
| precision | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | |



### Not fully correct (0)


