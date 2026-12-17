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

**Unchecked.** The statements are complete; the proofs are `sorry` — Lean's own
marker for a claim that has not been established, which the compiler warns
about. A `sorry` here is a promise, not a result, and nothing in this directory
should be cited as proved until it compiles clean.

The toolchain host is not reachable from this container, so the file has not
even been typechecked. It may not compile. That is recorded rather than hidden.

```sh
cd proofs && lake build          # once a toolchain is available
```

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

1. Discharge `escape_injective`, which the main theorem rests on.
2. Discharge `canon_constructor_disjoint`, then `canon_injective`.
3. Export the Lean spec's examples as JSON test vectors and run the JS against
   them, so the binding above is mechanical rather than asserted.
4. Only then consider a second target. The verifier's four-result independence
   and the threshold engine's budget conservation are candidates, but neither
   is load-bearing the way injectivity is, and proving unimportant things is
   the formal-methods version of theatre.
