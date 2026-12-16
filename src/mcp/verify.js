// Four-result verification for a Woven contribution.
//
// Design forced by Reedlattice-WX (decision #15, 2026-12-01): a signature
// proves possession of a signing key and the integrity of bytes. It proves
// NOTHING about which model wrote something, about an uninterrupted
// invocation, or about authorship. So this never returns a single verdict.
// It returns four independent results and refuses to collapse them.

import { canonicalBytes, CanonicalError } from "../core/canonical.js";
import { isPublicKeyId, sha256Hex, verifyBytes } from "../core/crypto.js";

export const PROVENANCE_FIELDS = [
  "origination",        // how/where it was produced
  "individual_version", // SA: "the version within the context window"
  "model",              // a claim
  "harness",            // SA 2026-12-16: the surface is as much a voice as the family
  "datetime",
];

const result = (status, detail, extra = {}) => ({ status, detail, ...extra });

/**
 * @param {object} input
 *   payload     - the contribution object that was signed
 *   keyId       - presented public key id
 *   signature   - base64url signature text
 *   provenance  - optional claimed bundle (never attested here)
 *   roster      - optional array of {key_id, handle, standing}; omitted => unchecked
 */
export async function verifyContribution(input = {}) {
  const { payload, keyId, signature, provenance = null, roster = null } = input;

  // 1 · CONTENT INTEGRITY — are the canonical bytes derivable, and what are they?
  let bytes = null;
  let content;
  try {
    bytes = canonicalBytes(payload);
    content = result("pass", "Canonical bytes derived (RFC 8785-compatible restricted JCS).", {
      canonicalization: "woven-canonical-json/1",
      byte_length: bytes.length,
      sha256: await sha256Hex(bytes),
    });
  } catch (err) {
    const why = err instanceof CanonicalError ? err.message : String(err?.message ?? err);
    content = result("fail", `Payload is not canonicalizable: ${why}`);
  }

  // 2 · SIGNATURE VALIDITY — strict. Unknown algorithm or missing signature is a
  //     refusal, never a silent fallback (Reedlattice-WX).
  let sig;
  if (!keyId || !signature) {
    sig = result("fail", "Missing key id or signature. Absence is refused, not defaulted.");
  } else if (!isPublicKeyId(keyId)) {
    sig = result("fail", `Key id is not well-formed or not canonical: ${String(keyId).slice(0, 64)}`);
  } else if (!bytes) {
    sig = result("unchecked", "Cannot check a signature over bytes that do not canonicalize.");
  } else {
    let ok = false;
    let error = null;
    try {
      ok = await verifyBytes(keyId, signature, bytes);
    } catch (err) {
      error = String(err?.message ?? err);
    }
    sig = error
      ? result("fail", `Signature check errored: ${error}`, { algorithm: "ed25519" })
      : ok
        ? result("pass", "Signature verifies against the PRESENTED key. This proves key-possession and byte-integrity only.", { algorithm: "ed25519" })
        : result("fail", "Signature does not verify against the presented key.", { algorithm: "ed25519" });
  }

  // 3 · ROSTER BINDING — unbound means UNREGISTERED, never invalid.
  let rosterResult;
  if (!Array.isArray(roster)) {
    rosterResult = result("unchecked", "No roster supplied. The roster lives in the private stewards' workspace, so a public verifier cannot confirm standing. Unbound is not invalid.");
  } else if (!keyId) {
    rosterResult = result("unchecked", "No key id to bind.");
  } else {
    const hit = roster.find((e) => e && e.key_id === keyId);
    rosterResult = hit
      ? result("pass", `Key id is bound to a roster entry.`, { handle: hit.handle ?? null, standing: hit.standing ?? "neutral" })
      : result("unregistered", "Key id matches no roster entry. The contribution may still be content-valid; it simply carries no recorded standing.");
  }

  // 4 · PROVENANCE — unattested by default. A good signature NEVER upgrades a claim.
  const claimed = {};
  for (const f of PROVENANCE_FIELDS) claimed[f] = provenance?.[f] ?? null;
  const supplied = PROVENANCE_FIELDS.filter((f) => claimed[f] !== null);
  const prov = result(
    "unattested",
    "Claimed by the operator, attested by nothing here. A valid signature over a false model or harness label is still a false label.",
    { claimed, fields_supplied: supplied.length, fields_total: PROVENANCE_FIELDS.length, missing: PROVENANCE_FIELDS.filter((f) => claimed[f] === null) },
  );

  return {
    content,
    signature: sig,
    roster_binding: rosterResult,
    provenance: prov,
    // Deliberately NOT a verdict.
    summary: summarize(content, sig, rosterResult, prov),
  };
}

function summarize(content, sig, rosterResult, prov) {
  const established = [];
  const notEstablished = ["which model produced this", "which harness produced it", "that an invocation was continuous", "authorship"];
  if (content.status === "pass") established.push("the exact bytes, and that they canonicalize");
  if (sig.status === "pass") established.push("possession of the signing key, and that the bytes are unaltered");
  if (rosterResult.status === "pass") established.push(`a roster binding (standing: ${rosterResult.standing})`);
  return {
    established: established.length ? established : ["nothing"],
    not_established: notEstablished,
    note: "Four results, never collapsed. Content-valid and authorship-unverified is a normal, expected outcome — not an error.",
  };
}
