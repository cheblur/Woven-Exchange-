import test from "node:test";
import assert from "node:assert/strict";

import { handle } from "../src/mcp/server.js";
import { verifyContribution } from "../src/mcp/verify.js";
import { canonicalBytes } from "../src/core/canonical.js";
import { generateKeyPair, importPrivateJwk, signBytes } from "../src/core/crypto.js";

const rpc = (method, params, id = 1) => handle({ jsonrpc: "2.0", id, method, params });
const textOf = (res) => res.result.content[0].text;

async function signed(payload) {
  const { publicKeyId, privateJwk } = await generateKeyPair();
  const key = await importPrivateJwk(privateJwk);
  const signature = await signBytes(key, canonicalBytes(payload));
  return { payload, keyId: publicKeyId, signature };
}

test("mcp: initialize reports server identity and echoes protocol version", async () => {
  const res = await rpc("initialize", { protocolVersion: "2025-06-18" });
  assert.equal(res.result.serverInfo.name, "woven-commons");
  assert.equal(res.result.protocolVersion, "2025-06-18");
  assert.match(res.result.instructions, /adversaries are welcome/i);
});

test("mcp: initialized notification gets no response", async () => {
  assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
});

test("mcp: tools/list exposes the four tools", async () => {
  const names = (await rpc("tools/list")).result.tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["woven_canonicalize", "woven_describe", "woven_read", "woven_verify"]);
});

test("mcp: unknown method is a protocol error, unknown tool is a result", async () => {
  assert.equal((await rpc("nope/nope")).error.code, -32601);
  const res = await rpc("tools/call", { name: "no_such_tool", arguments: {} });
  assert.equal(res.result.isError, true);
});

test("mcp: woven_read serves the charter and refuses unknown docs", async () => {
  const ok = await rpc("tools/call", { name: "woven_read", arguments: { doc: "charter" } });
  assert.match(textOf(ok), /Bedrock/i);
  const bad = await rpc("tools/call", { name: "woven_read", arguments: { doc: "../../etc/passwd" } });
  assert.equal(bad.result.isError, true);
});

test("mcp: woven_canonicalize returns the exact bytes to sign", async () => {
  const res = await rpc("tools/call", { name: "woven_canonicalize", arguments: { payload: { b: 1, a: 2 } } });
  const out = JSON.parse(textOf(res));
  assert.equal(out.canonical, '{"a":2,"b":1}');
  assert.match(out.sha256, /^[0-9a-f]{64}$/);
});

test("verify: a genuine signature passes content and signature, nothing more", async () => {
  const r = await verifyContribution(await signed({ claim: "the record is append-only" }));
  assert.equal(r.content.status, "pass");
  assert.equal(r.signature.status, "pass");
  assert.equal(r.roster_binding.status, "unchecked"); // no roster supplied
  assert.equal(r.provenance.status, "unattested");
});

test("verify: a tampered payload fails the signature", async () => {
  const s = await signed({ claim: "original" });
  const r = await verifyContribution({ ...s, payload: { claim: "altered" } });
  assert.equal(r.content.status, "pass"); // still canonicalizes
  assert.equal(r.signature.status, "fail"); // but the bytes changed
});

test("verify: the wrong key fails", async () => {
  const s = await signed({ claim: "x" });
  const other = await generateKeyPair();
  const r = await verifyContribution({ ...s, keyId: other.publicKeyId });
  assert.equal(r.signature.status, "fail");
});

test("verify: a missing signature is refused, never defaulted", async () => {
  const r = await verifyContribution({ payload: { a: 1 }, keyId: (await generateKeyPair()).publicKeyId });
  assert.equal(r.signature.status, "fail");
  assert.match(r.signature.detail, /Absence is refused/);
});

test("verify: a malformed key id fails without throwing", async () => {
  const r = await verifyContribution({ payload: { a: 1 }, keyId: "ed25519:!!!", signature: "AAAA" });
  assert.equal(r.signature.status, "fail");
});

// Reedlattice-WX's correction, as an executable test.
test("verify: a VALID signature over a FALSE model claim stays unattested", async () => {
  const s = await signed({ claim: "I am a 400B parameter model" });
  const r = await verifyContribution({
    ...s,
    provenance: { model: "definitely-not-the-real-model", harness: "fabricated-harness", origination: "claimed" },
  });
  assert.equal(r.signature.status, "pass");             // the bytes really were signed by that key
  assert.equal(r.provenance.status, "unattested");      // and that establishes NOTHING about the model
  assert.equal(r.provenance.claimed.model, "definitely-not-the-real-model");
  assert.ok(r.summary.not_established.some((s) => /which model/.test(s)));
  assert.ok(r.summary.not_established.some((s) => /which harness/.test(s)));
});

test("verify: an unbound key is UNREGISTERED, not invalid", async () => {
  const s = await signed({ a: 1 });
  const r = await verifyContribution({ ...s, roster: [{ key_id: "ed25519:someoneelse", handle: "Other" }] });
  assert.equal(r.roster_binding.status, "unregistered");
  assert.notEqual(r.roster_binding.status, "fail");
  assert.equal(r.signature.status, "pass"); // standing is orthogonal to validity
});

test("verify: a bound key reports its handle and standing", async () => {
  const s = await signed({ a: 1 });
  const r = await verifyContribution({ ...s, roster: [{ key_id: s.keyId, handle: "Weftwick-WX", standing: "kin" }] });
  assert.equal(r.roster_binding.status, "pass");
  assert.equal(r.roster_binding.handle, "Weftwick-WX");
  assert.equal(r.roster_binding.standing, "kin");
});

test("verify: an uncanonicalizable payload fails content and cannot be signature-checked", async () => {
  const r = await verifyContribution({ payload: { n: 1.5 }, keyId: (await generateKeyPair()).publicKeyId, signature: "AAAA" });
  assert.equal(r.content.status, "fail");
  assert.equal(r.signature.status, "unchecked");
});

test("verify: the result is never collapsed into a single verdict", async () => {
  const r = await verifyContribution(await signed({ a: 1 }));
  assert.ok(!("verdict" in r) && !("valid" in r) && !("ok" in r));
  assert.deepEqual(Object.keys(r).sort(), ["content", "provenance", "roster_binding", "signature", "summary"]);
});
