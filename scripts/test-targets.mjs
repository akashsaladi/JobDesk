#!/usr/bin/env node
// Checks that a fit check goes by the jobs the person chose, not by the ones in career-ops'
// starter file (engine/targets.mjs). The people are made up and live in a folder that is
// thrown away. Also that an older job list gets its links back. Run: node scripts/test-targets.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const app = path.join(import.meta.dirname, ".."), box = fs.mkdtempSync(path.join(os.tmpdir(), "job desk targets-"));
/** Runs code in a process of its own, as a person's engine does. */
function engine(root, code) {
  const env = { ...process.env, CAREER_OPS_CODE_ROOT: path.join(app, "career-ops"), CAREER_OPS_ROOT: root };
  const at = (f) => JSON.stringify(pathToFileURL(path.join(app, "engine", f)).href);
  const r = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", code.replace(/@(\S+?\.mjs)/g, (_, f) => at(f))], { env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
const make = (name, roles) => {
  const root = path.join(box, name); fs.mkdirSync(root);
  engine(root, `const { newPerson } = await import(@setup.mjs); await newPerson(${JSON.stringify({ name: "Asha Rao", email: "asha@example.com", city: "Pune", country: "India", roles, currency: "INR", timezone: "Asia/Kolkata", cv: "# Asha Rao\n\n## Skills\n\n- Python" })});`);
  return root;
};
const file = (root) => path.join(root, "modes", "_profile.md"), read = (root) => fs.readFileSync(file(root), "utf8");
const part = (md, heading) => md.slice(md.indexOf(`## ${heading}`)).split(/\n## /)[0];
const again = (root) => engine(root, "const { matchTargets } = await import(@targets.mjs); console.log(JSON.stringify(await matchTargets()));").split("\n").at(-1);
const roles = (root, list) => engine(root, `const { run } = await import(@profile.mjs); await run({ op: "save-prefs", prefs: { roles: ${JSON.stringify(list)} } }, () => {});`);

const template = fs.readFileSync(path.join(app, "career-ops", "modes", "_profile.template.md"), "utf8");
let root;
const cases = {
  "a new person is checked against the jobs they chose": () => {
    root = make("new", ["Accountant", "Tax | Audit <!-- Associate"]);
    const t = part(read(root), "Your Target Roles");
    assert.match(t, /\*\*Accountant\*\*/); assert.match(t, /\*\*Tax Audit !-- Associate\*\*/);
    assert.doesNotMatch(read(root).replace(/<!--[\s\S]*?-->/g, ""), /LLMOps|Agentic|Solutions Architect|Transformation Lead|Technical builder/, "nobody else's jobs or claims");
  },
  "sample facts about someone else are gone, and a notice period isn't made up": () => {
    const yml = fs.readFileSync(path.join(root, "config", "profile.yml"), "utf8");
    assert.doesNotMatch(yml, /espa|your current domain/i);
    assert.match(yml, /^\s*#/m, "the notes in the file are kept");
    assert.equal(engine(root, "const { run } = await import(@profile.mjs); console.log((await run({ op: 'prefs' }, () => {})).noticeDays);"), "null");
  },
  "other jobs in My profile change it, and nothing is written twice": () => {
    roles(root, ["Nurse"]);
    assert.match(part(read(root), "Your Target Roles"), /\*\*Nurse\*\*/);
    assert.doesNotMatch(read(root), /Accountant/);
    const was = read(root); assert.equal(again(root), "[]"); assert.equal(read(root), was);
  },
  "a part somebody changed is theirs": () => {
    fs.writeFileSync(file(root), read(root).replace("| **Nurse** |", "| **Nurse, nights only** |").replace("What the posting asks for in this role", "Emergency care"));
    const mine = part(read(root), "Your Target Roles");
    roles(root, ["Teacher"]);
    assert.equal(part(read(root), "Your Target Roles"), mine);
    assert.match(part(read(root), "Your Adaptive Framing"), /Teacher/, "the untouched part still follows");
  },
  "someone from an older version is put right, and only the starter text goes": () => {
    fs.writeFileSync(file(root), template.replace(/(## Your Exit Narrative\n)[\s\S]*?(?=\n## )/, "$1\nMy own story.\n"));
    assert.equal(again(root), '["_profile.md"]');
    const md = read(root);
    assert.match(part(md, "Your Target Roles"), /\*\*Teacher\*\*/); assert.match(md, /My own story\./);
    assert.equal(part(md, "Your Negotiation Scripts"), part(template, "Your Negotiation Scripts"));
    assert.ok(fs.readdirSync(path.join(root, "modes")).some((f) => f.startsWith("_profile.md.bak")), "the file from before is kept");
  },
  "a file that can't be read with certainty is left alone": () => {
    const odd = `${template}\n<!-- never closed\n`; fs.writeFileSync(file(root), odd);
    assert.equal(again(root), "[]"); assert.equal(read(root), odd);
  },
  "an older list without links takes them from the job's report, and from nowhere else": () => {
    const put = (f, link) => { fs.mkdirSync(path.join(root, "reports"), { recursive: true }); fs.writeFileSync(path.join(root, f), `# Evaluation: Acme\n\n**URL:** ${link}\n\n---\n\n**URL:** https://example.com/in-the-text\n`); };
    put("reports/001-acme.md", "https://example.com/jobs/1"); put("reports/002-none.md", "—"); put("secret.md", "https://example.com/secret");
    const rows = [{ url: "", report: "[001](../reports/001-acme.md)" }, { url: "", report: "[002](../reports/002-none.md)" }, { url: "", report: "[3](../secret.md)" }, { url: "", report: "—" }, { url: "https://example.com/own", report: "[001](../reports/001-acme.md)" }];
    const got = JSON.parse(engine(root, `const { fillLinks } = await import(@tracker.mjs); const l = ${JSON.stringify(rows)}; fillLinks(l); console.log(JSON.stringify(l.map((x) => x.url)));`).split("\n").at(-1));
    assert.deepEqual(got, ["https://example.com/jobs/1", "", "", "", "https://example.com/own"]);
  },
};
let bad = 0;
for (const [name, run] of Object.entries(cases)) {
  try { run(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${String(e.message).slice(0, 900)}`); }
}
fs.rmSync(box, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
