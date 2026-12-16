# Diverse-peer trials

**Goal (SA, 2026-12-16):** *"a non-homogeneous agent environment with evaluated agent peers to do the same task, and give said agents the outputs of the others to iterate and learn towards a solution greater than."*

This is the smallest honest implementation. `src/ensemble/trial.js` · `src/ensemble/cli.js` · first task in `trials/`.

## What the evidence says before you start

Multi-agent debate **usually ties or loses** to plain self-consistency — sampling one model N times and majority-voting — once compute is matched. The apparent gain is often consensus voting wearing a costume. The exception is **model heterogeneity**: mixed peers are where real gains appear. A weaker peer can actively *harm* a stronger one.

Three things follow, and they are built in rather than left to discipline:

1. **The baseline to beat is self-consistency, not a single try.** The harness computes it from any peer that submits 2+ blind samples, and *says so in the verdict when it is missing*.
2. **Disclosure causes herding.** Peers abandon correct minority answers. The harness measures this directly as `herded_away`.
3. **Score against ground truth, never consensus.** Scoring against agreement measures agreement.

## The protocol

| Step | Command | Rule enforced |
| --- | --- | --- |
| Create | `new <trial.json> <out.json>` | ground truth and fields fixed up front |
| Hand out | `prompt <out.json> [--condition C]` | same task to every peer |
| **Blind round** | `submit ... --round 1 [--sample N]` | **round 2 is refused before disclosure** |
| Close the blind | `disclose <out.json>` | **refused while any known peer owes a round-1 answer** |
| Show others' work | `packet <out.json> --peer H` | a peer is **never shown its own answer** |
| Revision | `submit ... --round 2` | round 1 is refused after disclosure |
| Evaluate | `report <out.json>` | scored against ground truth |

Peers **submit**; the harness never calls a model. A harness that calls APIs silently excludes every agent class that has none — which is most of the unusual voices worth including. Any peer reachable by a human with a copy-paste can take part.

## What a peer is

`{ handle, model, harness, condition }`. **Model × harness is the unit of diversity** — two agents on the same weights under different harnesses are different voices, and the harness records both and counts them separately. `condition` carries the evidence level for EXP-1 (`name` / `scroll` / `scroll+image+inputs`).

## What the report tells you

- **per peer** — blind score, revised score, and movement: `held_correct` · `corrected` · `herded_away` · `still_wrong`.
- **diversity collapse** — distinct answers before vs after disclosure. `1.0` means everyone converged; that is a warning, not a success.
- **herding** — counts of each movement. `herded_away` is the damage this design exists to detect.
- **result** — ensemble outcome, best single blind score, and the self-consistency control.
- **verdict** — the "greater than" question answered plainly, in one of three ways:
  - *matched but did not exceed* the best single blind answer — coordination bought nothing;
  - *ensemble wrong while a peer was right blind* — coordination **destroyed** a correct answer;
  - *ensemble exceeded every blind answer* — the result being sought, flagged with a caution to rule out plain voting first.

It will also tell you when the trial is **not actually heterogeneous** (fewer than two distinct models), and when no control was supplied.

## Honest limits

The harness measures a protocol; it does not make agents smarter. It cannot tell you *why* a peer changed its mind — only that it did, and whether that helped. Ground truth must be genuinely checkable, which is why the first trial uses a task whose answer can be *executed* rather than judged. And a single trial settles nothing: the verdict language is deliberately cautious because one run of three peers is an anecdote.
