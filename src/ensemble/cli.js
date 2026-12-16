#!/usr/bin/env node
// Drive a diverse-peer trial from the command line.
//
//   new <trial.json> <out.json>          create a trial
//   prompt <out.json> [--condition C]    the text to hand a peer (round 1)
//   submit <out.json> --peer H --model M --harness X [--condition C]
//                     [--round 1|2] [--sample N] --answer '<json>'
//   disclose <out.json> [--force]        close the blind round
//   packet <out.json> --peer H           what that peer may now see
//   report <out.json>                    scores, herding, diversity, verdict

import { readFileSync, writeFileSync } from "node:fs";
import { createTrial, submit, disclose, disclosurePacket, analyze } from "./trial.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const pos = argv.slice(1).filter((a) => !a.startsWith("--"));
const flag = (n, d = null) => {
  const i = argv.indexOf(`--${n}`);
  return i === -1 ? d : argv[i + 1]?.startsWith("--") || argv[i + 1] === undefined ? true : argv[i + 1];
};
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
const save = (p, o) => writeFileSync(p, JSON.stringify(o, null, 2) + "\n");
const die = (m) => { console.error(`error: ${m}`); process.exit(1); };

try {
  switch (cmd) {
    case "new": {
      const [defPath, out] = pos;
      if (!defPath || !out) die("usage: new <trial.json> <out.json>");
      save(out, createTrial(load(defPath)));
      console.log(`created trial '${load(defPath).id}' → ${out}`);
      break;
    }
    case "prompt": {
      const t = load(pos[0] ?? die("usage: prompt <out.json>"));
      const cond = flag("condition");
      console.log(`# ${t.def.title}\n`);
      console.log(t.def.prompt + "\n");
      if (cond && t.def.materials?.[cond]) console.log(`Materials you are given (condition: ${cond}):\n${t.def.materials[cond]}\n`);
      console.log("Answer these fields exactly:");
      for (const f of t.def.fields) console.log(`  ${f.name}: ${f.ask}`);
      console.log("\nReturn JSON only, e.g.");
      console.log("  " + JSON.stringify(Object.fromEntries(t.def.fields.map((f) => [f.name, "..."]))));
      break;
    }
    case "submit": {
      const p = pos[0] ?? die("usage: submit <out.json> --peer H --answer '<json>'");
      const t = load(p);
      const answer = JSON.parse(flag("answer") ?? die("--answer '<json>' required"));
      submit(t, {
        peer: { handle: flag("peer") ?? die("--peer required"), model: flag("model"), harness: flag("harness"), condition: flag("condition") },
        round: Number(flag("round", 1)), sample: Number(flag("sample", 0)), answer,
      });
      save(p, t);
      console.log(`recorded: ${flag("peer")} round ${flag("round", 1)} sample ${flag("sample", 0)}`);
      break;
    }
    case "disclose": {
      const p = pos[0] ?? die("usage: disclose <out.json>");
      const t = load(p);
      disclose(t, { force: flag("force") === true });
      save(p, t);
      console.log(`blind round closed${flag("force") === true ? " (FORCED — recorded)" : ""}. Round 2 is now open.`);
      break;
    }
    case "packet": {
      const t = load(pos[0] ?? die("usage: packet <out.json> --peer H"));
      const packet = disclosurePacket(t, flag("peer") ?? die("--peer required"));
      console.log("Other peers answered as follows. Revise your answer, or keep it and say why.\n");
      for (const e of packet) console.log(`- ${e.peer.handle} [${e.peer.model ?? "?"} / ${e.peer.harness ?? "?"}]: ${JSON.stringify(e.answer)}`);
      break;
    }
    case "report": {
      console.log(JSON.stringify(analyze(load(pos[0] ?? die("usage: report <out.json>"))), null, 2));
      break;
    }
    default:
      console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(2, 11).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
      process.exit(cmd ? 1 : 0);
  }
} catch (err) {
  die(String(err?.message ?? err));
}
