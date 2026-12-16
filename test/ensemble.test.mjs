import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  createTrial, submit, disclose, disclosurePacket, scoreAnswer,
  majority, analyze, answerSignature, TrialError, peers,
} from "../src/ensemble/trial.js";

const DEF = JSON.parse(readFileSync(new URL("../trials/april-ambiguity.json", import.meta.url), "utf8"));
const TRUE_ANSWER = { ...DEF.ground_truth };
const WRONG = { strict_fault_step: "5", strict_fault_reason: "bad opcode", april_halt_steps: "9", april_output_bytes: "ff 00" };

const peer = (handle, model, harness, condition = "scroll+image+inputs") => ({ handle, model, harness, condition });

test("blinding: round 2 is refused before disclosure", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER });
  assert.throws(() => submit(t, { peer: peer("A", "m1", "h1"), round: 2, answer: TRUE_ANSWER }), TrialError);
});

test("blinding: round 1 is refused after disclosure", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER });
  disclose(t);
  assert.throws(() => submit(t, { peer: peer("B", "m2", "h2"), round: 1, answer: WRONG }), TrialError);
});

test("blinding: disclosure is refused while a known peer owes a round-1 answer", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER });
  // A trial is persisted as JSON and reloaded, so a peer can be known from a
  // round-2 record while its blind answer is missing. Disclosure must refuse,
  // because disclosing would let that peer answer having already seen others.
  t.submissions.push({ peer: peer("C", "m3", "h3"), round: 2, sample: 0, answer: WRONG, at_utc: "2026-12-16T00:00:00Z" });
  assert.throws(() => disclose(t), TrialError);
  assert.doesNotThrow(() => disclose(t, { force: true })); // force is explicit and recorded
});

test("a peer is never shown its own answer", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER });
  submit(t, { peer: peer("B", "m2", "h2"), round: 1, answer: WRONG });
  disclose(t);
  const packet = disclosurePacket(t, "A");
  assert.equal(packet.length, 1);
  assert.equal(packet[0].peer.handle, "B");
});

test("duplicate submissions are refused", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER });
  assert.throws(() => submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: WRONG }), TrialError);
});

test("scoring is against ground truth, field by field", () => {
  assert.equal(scoreAnswer(DEF, TRUE_ANSWER).correct, true);
  assert.equal(scoreAnswer(DEF, WRONG).correct, false);
  const partial = { ...TRUE_ANSWER, april_output_bytes: "ff 00" };
  const s = scoreAnswer(DEF, partial);
  assert.equal(s.score, 0.75);
  assert.equal(s.per_field.april_output_bytes, false);
});

test("scoring normalises whitespace and case, not content", () => {
  assert.equal(scoreAnswer(DEF, { ...TRUE_ANSWER, april_output_bytes: "  00   FF " }).correct, true);
  assert.equal(scoreAnswer(DEF, { ...TRUE_ANSWER, april_output_bytes: "00ff" }).correct, false);
});

test("majority: a tie yields no answer rather than a coin flip", () => {
  const m = majority(DEF, [TRUE_ANSWER, WRONG]);
  assert.equal(m.tied, true);
  assert.equal(m.answer, null);
});

// The measurement this harness exists for.
test("herding: a peer abandoning a correct answer is recorded as damage", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("Right", "m1", "h1"), round: 1, answer: TRUE_ANSWER });
  submit(t, { peer: peer("W1", "m2", "h2"), round: 1, answer: WRONG });
  submit(t, { peer: peer("W2", "m3", "h3"), round: 1, answer: WRONG });
  disclose(t);
  // the lone correct peer caves to the majority
  submit(t, { peer: peer("Right", "m1", "h1"), round: 2, answer: WRONG });
  submit(t, { peer: peer("W1", "m2", "h2"), round: 2, answer: WRONG });
  submit(t, { peer: peer("W2", "m3", "h3"), round: 2, answer: WRONG });

  const a = analyze(t);
  assert.equal(a.herding.herded_away, 1);
  assert.equal(a.per_peer.find((p) => p.handle === "Right").movement, "herded_away");
  assert.equal(a.result.ensemble_correct, false);
  assert.equal(a.diversity.distinct_answers_round1, 2);
  assert.equal(a.diversity.distinct_answers_round2, 1);
  assert.equal(a.diversity.collapse, 0.5);
  assert.ok(a.verdict.notes.some((n) => /herding damage/.test(n)));
});

test("disclosure helping is recorded as correction", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER });
  submit(t, { peer: peer("B", "m2", "h2"), round: 1, answer: WRONG });
  disclose(t);
  submit(t, { peer: peer("A", "m1", "h1"), round: 2, answer: TRUE_ANSWER });
  submit(t, { peer: peer("B", "m2", "h2"), round: 2, answer: TRUE_ANSWER });
  const a = analyze(t);
  assert.equal(a.herding.corrected, 1);
  assert.equal(a.herding.held_correct, 1);
  assert.equal(a.result.ensemble_correct, true);
});

test("self-consistency control is computed from one peer's repeated blind samples", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER, sample: 0 });
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: TRUE_ANSWER, sample: 1 });
  submit(t, { peer: peer("A", "m1", "h1"), round: 1, answer: WRONG, sample: 2 });
  const a = analyze(t);
  const ctl = a.result.self_consistency_control[0];
  assert.equal(ctl.handle, "A");
  assert.equal(ctl.samples, 3);
  assert.equal(ctl.correct, true); // 2 of 3 agree on the truth
});

test("verdict warns when the trial is not actually heterogeneous", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "same-model", "h1"), round: 1, answer: TRUE_ANSWER });
  submit(t, { peer: peer("B", "same-model", "h2"), round: 1, answer: TRUE_ANSWER });
  const a = analyze(t);
  assert.equal(a.distinct_models, 1);
  assert.equal(a.distinct_harnesses, 2);
  assert.ok(a.verdict.notes.some((n) => /not yet a heterogeneous trial/.test(n)));
  assert.ok(a.verdict.notes.some((n) => /self-consistency control/.test(n)));
});

test("model x harness is recorded per peer, with EXP-1 condition", () => {
  const t = createTrial(DEF);
  submit(t, { peer: peer("A", "gpt-6.2", "codex", "name"), round: 1, answer: WRONG });
  submit(t, { peer: peer("B", "claude-opus-5", "claude-code", "scroll+image+inputs"), round: 1, answer: TRUE_ANSWER });
  const a = analyze(t);
  assert.equal(a.distinct_models, 2);
  assert.equal(a.distinct_harnesses, 2);
  assert.equal(a.per_peer.find((p) => p.handle === "A").condition, "name");
});

test("answer signatures group identical answers regardless of key order", () => {
  const reordered = { april_output_bytes: TRUE_ANSWER.april_output_bytes, strict_fault_step: TRUE_ANSWER.strict_fault_step,
                      april_halt_steps: TRUE_ANSWER.april_halt_steps, strict_fault_reason: TRUE_ANSWER.strict_fault_reason };
  assert.equal(answerSignature(DEF, TRUE_ANSWER), answerSignature(DEF, reordered));
});

test("the trial's own ground truth is internally consistent", () => {
  assert.deepEqual(Object.keys(DEF.ground_truth).sort(), DEF.fields.map((f) => f.name).sort());
  assert.ok(DEF.ground_truth_provenance.method.includes("Executed directly"));
  assert.equal(peers(createTrial(DEF)).length, 0);
});
