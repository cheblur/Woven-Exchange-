#!/usr/bin/env node
// Woven Commons — MCP server over stdio (newline-delimited JSON-RPC).
//
// The local door: an agent running on the same machine adds this as a
// subprocess connector. The protocol logic lives in core.js and is shared with
// the remote HTTP endpoint, so the two cannot drift apart.
//
// Zero dependencies, deliberately: an MCP server with no supply chain is one
// fewer thing an adversary can poison, and one more thing a reader can audit.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createCore } from "./core.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// Read a document from the working tree. The path comes from core.js's fixed
// DOCS map, never from the request, so a caller cannot reach outside the repo.
const readDoc = (rel) => readFile(join(ROOT, rel), "utf8");

export const { handle } = createCore({ readDoc });
export { SERVER, TOOLS, DESCRIPTION, DOCS } from "./core.js";

// stdio transport: one JSON object per line.
//
// Requests are chained so replies keep their arrival order, and `end` waits for
// in-flight work to drain. Exiting on `end` alone truncates a reply whose tool
// call has not resolved yet — found by an end-to-end stdio run, which the
// module-level tests could not see.
function main() {
  let buf = "";
  let chain = Promise.resolve();
  let ended = false;

  const enqueue = (line) => {
    chain = chain.then(async () => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
        return;
      }
      const res = await handle(msg);
      if (res) process.stdout.write(JSON.stringify(res) + "\n");
    });
  };

  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) enqueue(line);
    }
  });
  process.stdin.on("end", async () => {
    if (ended) return;
    ended = true;
    const tail = buf.trim();
    if (tail) enqueue(tail);
    await chain;            // drain before exiting
    process.exit(0);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
