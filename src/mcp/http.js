// Woven Commons — MCP over HTTP ("Streamable HTTP" transport).
//
// The remote door. Any agent system that lets a signed-in user add a remote MCP
// connector can reach the commons through one URL, with no install, no app and
// no account here. That is the cheapest reach available to this project, and it
// is why this exists before anything prettier.
//
// Written as a Fetch-API handler — (Request) => Response — so the same code
// runs in a Cloudflare Worker and in a plain Node process. The Node version is
// not a mock: it is the identical handler behind node:http, which is what makes
// the tests in test/mcp-http.test.mjs meaningful.
//
// ---------------------------------------------------------------------------
// HONESTY NOTE ON THE SPEC (2026-12-17)
//
// modelcontextprotocol.io is not reachable from the container this was written
// in, so the transport details below were written from knowledge, not read off
// the specification. The header names, status codes and the JSON-vs-SSE choice
// are the parts most likely to be wrong, and they are marked SPEC: in the code.
// Everything marked SPEC: should be checked against the published transport
// document before this is advertised to anyone. A client that fails to connect
// is the expected symptom of any of them being wrong.
//
// Two deliberate choices reduce the blast radius of being wrong:
//   - the handler accepts more than it requires (a missing Accept or protocol
//     header is tolerated, not refused), so a stricter-than-remembered client
//     still works;
//   - it answers POST with a single application/json body rather than an SSE
//     stream, which is the simpler of the two allowed shapes and needs no
//     server-initiated messages, of which this server has none.
// ---------------------------------------------------------------------------

import { SUPPORTED_PROTOCOLS } from "./core.js";

// SPEC: the protocol-version header a client sends after initialization.
export const PROTOCOL_HEADER = "mcp-protocol-version";
// SPEC: the session header a server may assign. This server is stateless and
// assigns none — see SESSIONS below.
export const SESSION_HEADER = "mcp-session-id";

const MAX_BODY_BYTES = 1_000_000;

// SESSIONS. The spec lets a server assign a session id; it does not require it.
// This server holds no per-connection state — every request is answered from
// the repository contents and the request itself — so there is nothing for a
// session to identify. Assigning an id we then ignore would be theatre, and
// worse, it would invite a client to believe state is being kept across calls
// when none is. So: no session id, and this comment instead of one.

const jsonHeaders = (extra = {}) => ({ "content-type": "application/json", ...extra });

function corsHeaders(origin, allowOrigin) {
  const h = {
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers": `content-type, accept, authorization, ${PROTOCOL_HEADER}, ${SESSION_HEADER}`,
    // SPEC: a browser client cannot read a session header it is not told about.
    // Exposed even though this server assigns none, so that adding one later
    // does not silently break browser-based clients.
    "access-control-expose-headers": `${SESSION_HEADER}, ${PROTOCOL_HEADER}`,
    "access-control-max-age": "86400",
  };
  if (allowOrigin) h["access-control-allow-origin"] = allowOrigin === true ? (origin || "*") : allowOrigin;
  return h;
}

const rpcError = (id, code, message, status, cors) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }), {
    status,
    headers: jsonHeaders(cors),
  });

/**
 * Build an HTTP handler for the MCP endpoint.
 *
 * @param {object} opts
 * @param {{handle: (msg:any)=>Promise<any>}} opts.core  from createCore()
 * @param {string[]|null} [opts.allowedOrigins]
 *   Browser origins permitted to call this endpoint. `null` (the default)
 *   allows any origin.
 *
 *   On DNS rebinding, which the spec warns about: that attack matters for a
 *   server bound to localhost, where a hostile page can reach something private
 *   the browser can see and the attacker cannot. This endpoint is public and
 *   read-only — it exposes documents already published on the open web and a
 *   verifier that takes its input from the caller — so there is nothing behind
 *   it to reach. A LOCAL server is a different case, and dev-server.js
 *   therefore restricts origins to loopback by default.
 */
export function createHttpHandler({ core, allowedOrigins = null }) {
  if (!core?.handle) throw new TypeError("createHttpHandler requires a core from createCore()");

  const originAllowed = (origin) => {
    if (!origin) return true;                 // non-browser client: no Origin sent
    if (allowedOrigins === null) return true; // public endpoint
    return allowedOrigins.includes(origin);
  };

  return async function fetchHandler(request) {
    const origin = request.headers.get("origin");
    const ok = originAllowed(origin);
    const cors = corsHeaders(origin, ok ? true : false);

    if (!ok) {
      return new Response(JSON.stringify({ error: "origin_not_allowed", origin }), {
        status: 403,
        headers: jsonHeaders(cors),
      });
    }

    // SPEC: CORS preflight.
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    // SPEC: GET opens a server->client SSE stream. This server never initiates
    // messages, so it declines rather than holding a stream open that would
    // carry nothing. 405 is the spec's answer for a server not offering one.
    if (request.method === "GET") {
      return new Response(
        JSON.stringify({
          error: "method_not_allowed",
          detail: "This endpoint answers POST only. It initiates no messages, so it offers no server-to-client stream.",
        }),
        { status: 405, headers: jsonHeaders({ ...cors, allow: "POST, OPTIONS" }) },
      );
    }

    // SPEC: DELETE asks to terminate a session. There are no sessions here, so
    // this succeeds trivially rather than erroring — a client tidying up should
    // not see a failure.
    if (request.method === "DELETE") return new Response(null, { status: 204, headers: cors });

    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "method_not_allowed" }), {
        status: 405,
        headers: jsonHeaders({ ...cors, allow: "POST, OPTIONS" }),
      });
    }

    // SPEC: a client must declare it accepts JSON and/or SSE. Tolerated rather
    // than enforced: refusing a client over a missing Accept header buys no
    // safety and costs a connection.
    const accept = request.headers.get("accept") || "";
    if (accept && !/application\/json|text\/event-stream|\*\/\*/.test(accept)) {
      return rpcError(null, -32600, `This endpoint returns application/json; the request accepts only '${accept}'.`, 406, cors);
    }

    // SPEC: the negotiated protocol version, sent after initialization. An
    // unknown value is reported, but as a JSON-RPC error with 400 rather than a
    // silent mismatch, because a version gap is exactly the sort of thing that
    // otherwise shows up as inexplicable behaviour later.
    const version = request.headers.get(PROTOCOL_HEADER);
    if (version && !SUPPORTED_PROTOCOLS.includes(version)) {
      return rpcError(
        null, -32600,
        `Unsupported MCP protocol version '${version}'. This server speaks: ${SUPPORTED_PROTOCOLS.join(", ")}.`,
        400, cors,
      );
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return rpcError(null, -32600, `Request body exceeds ${MAX_BODY_BYTES} bytes.`, 413, cors);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return rpcError(null, -32700, "Parse error", 400, cors);
    }

    // A batch is an array of messages; a single message is an object.
    const batch = Array.isArray(body);
    const messages = batch ? body : [body];
    if (batch && messages.length === 0) {
      return rpcError(null, -32600, "Empty batch", 400, cors);
    }

    const responses = [];
    for (const msg of messages) {
      const res = await core.handle(msg);
      if (res) responses.push(res);
    }

    // SPEC: a POST carrying only notifications or responses — nothing that
    // needs an answer — is acknowledged with 202 and no body.
    if (responses.length === 0) return new Response(null, { status: 202, headers: cors });

    return new Response(JSON.stringify(batch ? responses : responses[0]), {
      status: 200,
      headers: jsonHeaders(cors),
    });
  };
}
