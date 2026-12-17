// Tests for the Cloudflare Worker entry point.
//
// worker/index.js is written against the Fetch API only, so it can be imported
// and called in Node without workerd. That is the point of keeping it thin: the
// deployed artifact is testable here, and nothing of substance lives in a file
// no test can reach.
//
// It needs src/mcp/docs.generated.js, which is not committed, so these tests
// build it first — which also exercises the build step itself.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { DOCS } from "../src/mcp/core.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

execFileSync(process.execPath, [join(ROOT, "scripts", "embed-docs.mjs")], { stdio: "ignore" });
const { default: worker } = await import("../worker/index.js");
const { EMBEDDED_DOCS } = await import("../src/mcp/docs.generated.js");

const BASE = "https://commons.example";
const call = (path, init) => worker.fetch(new Request(BASE + path, init));
const rpc = (method, params, id = 1) =>
  call("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });

test("worker: / is a front page a human can read, naming the endpoint", async () => {
  const res = await call("/");
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /commons\.example\/mcp/);
  assert.match(body, /read-only/i);
});

test("worker: an unknown path points at the endpoint instead of just 404ing", async () => {
  const res = await call("/nope");
  assert.equal(res.status, 404);
  assert.match(await res.text(), /commons\.example\/mcp/);
});

test("worker: /mcp speaks the protocol", async () => {
  const body = await (await rpc("initialize", { protocolVersion: "2025-06-18" })).json();
  assert.equal(body.result.serverInfo.name, "woven-commons");
});

test("worker: woven_read serves documents with no filesystem", async () => {
  const body = await (await rpc("tools/call", { name: "woven_read", arguments: { doc: "charter" } })).json();
  assert.ok(body.result.content[0].text.length > 1000);
  assert.match(body.result.content[0].text, /bedrock/i);
});

test("worker: every document in DOCS was embedded — a missing one is a 'works locally' bug", async () => {
  for (const [key, rel] of Object.entries(DOCS)) {
    assert.ok(EMBEDDED_DOCS[rel], `${key} (${rel}) was not embedded; woven_read would fail only once deployed`);
  }
});

test("worker: embedded text is byte-identical to the working tree", async () => {
  // The guard against the drift this build step exists to prevent: the
  // endpoint serving yesterday's charter while the repository shows today's.
  for (const [rel, entry] of Object.entries(EMBEDDED_DOCS)) {
    const onDisk = await readFile(join(ROOT, rel), "utf8");
    assert.equal(entry.body, onDisk, `${rel} differs from the committed file`);
    assert.equal(entry.sha256, createHash("sha256").update(onDisk, "utf8").digest("hex"));
  }
});

test("worker: /health publishes the hashes of what it serves, so a reader can check it", async () => {
  const body = await (await call("/health")).json();
  assert.equal(body.status, "ok");
  assert.equal(body.endpoint, `${BASE}/mcp`);
  for (const [rel, entry] of Object.entries(EMBEDDED_DOCS)) {
    assert.equal(body.documents[rel], entry.sha256);
  }
});

test("worker: the deployed endpoint serves any origin", async () => {
  const res = await call("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://chat.example" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://chat.example");
});

test("worker: /health self-tests Ed25519, because the runtime's support is unverified", async () => {
  // This is the check that matters after a first deploy. src/core/crypto.js asks
  // for the algorithm named "Ed25519"; older Workers wanted "NODE-ED25519", and
  // the documentation was unreachable when this was written. Under Node it must
  // pass — if it ever fails here, the signing core is broken outright.
  const body = await (await call("/health")).json();
  assert.equal(body.ed25519.status, "pass", body.ed25519.detail);
});
