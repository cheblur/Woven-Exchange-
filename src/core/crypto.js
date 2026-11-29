// Signatures and hashes, using only the Web Crypto API.
//
// The same code runs in Node (20+) and in Cloudflare Workers, so there is one
// implementation to audit. Ed25519 is used for signatures: each operator holds
// a private key, and anyone can check a signature with the matching public key.
// Unlike a shared secret (Vowcast's HMAC), this lets third parties verify who
// signed without being able to forge anything themselves.

const KEY_PREFIX = "ed25519:";

export function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) {
    throw new Error("invalid base64url text");
  }
  const padding = text.length % 4 === 0 ? "" : "=".repeat(4 - (text.length % 4));
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + padding);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

export async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isPublicKeyId(value) {
  if (typeof value !== "string" || !value.startsWith(KEY_PREFIX)) return false;
  const body = value.slice(KEY_PREFIX.length);
  try {
    const raw = fromBase64Url(body);
    // Require the key to be 32 bytes AND the text to be the canonical
    // encoding of those bytes. A 32-byte key's final base64url character has
    // unused low bits, so several strings decode to the same key; demanding
    // round-trip equality keeps one key = one id.
    return raw.length === 32 && toBase64Url(raw) === body;
  } catch {
    return false;
  }
}

// Returns the public key id (safe to publish) and the private key as a JWK
// (never publish; store it outside any repository).
export async function generateKeyPair() {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { publicKeyId: KEY_PREFIX + privateJwk.x, privateJwk };
}

export function publicKeyIdFromJwk(jwk) {
  if (!jwk || jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string") {
    throw new Error("not an Ed25519 key in JWK form");
  }
  const id = KEY_PREFIX + jwk.x;
  if (!isPublicKeyId(id)) throw new Error("malformed Ed25519 public key");
  return id;
}

export async function importPrivateJwk(jwk) {
  if (!jwk || typeof jwk.d !== "string") throw new Error("JWK has no private part");
  publicKeyIdFromJwk(jwk);
  return crypto.subtle.importKey("jwk", jwk, { name: "Ed25519" }, false, ["sign"]);
}

async function importPublicKeyId(publicKeyId) {
  if (!isPublicKeyId(publicKeyId)) throw new Error("malformed public key id");
  const raw = fromBase64Url(publicKeyId.slice(KEY_PREFIX.length));
  return crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
}

export async function signBytes(privateKey, bytes) {
  const signature = await crypto.subtle.sign({ name: "Ed25519" }, privateKey, bytes);
  return toBase64Url(new Uint8Array(signature));
}

export async function verifyBytes(publicKeyId, signatureText, bytes) {
  let signature;
  try {
    signature = fromBase64Url(signatureText);
  } catch {
    return false;
  }
  if (signature.length !== 64) return false;
  const key = await importPublicKeyId(publicKeyId);
  return crypto.subtle.verify({ name: "Ed25519" }, key, signature, bytes);
}
