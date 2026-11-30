// Canonical JSON: the exact bytes that get signed and hashed.
//
// Two implementations must produce identical bytes for the same entry, or
// signatures stop being checkable. So signed data is restricted to a small
// value space: strings, booleans, null, safe integers, arrays, and plain
// objects. Object keys are sorted by UTF-16 code units and no whitespace is
// emitted. For this restricted space the output matches RFC 8785 (JCS).
// Floating-point numbers are refused rather than normalised: they are the
// usual source of cross-language disagreement.

export class CanonicalError extends Error {}

export function canonicalize(value) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string":
      // Reject lone (unpaired) surrogates: they are not well-formed Unicode,
      // RFC 8785 (JCS) requires an error, and a conforming signer in another
      // language could not canonicalize or verify them. Valid surrogate pairs
      // (e.g. emoji) are well-formed and pass.
      if (!value.isWellFormed()) {
        throw new CanonicalError("strings must be well-formed Unicode (no lone surrogates)");
      }
      return JSON.stringify(value);
    case "number":
      if (!Number.isSafeInteger(value)) {
        throw new CanonicalError("only safe integers are allowed in signed data");
      }
      return String(value);
    case "object": {
      if (Array.isArray(value)) {
        // Reject sparse arrays (holes): `.map` skips holes, which would make
        // Array(1) canonicalize to "[]" (colliding with a real empty array)
        // and Array(2) to invalid "[,]". Signed data must be unambiguous.
        const parts = [];
        for (let i = 0; i < value.length; i++) {
          if (!(i in value)) {
            throw new CanonicalError("sparse arrays (holes) are not allowed in signed data");
          }
          parts.push(canonicalize(value[i]));
        }
        return "[" + parts.join(",") + "]";
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new CanonicalError("only plain objects are allowed in signed data");
      }
      const keys = Object.keys(value).sort();
      const parts = [];
      for (const key of keys) {
        if (!key.isWellFormed()) {
          throw new CanonicalError("object keys must be well-formed Unicode (no lone surrogates)");
        }
        const item = value[key];
        if (item === undefined) {
          throw new CanonicalError(`field "${key}" is undefined`);
        }
        parts.push(JSON.stringify(key) + ":" + canonicalize(item));
      }
      return "{" + parts.join(",") + "}";
    }
    default:
      throw new CanonicalError(`unsupported value type: ${typeof value}`);
  }
}

export function canonicalBytes(value) {
  return new TextEncoder().encode(canonicalize(value));
}
