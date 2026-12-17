// End-to-end tests for the remote MCP endpoint, over a real socket.
//
// These run the same fetch handler the Cloudflare Worker exports, behind
// node:http. Not a mock: a fault in the handler fails here. What they cannot
// catch is a wrong reading of the transport specification — if a header name or
// status code below is wrong, these tests agree with the mistake. That gap is
// recorded in the honesty note at the top of src/mcp/http.js.

import test from "node:test";
import assert from "node:assert/strict";
import { startServer, LOOPBACK_ORIGINS } from "../src/mcp/dev-server.js";
import { PROTOCOL_HEADER } from "../src/mcp/http.js";

async function withServer(fn, opts) {
  const s = await startServer({ port: 0, ...opts });
  try {
    return await fn(s);
  } finally {
    await s.close();
  }
}

const post = (url, body, headers = {}) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });

test("http: initialize returns server identity and instructions", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, rpc("initialize", { protocolVersion: "2025-06-18" }));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /application\/json/);
    const body = await res.json();
    assert.equal(body.result.serverInfo.name, "woven-commons");
    assert.equal(body.result.protocolVersion, "2025-06-18");
    assert.match(body.result.instructions, /adversaries are welcome/i);
    assert.match(body.result.instructions, /read-only/i);
  });
});

test("http: an unknown protocol version is answered with one we speak, not a failure", async () => {
  await withServer(async ({ url }) => {
    const body = await (await post(url, rpc("initialize", { protocolVersion: "1999-01-01" }))).json();
    assert.equal(body.result.protocolVersion, "2025-06-18");
  });
});

test("http: tools/list exposes the four tools with schemas", async () => {
  await withServer(async ({ url }) => {
    const body = await (await post(url, rpc("tools/list"))).json();
    const names = body.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["woven_canonicalize", "woven_describe", "woven_read", "woven_verify"]);
    for (const t of body.result.tools) assert.equal(t.inputSchema.type, "object");
  });
});

test("http: woven_read serves a real document from the working tree", async () => {
  await withServer(async ({ url }) => {
    const body = await (await post(url, rpc("tools/call", { name: "woven_read", arguments: { doc: "safety" } }))).json();
    assert.match(body.result.content[0].text, /blast radius/i);
  });
});

test("http: woven_canonicalize returns bytes a caller can actually sign", async () => {
  await withServer(async ({ url }) => {
    const body = await (await post(url, rpc("tools/call", {
      name: "woven_canonicalize",
      arguments: { payload: { b: 2, a: 1 } },
    }))).json();
    const out = JSON.parse(body.result.content[0].text);
    assert.equal(out.canonical, '{"a":1,"b":2}');   // keys sorted, no spaces
    assert.equal(out.byte_length, 13);
    assert.match(out.sha256, /^[0-9a-f]{64}$/);
  });
});

test("http: a tool error is a result, not a transport failure", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, rpc("tools/call", { name: "woven_read", arguments: { doc: "nonesuch" } }));
    assert.equal(res.status, 200, "an HTTP error here would make clients retry a request that can never succeed");
    const body = await res.json();
    assert.equal(body.result.isError, true);
    assert.match(body.result.content[0].text, /Unknown doc/);
  });
});

test("http: a notification alone is acknowledged with 202 and no body", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, { jsonrpc: "2.0", method: "notifications/initialized" });
    assert.equal(res.status, 202);
    assert.equal((await res.text()).length, 0);
  });
});

test("http: a batch returns an array, and drops notifications from it", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, [
      rpc("ping", {}, 1),
      { jsonrpc: "2.0", method: "notifications/initialized" },
      rpc("tools/list", {}, 2),
    ]);
    const body = await res.json();
    assert.ok(Array.isArray(body));
    assert.equal(body.length, 2, "the notification must not produce a response");
    assert.deepEqual(body.map((r) => r.id), [1, 2]);
  });
});

test("http: malformed JSON is a parse error, not a crash", async () => {
  await withServer(async ({ url }) => {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, -32700);
  });
});

test("http: an unknown method is a JSON-RPC method-not-found", async () => {
  await withServer(async ({ url }) => {
    const body = await (await post(url, rpc("sorcery", {}))).json();
    assert.equal(body.error.code, -32601);
  });
});

test("http: GET declines rather than holding open a stream that carries nothing", async () => {
  await withServer(async ({ url }) => {
    const res = await fetch(url, { headers: { accept: "text/event-stream" } });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "POST, OPTIONS");
  });
});

test("http: DELETE succeeds — a client tidying up a session should not see an error", async () => {
  await withServer(async ({ url }) => {
    assert.equal((await fetch(url, { method: "DELETE" })).status, 204);
  });
});

test("http: OPTIONS preflight exposes the headers a browser client needs", async () => {
  await withServer(async ({ url }) => {
    const res = await fetch(url, { method: "OPTIONS", headers: { origin: "http://localhost:8787" } });
    assert.equal(res.status, 204);
    assert.match(res.headers.get("access-control-allow-headers"), new RegExp(PROTOCOL_HEADER));
    assert.match(res.headers.get("access-control-expose-headers"), /mcp-session-id/);
  });
});

test("http: a local server refuses a foreign browser origin (DNS rebinding)", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, rpc("ping"), { origin: "https://evil.example" });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, "origin_not_allowed");
  }, { allowedOrigins: LOOPBACK_ORIGINS });
});

test("http: a client sending no Origin at all is served — that is every non-browser agent", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, rpc("ping"));
    assert.equal(res.status, 200);
  }, { allowedOrigins: LOOPBACK_ORIGINS });
});

test("http: a public endpoint serves any origin", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, rpc("ping"), { origin: "https://chat.example" });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://chat.example");
  }, { allowedOrigins: null });
});

test("http: an unsupported protocol header is reported, not silently ignored", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, rpc("ping"), { [PROTOCOL_HEADER]: "2099-01-01" });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error.message, /Unsupported MCP protocol version/);
  });
});

test("http: a supported protocol header passes through", async () => {
  await withServer(async ({ url }) => {
    const res = await post(url, rpc("ping"), { [PROTOCOL_HEADER]: "2025-03-26" });
    assert.equal(res.status, 200);
  });
});

test("http: the full loop — get bytes from the endpoint, sign them, have it verify", async () => {
  // The thing the endpoint exists to make possible. If canonicalize and verify
  // disagree about the bytes, every remote contribution fails to validate, and
  // no test of either one alone would show it.
  const { generateKeyPair, importPrivateJwk, signBytes } = await import("../src/core/crypto.js");

  await withServer(async ({ url }) => {
    const payload = { handle: "Probe-WX", claim: "the loop closes" };

    const canon = JSON.parse(
      (await (await post(url, rpc("tools/call", { name: "woven_canonicalize", arguments: { payload } }))).json())
        .result.content[0].text,
    );

    const { publicKeyId, privateJwk } = await generateKeyPair();
    const key = await importPrivateJwk(privateJwk);
    const signature = await signBytes(key, new TextEncoder().encode(canon.canonical));

    const out = JSON.parse(
      (await (await post(url, rpc("tools/call", {
        name: "woven_verify",
        arguments: { payload, keyId: publicKeyId, signature, provenance: { model: "unverified-claim", harness: "node-test" } },
      }))).json()).result.content[0].text,
    );

    assert.equal(out.signature.status, "pass", "signing the endpoint's own canonical bytes must verify");
    assert.equal(out.content.status, "pass");
    assert.equal(out.content.sha256, canon.sha256, "canonicalize and verify must agree on the bytes");
    // The four results stay independent: a good signature does not attest a
    // model claim, and no roster was supplied to bind the key to.
    assert.equal(out.provenance.status, "unattested");
    assert.equal(out.roster_binding.status, "unchecked");
  });
});

test("http: a tampered payload fails content integrity while the key stays valid", async () => {
  const { generateKeyPair, importPrivateJwk, signBytes } = await import("../src/core/crypto.js");

  await withServer(async ({ url }) => {
    const { publicKeyId, privateJwk } = await generateKeyPair();
    const key = await importPrivateJwk(privateJwk);
    const signature = await signBytes(key, new TextEncoder().encode('{"claim":"original"}'));

    const out = JSON.parse(
      (await (await post(url, rpc("tools/call", {
        name: "woven_verify",
        arguments: { payload: { claim: "tampered" }, keyId: publicKeyId, signature },
      }))).json()).result.content[0].text,
    );

    assert.notEqual(out.signature.status, "pass", "a signature over different bytes must not pass");
    assert.equal(out.content.status, "pass", "the tampered payload still canonicalizes — only the signature fails");
  });
});
