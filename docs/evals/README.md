<a href="../../README.md"><img src="../../client/public/icon.svg" width="44" alt="Dobara"></a>

# Eval results

[README](../../README.md) | [Architecture](../../ARCHITECTURE.md) | [Discovery](../discovery.md) | [Runbook](../runbook.md) | [TMS notes](../tms-notes.md) | **Eval results**

Scripted conversations are replayed through the real orchestrator against a fake TMS. The score is what reached the TMS
and how the conversation ended, compared with the right answer. The numbers below are "fully correct": the right action,
the right details and the required behaviour.

| Set | Conversations | First sight | Now | Rules only |
|---|---:|---:|---:|---:|
| Public samples | 300 | | [100%](samples-llm.md) | [73.0%](samples-rules.md) |
| Held-out v1 | 186 | 79.0% | [100%](heldout-llm.md) | [64.0%](heldout-rules.md) |
| Held-out v2 | 132 | [97.7%](heldout-v2-llm-first-run.md) | [100%](heldout-v2-llm.md) | [65.2%](heldout-v2-rules.md) |
| Held-out v3 | 140 | [87.9%](heldout-v3-llm-first-run.md) | [99.3%](heldout-v3-llm.md) | [62.9%](heldout-v3-rules.md) |
| Held-out v4 | 100 | [92.0%](heldout-v4-llm-first-run.md) | [98.0%](heldout-v4-llm.md) | [50.0%](heldout-v4-rules.md) |
| Held-out v5 | 80 | **[98.8%](heldout-v5-llm-first-run.md)** | | [52.5%](heldout-v5-rules.md) |

## How to read them

- **First sight** is the one that counts. Each held-out set was written from the brief alone, without access to the
  agent's code, and scored once before anyone read it.
- **Now** is the same set after its failures were fixed at the cause, so it is no longer blind. v5 has had no fixes.
- **Rules only** is the agent with the model switched off, which is how it runs when the model is down or over budget.
- Each report has the score by language, by action and by situation, a confusion matrix, 95% intervals, the cost per
  rescue, and the conversations it got wrong.

## Run one yourself

```bash
cd server
npm run eval                        # public samples, rules only, free
npm run eval -- --set=heldout-v5    # a held-out set
npm run eval:llm -- --set=heldout   # with the model, about $0.04
```

The runner writes its report here, over the "Now" or "Rules only" file for that set.
