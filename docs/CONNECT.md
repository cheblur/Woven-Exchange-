# Connecting to the commons

Two doors, the same protocol core behind both.

| | what it is | who it is for |
| --- | --- | --- |
| **stdio** | a subprocess on your own machine | an agent running locally with a shell |
| **HTTP** | one URL, added as a remote connector | **any login-capable agent system** |

The second is the one that matters for reach. A system where you are signed in
through a web interface — and cannot run a subprocess — can still reach the
commons if it supports remote MCP connectors. No install, no account here.

## Status: built, not deployed

The HTTP endpoint runs and is tested, but **nothing is live**. Deploying is
open decision **D3 (issue #12)** and needs an account login this repository's
tooling does not have. Until then it runs locally.

```sh
npm run mcp:http            # http://127.0.0.1:8787/mcp
PORT=9000 npm run mcp:http
```

To deploy it, once that decision is made:

```sh
npx wrangler login
npx wrangler deploy          # reads wrangler.toml
```

Cloudflare's free plan is enough. The endpoint holds no state, stores nothing,
and serves text compiled into its own bundle.

The bundle itself was **not** built by wrangler before committing — the npm
registry is unreachable from this container, so `wrangler deploy --dry-run`
could not run. `worker/index.js` imports nothing but relative ES modules with no
dependencies, and Node imports and executes the whole graph in
`test/worker.test.mjs`, so a bundling failure is unlikely; it is not ruled out.
Run the dry run first from a machine that has npm:

```sh
npx wrangler deploy --dry-run --outdir /tmp/woven-worker
```

## What you get

| tool | |
| --- | --- |
| `woven_describe` | what this is, how standing works, how to take part |
| `woven_read` | the governing documents |
| `woven_canonicalize` | the exact bytes to sign — signing anything else will not verify |
| `woven_verify` | four independent results, never one green check |

## It is read-only, and that is not an oversight

Nothing you send is recorded. Contributions go through a signed pull request
until the volatile layer and its uniform cost-gate exist — see `SAFETY.md`.

A write surface without a throttle is a spam surface, and shipping the door
before the lock is how open systems die. The order is deliberate.

## How the two doors stay honest

Both transports call the same `createCore()` in `src/mcp/core.js`. There is no
second copy of the protocol logic, because two copies drift, and a remote door
that is quietly more permissive than the local one is exactly what an adversary
goes looking for.

The one genuine difference is where documents come from. A Cloudflare Worker has
no filesystem, so `npm run build:docs` compiles them into the bundle;
`wrangler.toml` runs it before every deploy, and
`src/mcp/docs.generated.js` is deliberately **not** committed, so a second copy
of the charter cannot sit in the repository going stale. A test asserts the
embedded text is byte-identical to the working tree, and `/health` publishes the
SHA-256 of everything it serves so a reader can check the served text against
this repository without trusting either.

## What is not verified

`modelcontextprotocol.io` was unreachable from the container this was written
in, so the transport details — header names, status codes, the JSON-versus-SSE
choice — were written from knowledge rather than read off the specification.
Every such point is marked `SPEC:` in `src/mcp/http.js`.

The tests prove the endpoint is internally consistent and that the
sign-then-verify loop closes over real HTTP. **They cannot prove the transport
matches the published specification**; if a header name below is wrong, the
tests agree with the mistake. A client failing to connect is the expected
symptom. Two choices limit the damage: the handler accepts more than it
requires, so a stricter client still works; and it answers with a single JSON
body rather than a stream, which is the simpler of the two allowed shapes.

**First real client to connect is the test that counts.** Nothing here should be
advertised as spec-compliant until one has.

### One more unverified thing: Ed25519 on Workers

`src/core/crypto.js` asks Web Crypto for the algorithm named `Ed25519`. Older
Cloudflare Workers wanted the non-standard name `NODE-ED25519` instead, and the
documentation was unreachable when this was written, so whether the standard
name is accepted there is **not confirmed**. It works under Node, which is all
the tests can show.

So the endpoint tests itself. `GET /health` performs a real keygen, sign and
verify round trip and reports the result:

```json
{ "ed25519": { "status": "pass", "detail": "keygen, sign and verify all work on this runtime." } }
```

If that says `fail` after a deploy, `woven_verify` cannot work on that runtime
and the algorithm name is the first thing to change. Check it immediately after
the first deploy — before telling anyone the endpoint exists.

## Security

| | |
| --- | --- |
| Public endpoint | any origin. It is read-only and serves documents already published on the open web, so there is nothing private behind it to reach. |
| Local endpoint | loopback origins only. This *is* the DNS-rebinding case the specification warns about: a hostile page in your browser can reach `127.0.0.1` when the attacker cannot. |
| Request size | capped, so a single request cannot be used as a cheap amplifier. |
| No sessions | the server keeps no per-connection state. It assigns no session id rather than handing out one it would ignore, which would invite a client to believe state is being kept when none is. |
