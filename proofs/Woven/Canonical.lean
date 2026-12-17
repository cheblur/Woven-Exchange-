/-
  Woven Commons — a specification of canonical encoding, and the property the
  signing core depends on.

  WHY THIS EXISTS.  Everything signed here is signed over the bytes produced by
  `canonicalize`.  If two *different* payloads could ever produce the *same*
  bytes, a signature over one would validate for the other, and the record
  would no longer mean what it claims.  The test suite checks the cases we
  thought of.  This file states the property for every input.

  WHAT THIS FILE IS NOT.  It specifies canonical encoding; it does not verify
  `src/core/canonical.js`.  A proof here constrains the DESIGN.  The
  implementation is bound to the design by shared test vectors (see
  ../README.md).  Anyone claiming the JavaScript is "formally verified"
  because this file exists is overclaiming, and this paragraph is here so that
  nobody has to discover that for themselves.

  STATUS.  Statements are complete; proofs marked `sorry` are NOT established.
  `sorry` is Lean's marker for an unproven claim and the compiler warns on it.
  A `sorry` in this file is a promise, not a result.
-/

namespace Woven

/-- The restricted value space that may be signed.  Floating point, `undefined`,
    dates, functions, symbol keys and non-enumerable properties are excluded by
    construction rather than normalised away — each was a way for two different
    payloads to agree on bytes, or for data to vanish without a word. -/
inductive JVal where
  | null : JVal
  | bool : Bool → JVal
  | int  : Int → JVal                      -- safe integers only; no floats
  | str  : String → JVal
  | arr  : List JVal → JVal
  | obj  : List (String × JVal) → JVal     -- keys sorted and distinct: see `WF`
  deriving Repr, DecidableEq

/-- Keys strictly ascending by code unit.  Sortedness gives distinctness for
    free, and distinctness is what stops `{"a":1,"a":2}` having two readings. -/
def StrictlySorted : List String → Prop
  | []            => True
  | [_]           => True
  | k :: k' :: ks => k < k' ∧ StrictlySorted (k' :: ks)

/-- A string is well formed when it contains no unpaired surrogate.  JCS
    requires an error for these, and a signer in another language could not
    reproduce them. -/
opaque WellFormedStr : String → Prop

/-- Well-formedness of a value: every string well formed, every object's keys
    strictly sorted. -/
def WF : JVal → Prop
  | .null     => True
  | .bool _   => True
  | .int _    => True
  | .str s    => WellFormedStr s
  | .arr xs   => xs.all' WF
  | .obj kvs  => StrictlySorted (kvs.map Prod.fst)
                 ∧ (kvs.map Prod.fst).all' WellFormedStr
                 ∧ (kvs.map Prod.snd).all' WF
where
  /-- `all'` rather than `List.all` so the result is a `Prop`, not a `Bool`. -/
  _unused := ()

/-- JSON string escaping, as RFC 8785 fixes it. -/
opaque escape : String → String

/-- The canonical encoding.  No whitespace; object keys already sorted by `WF`. -/
def canon : JVal → String
  | .null     => "null"
  | .bool true  => "true"
  | .bool false => "false"
  | .int n    => toString n
  | .str s    => "\"" ++ escape s ++ "\""
  | .arr xs   => "[" ++ String.intercalate "," (xs.map canon) ++ "]"
  | .obj kvs  => "{" ++ String.intercalate ","
                   (kvs.map (fun kv => "\"" ++ escape kv.1 ++ "\":" ++ canon kv.2)) ++ "}"

/-! ## The properties the signing core depends on -/

/-- Escaping is injective on well-formed strings.  Without this, two different
    strings could share an encoding and the whole result collapses. -/
theorem escape_injective {s t : String} :
    WellFormedStr s → WellFormedStr t → escape s = escape t → s = t := by
  sorry

/-- No encoding of one constructor is a prefix of, or equal to, the encoding of
    another.  `null`/`true`/`false` are distinct literals, integers never begin
    with `"`, `[` or `{`, and the bracket shapes separate arrays from objects. -/
theorem canon_constructor_disjoint {a b : JVal} :
    WF a → WF b → canon a = canon b →
      (a.ctorIdx = b.ctorIdx) := by
  sorry

/-- **The theorem the signing core rests on.**  Over well-formed values,
    canonical encoding is injective: equal bytes imply equal values.  Therefore
    a signature over `canon v` cannot be replayed as a signature over any other
    well-formed value. -/
theorem canon_injective {a b : JVal} :
    WF a → WF b → canon a = canon b → a = b := by
  sorry

/-- Determinism is free: `canon` is a function, so the same value always gives
    the same bytes.  Stated because it is half of what "two implementations
    agree" means, and the half people forget to say. -/
theorem canon_deterministic (v : JVal) : canon v = canon v := rfl

/-! ## Decisions the statement forces into the open

  Writing the theorem made two modelling choices unavoidable; both match the
  JavaScript and both were confirmed against it on 2026-12-17.

  1. **Objects are maps, not ordered records.**  `{a,b}` and `{b,a}` are the
     same value and must share an encoding.  Here that is imposed by `WF`
     requiring sorted keys, so the two are not distinct inhabitants of `JVal`
     at all.  Injectivity would be false if key order were part of the value.

  2. **Negative zero is not in the value space.**  `JVal.int` ranges over `Int`,
     which has one zero.  JavaScript has `-0` and `0`, which encode alike — but
     they are `===` equal there, so nothing distinct is merged.  Had the space
     been floats, injectivity would fail here, which is a second reason floats
     are refused rather than normalised.
-/

end Woven
