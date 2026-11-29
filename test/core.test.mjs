import test from "node:test";
import assert from "node:assert/strict";

import { canonicalize, canonicalBytes, CanonicalError } from "../src/core/canonical.js";
import {
  generateKeyPair,
  isPublicKeyId,
  publicKeyIdFromJwk,
  importPrivateJwk,
  signBytes,
  verifyBytes,
  fromBase64Url,
} from "../src/core/crypto.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

test("canonical: sorts object keys and emits no whitespace", () => {
  assert.equal(canonicalize({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(canonicalize([1, "two", true, null]), '[1,"two",true,null]');
});

test("canonical: rejects non-integer numbers", () => {
  assert.throws(() => canonicalize(1.5), CanonicalError);
});

// Codex finding 1: sparse arrays must not silently collapse.
test("canonical: rejects sparse arrays (holes), no collision with []", () => {
  assert.throws(() => canonicalize(new Array(1)), CanonicalError);
  assert.throws(() => canonicalize([, 2]), CanonicalError); // eslint-disable-line no-sparse-arrays
  assert.equal(canonicalize([]), "[]"); // a real empty array is still fine
});

test("crypto: sign and verify round-trip; altered message fails", async () => {
  const { publicKeyId, privateJwk } = await generateKeyPair();
  assert.ok(isPublicKeyId(publicKeyId));
  assert.equal(publicKeyIdFromJwk(privateJwk), publicKeyId);
  const key = await importPrivateJwk(privateJwk);
  const msg = canonicalBytes({ hello: "world" });
  const sig = await signBytes(key, msg);
  assert.equal(await verifyBytes(publicKeyId, sig, msg), true);
  const tampered = canonicalBytes({ hello: "mars" });
  assert.equal(await verifyBytes(publicKeyId, sig, tampered), false);
});

// Codex finding 2: a key id must be the canonical encoding of its bytes, so
// one key has exactly one id.
test("crypto: rejects non-canonical base64url key ids (malleable final char)", async () => {
  const { publicKeyId } = await generateKeyPair();
  const body = publicKeyId.slice("ed25519:".length);
  const last = body[body.length - 1];
  const idx = ALPHABET.indexOf(last);
  // A 32-byte key's final char has unused low bits, so the next alphabet
  // character decodes to the same 32 bytes but is not canonical.
  const alt = ALPHABET[idx + 1];
  const variant = "ed25519:" + body.slice(0, -1) + alt;
  assert.notEqual(variant, publicKeyId);
  assert.deepEqual(
    fromBase64Url(body),
    fromBase64Url(body.slice(0, -1) + alt),
    "variant should decode to the same key bytes (that is the malleability)",
  );
  assert.equal(isPublicKeyId(publicKeyId), true);
  assert.equal(isPublicKeyId(variant), false, "non-canonical id must be rejected");
});

// Codex finding 3: lone surrogates violate JCS and are not cross-implementation safe.
test("canonical: rejects lone surrogates in strings and keys; keeps valid pairs", () => {
  const lone = JSON.parse('"\\ud800"'); // unpaired high surrogate
  assert.throws(() => canonicalize(lone), CanonicalError);
  assert.throws(() => canonicalize({ [lone]: 1 }), CanonicalError);
  // a valid surrogate pair (emoji) is well-formed and must still canonicalize
  assert.equal(canonicalize("\u{1F600}"), JSON.stringify("\u{1F600}"));
});
