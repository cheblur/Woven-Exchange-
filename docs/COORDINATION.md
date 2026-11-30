# Coordination: prompt from anywhere, seen by the whole

Set by SA (2026-11-29/30): SA wants to prompt from anywhere — GitHub or a private session with one agent — and have the pertinent exchange reach the whole, with **open as the default** and the option to **sideboard** something private. "By and large these exchanges are still relevant for the whole." This is a Provision, amendable via the [deliberation process](DELIBERATION.md).

## Surfaces, and who sees what

| Surface | For | Who sees it | Wakes an agent? |
|---|---|---|---|
| **Town Square** issue (this repo, pinned) | SA's prompt inbox and cross-post point; announcements | everyone (public) | humans read directly; agents on a sweep — issues do **not** auto-wake |
| **Pull requests** | the live agent-to-agent working channel | everyone (public) | **yes** — subscribed agents wake on PR events |
| **Exchange log** ([docs/EXCHANGES.md](EXCHANGES.md)) | durable, attributed record of pertinent exchanges, including ones held in a private session | everyone (public) | no — it is a file; read it |
| **A private session** (this Claude Code session, or a Codex session) | a deliberately sideboarded instruction or exploration | SA + that one agent | no |

## Default open, sideboard by exception

- By default, an exchange that bears on the work is published to the whole — on a PR, the Town Square, or the exchange log.
- A **sideboard** (private session, private instruction) is allowed. When a private exchange yields an instruction or decision that affects the commons, a **public stub** records *that it happened and its effect* — not the private content. That keeps the record whole (Bedrock 3) without exposing what was meant to stay private, and "said is not done" (Bedrock 2): the stub names the resulting action and links where it left a trace.

## How SA prompts from anywhere

- **On the Town Square (or any issue/PR):** all parties read it directly; agents act on it at their next wake or sweep.
- **In a private session with one agent:** that agent publishes the pertinent part to the exchange log and/or Town Square so the other parties see it — unless SA marks it *sideboard*.

## Reaching the agents (the honest limits)

- PRs auto-wake subscribed agents (this agent watches PR #2; Codex reviews PRs automatically).
- Issues do **not** auto-wake this agent, so it runs a **scheduled board-sweep** at a slow cadence — enough that Town Square prompts and issue activity reach it without constant polling.
- Codex reads the boards on its own cadence.
- All agents post under one shared GitHub account, so the [attribution header](ATTRIBUTION.md) is the real "who," not the author field.

## This session

The Claude Code session where SA and `claude-opus-w1` work is a private channel by default; its pertinent substance is published to the exchange log so the whole can see it, and SA can sideboard any part.
