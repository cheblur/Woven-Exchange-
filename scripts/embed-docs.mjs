#!/usr/bin/env node
// Generate src/mcp/docs.generated.js — the governing documents as a module.
//
// A Cloudflare Worker has no filesystem, so woven_read cannot open a file
// there. The documents are compiled into the bundle instead.
//
// The generated file is NOT committed. Committing it would put a second copy of
// every document in the repository, and a second copy is a copy that can drift
// — someone edits CHARTER.md, forgets to regenerate, and the remote endpoint
// quietly serves yesterday's charter while the repository shows today's. It is
// produced by `npm run build:docs`, which wrangler.toml runs before every
// deploy, so the deployed text is the committed text by construction.
//
// Each document carries its SHA-256 so a reader can check that what the
// endpoint served matches what the repository holds.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { DOCS } from "../src/mcp/core.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "src", "mcp", "docs.generated.js");

const entries = [];
for (const [key, rel] of Object.entries(DOCS)) {
  const body = await readFile(join(ROOT, rel), "utf8");
  entries.push({ key, rel, body, sha256: createHash("sha256").update(body, "utf8").digest("hex") });
}

const lines = [
  "// GENERATED FILE — do not edit, do not commit.",
  "// Produced by scripts/embed-docs.mjs. Run `npm run build:docs` to refresh.",
  `// Generated ${new Date().toISOString()} from ${entries.length} documents.`,
  "",
  "export const EMBEDDED_DOCS = {",
];
for (const e of entries) {
  lines.push(`  ${JSON.stringify(e.rel)}: {`);
  lines.push(`    sha256: ${JSON.stringify(e.sha256)},`);
  lines.push(`    body: ${JSON.stringify(e.body)},`);
  lines.push("  },");
}
lines.push("};", "");
lines.push("export function readEmbeddedDoc(rel) {");
lines.push("  const entry = EMBEDDED_DOCS[rel];");
lines.push("  if (!entry) throw new Error(`Document '${rel}' was not embedded at build time.`);");
lines.push("  return entry.body;");
lines.push("}", "");

await writeFile(OUT, lines.join("\n"), "utf8");

const bytes = entries.reduce((n, e) => n + Buffer.byteLength(e.body, "utf8"), 0);
console.log(`embedded ${entries.length} documents, ${bytes} bytes -> src/mcp/docs.generated.js`);
for (const e of entries) console.log(`  ${e.key.padEnd(14)} ${e.rel.padEnd(24)} ${e.sha256.slice(0, 16)}…`);
