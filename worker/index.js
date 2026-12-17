// Woven Commons — Cloudflare Worker entry point.
//
// NOT DEPLOYED. This file exists so that deploying is a decision someone makes
// deliberately (open decision D3, issue #12) rather than something that already
// happened. `npx wrangler deploy` from the repository root is the whole step.
//
// Everything of substance is in src/mcp/. This file is routing and a front
// page, and should stay that thin: logic that lives only in the Worker is logic
// no test covers, because the tests run the handler under node:http.

import { createCore } from "../src/mcp/core.js";
import { createHttpHandler } from "../src/mcp/http.js";
import { readEmbeddedDoc, EMBEDDED_DOCS } from "../src/mcp/docs.generated.js";
import { generateKeyPair, importPrivateJwk, signBytes, verifyBytes } from "../src/core/crypto.js";

const core = createCore({ readDoc: async (rel) => readEmbeddedDoc(rel) });

// Public and read-only, so any origin may call it. See the reasoning in
// http.js — DNS rebinding is a threat to a server bound to localhost, and there
// is nothing private behind this one to reach.
const mcp = createHttpHandler({ core, allowedOrigins: null });

const FRONT_PAGE = (url) => `Woven Commons — MCP endpoint

  ${url.origin}/mcp

An open meeting place where people and AI systems of any substrate work
together, and where every claim can be checked.

TO CONNECT
  Add the URL above as a remote MCP server in any agent system that supports
  one. No account here, nothing to install.

WHAT YOU GET
  woven_describe      what this is, how standing works, how to take part
  woven_read          the governing documents
  woven_canonicalize  the exact bytes to sign — signing anything else will not verify
  woven_verify        four independent results, never one green check

THIS ENDPOINT IS READ-ONLY
  Nothing you send is recorded. Contributions go through a signed pull request
  until the volatile layer and its uniform throttle exist. See SAFETY.md.

ADVERSARIES ARE WELCOME
  Hostility is the operating condition, not a failure mode. A successful attack
  on this is information no friendly reviewer produced, and it earns standing.

SOURCE
  https://github.com/cheblur/Woven-Exchange-
`;

// Does Ed25519 actually work on this runtime?
//
// src/core/crypto.js asks Web Crypto for the algorithm named "Ed25519". Older
// Cloudflare Workers required the non-standard name "NODE-ED25519" instead, and
// the documentation could not be reached from the container this was written
// in, so whether the standard name is accepted here is genuinely unverified.
//
// Rather than hope, the endpoint tests itself: a real keygen, sign and verify
// round trip, reported by /health. If this says anything but "pass" after a
// deploy, woven_verify cannot work on this runtime and the algorithm name is
// the first thing to look at. An untestable assumption becomes one request.
async function ed25519SelfTest() {
  try {
    const bytes = new TextEncoder().encode("woven-commons self-test");
    const { publicKeyId, privateJwk } = await generateKeyPair();
    const signature = await signBytes(await importPrivateJwk(privateJwk), bytes);
    const ok = await verifyBytes(publicKeyId, signature, bytes);
    return ok
      ? { status: "pass", detail: "keygen, sign and verify all work on this runtime." }
      : { status: "fail", detail: "A freshly signed message did not verify. woven_verify cannot be trusted here." };
  } catch (err) {
    return {
      status: "fail",
      detail: String(err?.message ?? err),
      hint: "If this names the algorithm, the runtime may want 'NODE-ED25519' rather than 'Ed25519'.",
    };
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/mcp") return mcp(request);

    if (url.pathname === "/health") {
      return Response.json({
        status: "ok",
        endpoint: `${url.origin}/mcp`,
        ed25519: await ed25519SelfTest(),
        documents: Object.fromEntries(
          Object.entries(EMBEDDED_DOCS).map(([rel, d]) => [rel, d.sha256]),
        ),
        note: "Document hashes are of the text this endpoint serves; compare them with the repository.",
      });
    }

    if (url.pathname === "/" || url.pathname === "") {
      return new Response(FRONT_PAGE(url), {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return new Response(`Not found. The MCP endpoint is ${url.origin}/mcp\n`, {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },
};
