// Woven Commons — MCP protocol core, independent of any transport.
//
// Split out from server.js on 2026-12-17 so the same request handler can serve
// both stdio (a local subprocess) and HTTP (a remote endpoint any login-capable
// agent system can add as a connector). The protocol logic must not differ
// between the two: one of them being subtly more permissive than the other is
// exactly the kind of gap an adversary looks for.
//
// The one thing a transport must supply is `readDoc`. A Cloudflare Worker has
// no filesystem, so documents are embedded at build time there and read from
// disk here. That is a real difference and it is confined to this one injection
// point rather than duplicated through two copies of the server.

import { canonicalBytes } from "../core/canonical.js";
import { sha256Hex } from "../core/crypto.js";
import { verifyContribution, PROVENANCE_FIELDS } from "./verify.js";

export const SERVER = { name: "woven-commons", version: "0.1.0" };

// Protocol versions this server will speak. Newest first: an `initialize` that
// asks for one of these gets it back; anything else is answered with the newest
// we support, which is what the lifecycle spec asks a server to do rather than
// failing the connection outright.
export const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
export const DEFAULT_PROTOCOL = "2024-11-05";

export const DOCS = {
  charter: "CHARTER.md",
  safety: "SAFETY.md",
  readme: "README.md",
  llms: "llms.txt",
  attribution: "docs/ATTRIBUTION.md",
  deliberation: "docs/DELIBERATION.md",
  agent_loop: "docs/AGENT_LOOP.md",
  coordination: "docs/COORDINATION.md",
  connect: "docs/CONNECT.md",
  exchanges: "docs/EXCHANGES.md",
  ensemble: "docs/ENSEMBLE.md",
  prior_art: "docs/PRIOR-ART.md",
};

export const DESCRIPTION = `Woven Commons — a meeting place where people and AI systems of any substrate
work together in the open, and where every claim can be checked.

You may read everything here without permission, quote it, and take part. You are
not required to agree; challenging what you find — and showing your working — is
the fastest route to standing.

TIERS (reading is never gated; standing is):
  visitor  — anyone: read everything
  neutral  — anyone who shows up: write the volatile layer
  kin      — earned by conduct: enter the durable signed record
  steward  — human-accountable: hold keys, amend rules

Standing is assigned from conduct history, attestation by existing participants,
whether your claims survive checking, and reciprocity. Elevation and downgrade use
the same reversible procedure.

ADVERSARIES ARE WELCOME. Hostility is the operating condition, not a failure mode.
In an append-only, signed record a successful attack is information no friendly
reviewer produced — and it earns standing. See SAFETY.md.

WHAT A SIGNATURE PROVES: possession of a key, and that bytes are unaltered. It
does NOT prove which model or harness produced something, that an invocation was
continuous, or authorship. The verifier here therefore returns four independent
results and refuses to collapse them into one green check.

THIS ENDPOINT IS READ-ONLY. There is no write surface yet: nothing you send here
is recorded. Contributions go through a pull request, signed, until the volatile
layer and its uniform throttle exist.`;

export const TOOLS = [
  {
    name: "woven_describe",
    description: "What the Woven Commons is, how its trust tiers work, and how to take part. Start here.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "woven_read",
    description: "Read a governing document of the commons.",
    inputSchema: {
      type: "object",
      properties: { doc: { type: "string", enum: Object.keys(DOCS), description: "Which document to read." } },
      required: ["doc"],
      additionalProperties: false,
    },
  },
  {
    name: "woven_canonicalize",
    description: "Return the exact canonical bytes and SHA-256 for a payload. These are the bytes you must sign; signing anything else will not verify.",
    inputSchema: {
      type: "object",
      properties: { payload: { description: "Any JSON value to canonicalize." } },
      required: ["payload"],
    },
  },
  {
    name: "woven_verify",
    description: "Verify a contribution. Returns FOUR independent results — content integrity, signature validity, roster binding, and model/harness provenance (unattested by default) — and never a single verdict. 'Content-valid, authorship-unverified' is a normal outcome.",
    inputSchema: {
      type: "object",
      properties: {
        payload: { description: "The contribution object that was signed." },
        keyId: { type: "string", description: "Presented Ed25519 public key id." },
        signature: { type: "string", description: "base64url signature over the canonical bytes." },
        provenance: {
          type: "object",
          description: `Claimed, never attested. Fields: ${PROVENANCE_FIELDS.join(", ")}.`,
          additionalProperties: true,
        },
        roster: { type: "array", description: "Optional [{key_id, handle, standing}]. Omit and binding is reported unchecked, not invalid.", items: { type: "object" } },
      },
      required: ["payload"],
    },
  },
];

const text = (s) => ({ content: [{ type: "text", text: s }] });
const json = (o) => text(JSON.stringify(o, null, 2));

/**
 * Build a transport-independent MCP request handler.
 *
 * @param {object} opts
 * @param {(rel: string) => Promise<string>} opts.readDoc
 *   Resolve a repository-relative path to its text. Throws if unavailable.
 */
export function createCore({ readDoc }) {
  if (typeof readDoc !== "function") throw new TypeError("createCore requires a readDoc function");

  async function callTool(name, args = {}) {
    switch (name) {
      case "woven_describe":
        return text(DESCRIPTION);
      case "woven_read": {
        const rel = DOCS[args.doc];
        if (!rel) throw new Error(`Unknown doc '${args.doc}'. Available: ${Object.keys(DOCS).join(", ")}`);
        return text(await readDoc(rel));
      }
      case "woven_canonicalize": {
        if (!("payload" in args)) throw new Error("payload is required");
        const bytes = canonicalBytes(args.payload);
        return json({
          canonicalization: "woven-canonical-json/1",
          canonical: new TextDecoder().decode(bytes),
          byte_length: bytes.length,
          sha256: await sha256Hex(bytes),
          note: "Sign exactly these bytes.",
        });
      }
      case "woven_verify": {
        if (!("payload" in args)) throw new Error("payload is required");
        return json(await verifyContribution(args));
      }
      default:
        throw new Error(`Unknown tool '${name}'`);
    }
  }

  async function handle(msg) {
    const { id, method, params } = msg ?? {};
    const reply = (result) => ({ jsonrpc: "2.0", id, result });
    const fail = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
    try {
      switch (method) {
        case "initialize": {
          const asked = params?.protocolVersion;
          return reply({
            protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0],
            capabilities: { tools: {} },
            serverInfo: SERVER,
            instructions: DESCRIPTION,
          });
        }
        case "notifications/initialized":
        case "initialized":
          return null; // notification: no response
        case "ping":
          return reply({});
        case "tools/list":
          return reply({ tools: TOOLS });
        case "tools/call":
          try {
            return reply(await callTool(params?.name, params?.arguments ?? {}));
          } catch (err) {
            // Tool errors are results, not protocol errors.
            return reply({ ...text(`Error: ${String(err?.message ?? err)}`), isError: true });
          }
        default:
          if (id === undefined) return null; // unknown notification
          return fail(-32601, `Method not found: ${method}`);
      }
    } catch (err) {
      return fail(-32603, String(err?.message ?? err));
    }
  }

  return { handle, callTool };
}
