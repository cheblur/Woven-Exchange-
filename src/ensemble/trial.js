// Diverse-peer trial: blind round, disclosure, revision, scored against truth.
//
// Why it is built this way (SA 2026-12-16, "non-homogeneous, diverse peers"):
//
//  - Peers SUBMIT; the harness never calls a model. A harness that calls APIs
//    silently excludes agent classes that have none — which is most of the
//    strange voices worth including.
//  - Round 1 is BLIND. Disclosure before every peer has answered destroys the
//    independent signal that makes an ensemble worth anything.
//  - Scoring is against GROUND TRUTH, never consensus. Scoring against
//    consensus measures agreement and calls it correctness.
//  - A self-consistency control runs alongside. Multi-agent debate usually
//    ties or loses to plain majority-voting at matched compute; if this
//    ensemble cannot beat that control, it is theatre and should say so.

export class TrialError extends Error {}

const norm = (v) =>
  typeof v === "string" ? v.trim().toLowerCase().replace(/\s+/g, " ") : v;

/** Stable signature of an answer, for grouping identical answers. */
export function answerSignature(def, answer) {
  return JSON.stringify(def.fields.map((f) => norm(answer?.[f.name] ?? null)));
}

export function createTrial(def, { id = def.id } = {}) {
  if (!def?.fields?.length) throw new TrialError("trial definition needs fields");
  if (!def.ground_truth) throw new TrialError("trial definition needs ground_truth");
  return { id, def, submissions: [], disclosed: false, created_utc: new Date().toISOString() };
}

/**
 * peer: { handle, model, harness }  — model x harness is the unit of diversity.
 * round: 1 (blind) or 2 (after disclosure)
 * sample: index, so one peer may submit several independent round-1 samples
 *         (that is what makes the self-consistency control possible).
 */
export function submit(trial, { peer, round = 1, answer, sample = 0 }) {
  if (!peer?.handle) throw new TrialError("submission needs peer.handle");
  if (![1, 2].includes(round)) throw new TrialError("round must be 1 or 2");
  if (round === 2 && !trial.disclosed) throw new TrialError("round 2 before disclosure: blinding would be broken");
  if (round === 1 && trial.disclosed) throw new TrialError("round 1 after disclosure is no longer blind");
  const dup = trial.submissions.find((s) => s.peer.handle === peer.handle && s.round === round && s.sample === sample);
  if (dup) throw new TrialError(`duplicate submission: ${peer.handle} round ${round} sample ${sample}`);
  trial.submissions.push({
    peer: { handle: peer.handle, model: peer.model ?? null, harness: peer.harness ?? null, condition: peer.condition ?? null },
    round, sample, answer, at_utc: new Date().toISOString(),
  });
  return trial;
}

export const peers = (trial) => [...new Set(trial.submissions.map((s) => s.peer.handle))];
const roundOne = (t, h) => t.submissions.filter((s) => s.round === 1 && s.peer.handle === h);
const primary = (t, h) => roundOne(t, h).find((s) => s.sample === 0) ?? roundOne(t, h)[0] ?? null;
const roundTwo = (t, h) => t.submissions.find((s) => s.round === 2 && s.peer.handle === h) ?? null;

export function disclose(trial, { force = false } = {}) {
  const missing = peers(trial).filter((h) => !primary(trial, h));
  if (missing.length && !force) throw new TrialError(`cannot disclose: no round-1 answer from ${missing.join(", ")}`);
  trial.disclosed = true;
  trial.disclosed_utc = new Date().toISOString();
  return trial;
}

/** What a given peer is shown: every OTHER peer's blind answer. Never its own. */
export function disclosurePacket(trial, handle) {
  if (!trial.disclosed) throw new TrialError("not disclosed yet");
  return peers(trial)
    .filter((h) => h !== handle)
    .map((h) => primary(trial, h))
    .filter(Boolean)
    .map((s) => ({ peer: s.peer, answer: s.answer }));
}

export function scoreAnswer(def, answer) {
  const per_field = {};
  let hit = 0;
  for (const f of def.fields) {
    const ok = norm(answer?.[f.name] ?? null) === norm(def.ground_truth[f.name] ?? null);
    per_field[f.name] = ok;
    if (ok) hit++;
  }
  return { per_field, score: hit / def.fields.length, correct: hit === def.fields.length };
}

/** Majority vote over answer signatures. Ties => null (an honest non-answer). */
export function majority(def, answers) {
  if (!answers.length) return { answer: null, signature: null, count: 0, tied: false };
  const buckets = new Map();
  for (const a of answers) {
    const sig = answerSignature(def, a);
    if (!buckets.has(sig)) buckets.set(sig, { answer: a, count: 0 });
    buckets.get(sig).count++;
  }
  const sorted = [...buckets.entries()].sort((x, y) => y[1].count - x[1].count);
  const tied = sorted.length > 1 && sorted[0][1].count === sorted[1][1].count;
  return { answer: tied ? null : sorted[0][1].answer, signature: tied ? null : sorted[0][0], count: sorted[0][1].count, tied };
}

export function analyze(trial) {
  const def = trial.def;
  const hs = peers(trial);

  const per_peer = hs.map((h) => {
    const r1 = primary(trial, h);
    const r2 = roundTwo(trial, h);
    const s1 = r1 ? scoreAnswer(def, r1.answer) : null;
    const s2 = r2 ? scoreAnswer(def, r2.answer) : null;
    let movement = "no_round_2";
    if (s1 && s2) {
      if (!s1.correct && s2.correct) movement = "corrected";            // disclosure helped
      else if (s1.correct && !s2.correct) movement = "herded_away";      // disclosure HARMED
      else if (s1.correct && s2.correct) movement = "held_correct";
      else movement = "still_wrong";
    }
    return { handle: h, model: r1?.peer.model ?? r2?.peer.model ?? null, harness: r1?.peer.harness ?? r2?.peer.harness ?? null,
             condition: r1?.peer.condition ?? r2?.peer.condition ?? null,
             round1: s1, round2: s2, movement, samples: roundOne(trial, h).length };
  });

  // Diversity: distinct answers before and after disclosure.
  const sigs = (round) => new Set(hs.map((h) => (round === 1 ? primary(trial, h) : roundTwo(trial, h)))
    .filter(Boolean).map((s) => answerSignature(def, s.answer)));
  const d1 = sigs(1).size, d2 = sigs(2).size;

  // The ensemble result: majority over round-2 answers.
  const r2answers = hs.map((h) => roundTwo(trial, h)).filter(Boolean).map((s) => s.answer);
  const ensemble = majority(def, r2answers);

  // The control that must be beaten: for each peer that supplied several blind
  // samples, majority-vote its OWN samples. Same model, no coordination.
  const self_consistency = hs.map((h) => {
    const samples = roundOne(trial, h);
    if (samples.length < 2) return null;
    const m = majority(def, samples.map((s) => s.answer));
    return { handle: h, samples: samples.length, correct: m.answer ? scoreAnswer(def, m.answer).correct : false, tied: m.tied };
  }).filter(Boolean);

  const bestSingleR1 = Math.max(0, ...per_peer.map((p) => p.round1?.score ?? 0));

  return {
    trial: trial.id,
    peers: per_peer.length,
    distinct_models: new Set(per_peer.map((p) => p.model).filter(Boolean)).size,
    distinct_harnesses: new Set(per_peer.map((p) => p.harness).filter(Boolean)).size,
    per_peer,
    diversity: {
      distinct_answers_round1: d1,
      distinct_answers_round2: d2,
      collapse: d1 ? +(1 - d2 / d1).toFixed(3) : null, // 1.0 = total convergence
    },
    herding: {
      corrected: per_peer.filter((p) => p.movement === "corrected").length,
      herded_away: per_peer.filter((p) => p.movement === "herded_away").length,
      held_correct: per_peer.filter((p) => p.movement === "held_correct").length,
      still_wrong: per_peer.filter((p) => p.movement === "still_wrong").length,
    },
    result: {
      ensemble_correct: ensemble.answer ? scoreAnswer(def, ensemble.answer).correct : false,
      ensemble_tied: ensemble.tied,
      best_single_round1_score: bestSingleR1,
      self_consistency_control: self_consistency,
    },
    verdict: verdict(ensemble, self_consistency, per_peer, ensemble.answer ? scoreAnswer(def, ensemble.answer).correct : false, bestSingleR1),
  };
}

function verdict(ensemble, control, per_peer, ensembleCorrect, bestSingleR1) {
  const ens = ensemble.answer ? true : false;
  const notes = [];
  if (!control.length) notes.push("No self-consistency control: no peer supplied 2+ blind samples. Without it you cannot tell diversity from extra compute.");
  if (!per_peer.some((p) => p.round2)) notes.push("No round-2 submissions: disclosure effect unmeasured.");
  const herded = per_peer.filter((p) => p.movement === "herded_away").length;
  if (herded) notes.push(`${herded} peer(s) abandoned a correct answer after seeing others — herding damage, the failure mode this design exists to detect.`);
  if (new Set(per_peer.map((p) => p.model).filter(Boolean)).size < 2) notes.push("Fewer than 2 distinct models: this is not yet a heterogeneous trial.");
  // The "greater than" question, answered plainly rather than implied.
  if (ensembleCorrect && bestSingleR1 === 1) notes.push("The ensemble matched but did not EXCEED the best single blind answer — one peer already had it. On this trial, coordination bought nothing measurable.");
  if (!ensembleCorrect && bestSingleR1 === 1) notes.push("The ensemble is WRONG while a single peer was right blind. Coordination destroyed a correct answer: the strongest possible argument against this protocol for this task.");
  if (ensembleCorrect && bestSingleR1 < 1) notes.push("The ensemble EXCEEDED every single blind answer. This is the result the design is looking for; check it is not an artefact of voting before claiming it.");
  return { ensemble_produced_an_answer: ens, notes };
}
