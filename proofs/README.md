# Proofs

**What the test suite cannot tell you.** Tests check the cases we thought of.
`proofs/Woven/Canonical.lean` states the property that has to hold for *every*
input: that canonical encoding is **injective**, so two different payloads can
never produce the same signed bytes. If they could, a signature over one would
validate for the other.

No mathlib. Plain Lean 4, so the toolchain is small.

## The honest part

A proof here verifies the **specification**, not `src/core/canonical.js`. Lean
does not compile to the JavaScript we run. Anyone who says the signing core is
"formally verified" because this directory exists is overclaiming.

What the two have is a **binding, not an identity**:

| | establishes |
| --- | --- |
| The Lean spec | the design is sound — no two well-formed values share an encoding |
| The JS test suite | the implementation agrees with the design on specific inputs |
| Shared test vectors | the inputs both are checked against are the same ones |

That is weaker than verified code and stronger than tests alone. Stating which
is which is the point.

## Status

**Compiles, on Lean 4.37.0, run in this container on 2026-12-17.** Two
`sorry`s remain. The earlier note here — that the toolchain was unreachable and
the file had never been typechecked — was true when written and is now false.

```sh
cd proofs && lake build
# warning: Woven/Canonical.lean:109:8: declaration uses `sorry`
# warning: Woven/Canonical.lean:117:8: declaration uses `sorry`
```

Getting there took five attempts and cost four real errors: an invented library
function, a `deriving DecidableEq` that will not go through on a nested
inductive, a termination argument Lean would not accept for `canon`/`WF`
(fixed with mutual recursion over explicit list helpers), and a docstring
placed before `mutual`, which is a syntax error. Unchecked Lean is text, not
proof, and this file was text until it was run.

### What is actually established

| | state |
| --- | --- |
| `canon_empty_arr_ne_empty_obj` | **proved** (`by decide`) |
| `canon_null_ne_true` | **proved** (`by decide`) |
| `canon_true_ne_false` | **proved** (`by decide`) |
| `canon_singleton_ne_empty` | **proved** (`by decide`) |
| `canon_deterministic` | **proved** |
| four `example`s of exact encodings | **proved** (`rfl`) |
| `escape_injective` | **axiom** — an obligation, see below |
| `canon_constructor_disjoint` | `sorry` |
| `canon_injective` | `sorry` — the goal of the directory |

Checked with `#print axioms`, not by reading the file: every proved result
above depends on `propext` and `Classical.choice` only — Lean's standard
axioms — and on **neither `sorryAx` nor `escape_injective`**. `canon_injective`
does list `sorryAx`, which is what an unproven claim should look like.

`escape_injective` is written as an `axiom` rather than a `sorry` on purpose.
`escape` is opaque in this spec, so the statement is unprovable *by
construction*; a `sorry` would misrepresent it as merely unfinished work. It is
an obligation on any implementation claiming to match the spec, and
`src/core/canonical.js` discharges it by delegating to `JSON.stringify` after
refusing lone surrogates.

The four non-collisions are small, but they are not decoration: the first is
exactly the shape of the bug found in the JavaScript the same day.

## What writing it already bought

Two real defects, found **before any proof was attempted**, purely by asking
what "injective" would have to mean (2026-12-17):

- **Symbol-keyed properties were silently dropped.** `Object.keys()` does not
  see them, so `{[Symbol()]:1}` canonicalized to `"{}"` and collided with the
  empty object. A payload could carry data that was not in what got signed.
- **Non-enumerable own properties were silently dropped**, the same way, with
  the same collision.

Both now raise `CanonicalError`, consistent with how this module treats every
other unrepresentable value, and both have regression tests. Neither was found
by the forty tests that already passed.

The exercise also forced two modelling decisions into the open — objects are
maps rather than ordered records, and `-0` is outside the value space — each
recorded in the Lean file with the reason.

## Where to take it next

1. Discharge `canon_constructor_disjoint`, then `canon_injective`. These are
   the two remaining `sorry`s and the whole point of the directory.
2. Decide what to do about `escape_injective`. Either model `escape` concretely
   and prove it, or keep it an axiom and state the obligation in `SPEC` terms
   so an implementer can see what they are promising. Keeping it an axiom
   silently is the one option that is not honest.
3. Export the Lean spec's examples as JSON test vectors and run the JS against
   them, so the binding above is mechanical rather than asserted.
4. Only then consider a second target. The verifier's four-result independence
   and the threshold engine's budget conservation are candidates, but neither
   is load-bearing the way injectivity is, and proving unimportant things is
   the formal-methods version of theatre.
