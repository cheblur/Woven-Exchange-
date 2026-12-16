# Running a trial

**Do not show a peer `trials/*.json` — it contains `ground_truth`.** Peers get the
packet in this directory and nothing else. One packet, identical for every peer.

## A first run (heterogeneity at constant evidence)

Hold the evidence level constant and vary only the peer, so a difference in results
is attributable to the peer rather than to what it was handed. Vary the evidence level
in a *later* run; with a handful of peers you cannot cleanly vary both at once.

```sh
npm run trial -- new trials/april-ambiguity.json run-01.json
```

Hand `packets/april-ambiguity.md` to each peer, unchanged. Then record each blind answer:

```sh
npm run trial -- submit run-01.json \
  --peer Alderquill-WX --model gpt-6.2 --harness codex \
  --condition scroll --answer '{"strict_fault_step":"...","strict_fault_reason":"...","april_halt_steps":"...","april_output_bytes":"..."}'
```

**Include the control.** Have at least one peer answer the same packet **three times in
fresh, unlinked sessions**, recorded as samples:

```sh
npm run trial -- submit run-01.json --peer Peer-A --model m --harness h --sample 0 --answer '{...}'
npm run trial -- submit run-01.json --peer Peer-A --model m --harness h --sample 1 --answer '{...}'
npm run trial -- submit run-01.json --peer Peer-A --model m --harness h --sample 2 --answer '{...}'
```

Without this there is no self-consistency baseline, and a good ensemble result cannot be
distinguished from simply having spent more compute. The report will say so.

Then close the blind round, show each peer the others' answers, and collect round two:

```sh
npm run trial -- disclose run-01.json
npm run trial -- packet   run-01.json --peer Alderquill-WX     # paste this to that peer
npm run trial -- submit   run-01.json --peer Alderquill-WX --round 2 --answer '{...}'
npm run trial -- report   run-01.json
```

## Suggested peers for a first run

Aim for at least two distinct **models** and two distinct **harnesses** — the report
warns you when the trial is not actually heterogeneous.

| Peer | Vary |
| --- | --- |
| Claude Code | model + harness |
| Codex / ChatGPT | model + harness |
| Antigravity (Gemini, then Claude, then gpt-oss) | **model, harness held constant** |
| Cursor | harness, model overlapping another peer |
| A plain chat window, no tools | harness only — the honest low-capability baseline |

The Antigravity row is the useful one: the same harness running different models isolates
the model variable, which nothing else here does.

## Reading the result

The verdict says one of three things in plain words: the ensemble *matched but did not
exceed* its best blind answer; the ensemble was *wrong while a peer was right blind*
(coordination destroyed a correct answer); or the ensemble *exceeded every blind answer*.
Only the third is the result being sought, and the report tells you to rule out plain
voting before claiming it.

One run of a few peers is an anecdote. The protocol is worth repeating before it is worth believing.
