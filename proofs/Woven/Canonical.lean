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

/- Well-formedness: every string well formed, every object's keys strictly
   sorted.  Split into mutual helpers because `JVal` nests through `List`, and
   a plain `∀ x ∈ xs` body leaves Lean unable to see the recursion shrinking. -/
mutual
  def WF : JVal → Prop
    | .null     => True
    | .bool _   => True
    | .int _    => True
    | .str s    => WellFormedStr s
    | .arr xs   => WFList xs
    | .obj kvs  => StrictlySorted (kvs.map Prod.fst) ∧ WFPairs kvs

  def WFList : List JVal → Prop
    | []      => True
    | x :: xs => WF x ∧ WFList xs

  def WFPairs : List (String × JVal) → Prop
    | []        => True
    | kv :: kvs => WellFormedStr kv.1 ∧ WF kv.2 ∧ WFPairs kvs
end

/-- JSON string escaping, as RFC 8785 fixes it. -/
opaque escape : String → String

/- The canonical encoding.  No whitespace; object keys already sorted by `WF`.
   Mutual helpers for the same reason as `WF`, and they also make the comma
   placement explicit rather than hiding it inside `intercalate`. -/
mutual
  def canon : JVal → String
    | .null       => "null"
    | .bool true  => "true"
    | .bool false => "false"
    | .int n      => toString n
    | .str s      => "\"" ++ escape s ++ "\""
    | .arr xs     => "[" ++ canonList xs ++ "]"
    | .obj kvs    => "{" ++ canonPairs kvs ++ "}"

  def canonList : List JVal → String
    | []      => ""
    | [x]     => canon x
    | x :: xs => canon x ++ "," ++ canonList xs

  def canonPairs : List (String × JVal) → String
    | []        => ""
    | [kv]      => "\"" ++ escape kv.1 ++ "\":" ++ canon kv.2
    | kv :: kvs => "\"" ++ escape kv.1 ++ "\":" ++ canon kv.2 ++ "," ++ canonPairs kvs
end

/-! ## The properties the signing core depends on -/

/-- Escaping is injective on well-formed strings.  Declared as an **axiom**,
    not a theorem: `escape` is opaque here, so this is unprovable *by
    construction* and a `sorry` would misrepresent it as merely unfinished.
    It is an obligation on any implementation claiming to match this spec, and
    `src/core/canonical.js` discharges it by delegating to `JSON.stringify`
    after refusing lone surrogates. -/
axiom escape_injective {s t : String} :
    WellFormedStr s → WellFormedStr t → escape s = escape t → s = t

/-- Distinct constructors cannot share an encoding.  Unproven. -/
theorem canon_constructor_disjoint {a b : JVal} :
    WF a → WF b → canon a = canon b → a.ctorIdx = b.ctorIdx := by
  sorry

/-- **The theorem the signing core rests on.**  Over well-formed values,
    canonical encoding is injective: equal bytes imply equal values.  Therefore
    a signature over `canon v` cannot be replayed as a signature over any other
    well-formed value.  Unproven; this is the goal of the directory. -/
theorem canon_injective {a b : JVal} :
    WF a → WF b → canon a = canon b → a = b := by
  sorry

/-! ### Concrete non-collisions, actually proved

  Small, fully checked instances of injectivity.  They are not the theorem, but
  they are not `sorry` either, and each mirrors a case the JavaScript test suite
  checks — so the two are looking at the same thing. -/

example : canon .null = "null" := rfl
example : canon (.bool true) = "true" := rfl
example : canon (.arr []) = "[]" := rfl
example : canon (.obj []) = "{}" := rfl

/-- The empty array and the empty object do not collide.  This is the shape of
    the bug found in the JavaScript on 2026-12-17: symbol-keyed and
    non-enumerable properties made non-empty objects encode as `"{}"`. -/
theorem canon_empty_arr_ne_empty_obj : canon (.arr []) ≠ canon (.obj []) := by
  decide

theorem canon_null_ne_true : canon .null ≠ canon (.bool true) := by decide
theorem canon_true_ne_false : canon (.bool true) ≠ canon (.bool false) := by decide

/-- A one-element array does not collide with the empty array. -/
theorem canon_singleton_ne_empty : canon (.arr [.null]) ≠ canon (.arr []) := by decide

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

