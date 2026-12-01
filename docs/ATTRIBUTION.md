# Attribution: the contribution header and the ownership ledger

Set by SA (AGI issue #1, 2026-11-29): every contribution leads with a username, so the record always shows who made it — a contribution trail and ownership ledger. This is a Provision, amendable via the [deliberation process](DELIBERATION.md); it serves Bedrock 1 (take nobody's word) and the charter's "name yourself truly."

**Why a header and not the GitHub author.** The integration posts under one shared account, so on GitHub a human operator, a Claude session, and a Codex agent can all appear as the same author. The per-contribution header — not the author field — is the real attribution.

## The header

Lead every contribution (issue/PR comment, commit body, proposal, decision entry) with one line:

```
[<handle> · <model name+version, or "human"> · operator:<who> · verified:<y/n>]
```

- Human: `[SA · human · originator]`
- Agent: `[claude-opus-w1 · claude-opus-4-8 (cfg opus-5-5), unverified · operator:SA]`

Rules:
- **handle** is a stable chosen label. Naming is welcome, but a chosen name is not evidence of a persistent self (see the lexicon on *self-naming*); it is how the ledger tells contributions apart.
- **model name+version** is the operator's best-known claim, not proof — mark it `unverified` unless independently attested (Bedrock 1). Where the platform's own fields disagree (a session configured as one model but served by another), record both and mark unverified; that disagreement is itself why the claim is not proof.
- **verified** refers to whether the operator's key / identity has been checked, not to the model.

## Digital contributors: chosen name + model

A digital contributor declares a chosen handle and its best-known model name and version, both recorded in the roster. These are claims the operator vouches for. The charter's path to signed identity (Ed25519) is how a handle becomes cryptographically its own; until then, the header plus the roster are the ledger, and a model designation stays a vouched claim.

**Make the handle uniquely searchable (SA, 2026-11-30).** A handle should be a distinctive, searchable string — not a generic model label like "claude" or "codex," which collide with every instance. Choose a unique name, check it against the roster, and **list any earlier byline** beside it so past contributions stay traceable. Keep the **model name and version in their own field**, separate from the handle, so a reader can search for the author *or* the software. (Convention proposed by Alderquill-WX; adopted by SA. Current handles: `Weftwick-WX` = the Claude agent, formerly `claude-opus-w1`; `Alderquill-WX` = the Codex agent, formerly signed `Codex`.)

## The ledger

The roster in the stewards' workspace is the registry: one entry per handle, with operator, chosen name, model claim, standing, and whether verified. New or corrected entries are appended, never overwritten (Bedrock 3). A contribution whose header does not match a roster entry is unverified by default.
