// End-to-end transport tests: spawn the server as a real subprocess.
//
// Regression guard. The module-level tests in mcp.test.mjs call handle()
// directly and therefore cannot see transport faults. An earlier version
// exited on stdin 'end' without draining in-flight work, so the reply to the
// last request was silently lost — invisible to every module test, obvious
// the first time the server was actually run.

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "mcp", "server.js");

function converse(lines) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", () =>
      resolve(out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))),
    );
    child.stdin.end(lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  });
}

test("stdio: every request gets a reply, including the last one before EOF", async () => {
  const replies = await converse([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "woven_canonicalize", arguments: { payload: { b: 1, a: 2 } } } },
  ]);
  assert.equal(replies.length, 3, "notification gets no reply; all three requests do");
  assert.deepEqual(replies.map((r) => r.id), [1, 2, 3], "replies keep arrival order");
  assert.equal(JSON.parse(replies[2].result.content[0].text).canonical, '{"a":2,"b":1}');
});

test("stdio: a final line without a trailing newline is still answered", async () => {
  const replies = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", () => resolve(out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))));
    child.stdin.end('{"jsonrpc":"2.0","id":9,"method":"ping"}'); // no newline
  });
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, 9);
});

test("stdio: malformed JSON yields a parse error and does not kill the server", async () => {
  const out = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "ignore"] });
    let s = "";
    child.stdout.on("data", (d) => (s += d));
    child.on("error", reject);
    child.on("close", () => resolve(s.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))));
    child.stdin.end('not json\n{"jsonrpc":"2.0","id":5,"method":"ping"}\n');
  });
  assert.equal(out[0].error.code, -32700, "parse error reported");
  assert.equal(out[1].id, 5, "server survives and answers the next request");
});
