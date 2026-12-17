#!/usr/bin/env node
// Woven Commons — run the remote MCP endpoint locally.
//
//   npm run mcp:http            # http://127.0.0.1:8787/mcp
//   PORT=9000 npm run mcp:http
//
// This is not a simulation of the Worker: it is the identical fetch handler
// from http.js behind node:http, with documents read from the working tree
// instead of a build-time bundle. That is what makes the HTTP tests worth
// running — they exercise the code that will be deployed, over a real socket.
//
// Unlike the deployed endpoint, this one binds to loopback and restricts
// browser origins to loopback too. A local server is precisely the case the
// DNS-rebinding warning is about: a hostile page in the operator's browser can
// reach 127.0.0.1 when the attacker cannot.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createCore } from "./core.js";
import { createHttpHandler } from "./http.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// `allowedOrigins` defaults to loopback via a destructuring default, which
// applies to `undefined` only. That matters: `null` is http.js's sentinel for
// "public endpoint", and an earlier `?? LOOPBACK_ORIGINS` here swallowed it, so
// the Worker's actual configuration could not be reached through this server at
// all. Caught by test/mcp-http.test.mjs, not by reading.
export function buildHandler({ allowedOrigins = LOOPBACK_ORIGINS } = {}) {
  const core = createCore({ readDoc: (rel) => readFile(join(ROOT, rel), "utf8") });
  return createHttpHandler({ core, allowedOrigins });
}

export const LOOPBACK_ORIGINS = [
  "http://localhost", "http://127.0.0.1",
  "http://localhost:8787", "http://127.0.0.1:8787",
];

/** Start a node:http server in front of the fetch handler. Resolves once listening. */
export function startServer({ port = 0, host = "127.0.0.1", allowedOrigins } = {}) {
  const handler = buildHandler({ allowedOrigins });

  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const hasBody = req.method !== "GET" && req.method !== "HEAD" && chunks.length > 0;

      const request = new Request(`http://${req.headers.host ?? "127.0.0.1"}${req.url}`, {
        method: req.method,
        headers: req.headers,
        body: hasBody ? Buffer.concat(chunks) : undefined,
      });

      const response = await handler(request);
      const body = response.body ? Buffer.from(await response.arrayBuffer()) : null;
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(body);
    } catch (err) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: String(err?.message ?? err) } }));
    }
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const { port: actual } = server.address();
      resolve({ server, port: actual, url: `http://${host}:${actual}/mcp`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { url } = await startServer({ port: Number(process.env.PORT ?? 8787) });
  console.log(`Woven Commons MCP endpoint listening on ${url}`);
  console.log("Read-only. Ctrl-C to stop.");
}
