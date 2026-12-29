#!/usr/bin/env node
// Checks how the engine's follow-up answer is sorted for the page (src/followups.ts), and how
// dates are written (src/dates.ts). Run: node scripts/test-followups.mjs
import assert from "node:assert/strict";
import { createServer } from "vite";

const vite = await createServer({ logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", optimizeDeps: { noDiscovery: true } });
const { sortFollowups, contactText, statusOf } = await vite.ssrLoadModule("/src/followups.ts");
const { niceDate } = await vite.ssrLoadModule("/src/dates.ts");
const entry = (num, o = {}) => ({ num, company: `Company ${num}`, role: "Tester", status: "applied", urgency: "waiting", daysUntilNext: 5, followupCount: 0, contacts: [], followups: [], ...o });
const nums = (l) => l.map((x) => x.num);

const cases = {
  "what is due is due, and was not sent": () => {
    const s = sortFollowups({ entries: [entry(1, { urgency: "overdue", daysUntilNext: -3 }), entry(2, { urgency: "urgent", daysUntilNext: null })], upcoming: [] });
    assert.deepEqual([nums(s.due), s.later, s.sent], [[1, 2], [], []]);
  },
  "an application in both lists shows once, the nearest first": () => {
    const a = entry(1, { daysUntilNext: 9 }), b = entry(2, { daysUntilNext: 2 });
    assert.deepEqual(nums(sortFollowups({ entries: [a, b], upcoming: [b, a] }).later), [2, 1]);
  },
  "what was sent comes from each application's own list, newest first": () => {
    const s = sortFollowups({ entries: [entry(1, { followups: [{ date: "2026-12-01", channel: "Email", contact: "" }] }), entry(2, { followups: [{ date: "2026-12-09", channel: "LinkedIn", contact: "Ravi" }] })] });
    assert.deepEqual(s.sent.map((x) => [x.company, x.date, x.channel, x.contact]), [["Company 2", "2026-12-09", "LinkedIn", "Ravi"], ["Company 1", "2026-12-01", "Email", ""]]);
  },
  "one that went cold, or has no day, asks for nothing": () => {
    const s = sortFollowups({ entries: [entry(1, { urgency: "cold", daysUntilNext: -40 }), entry(2, { daysUntilNext: null })] });
    assert.deepEqual([s.due, s.later, s.sent], [[], [], []]);
    assert.deepEqual(sortFollowups({}), { due: [], later: [], sent: [] });
  },
  "a contact is written in words": () => {
    assert.deepEqual(["interview", "Applied", "odd"].map(statusOf), ["Interview", "Applied", "odd"]);
    assert.equal(contactText([{ name: "Ravi", email: "ravi@example.com" }]), "Ravi (ravi@example.com)");
    assert.equal(contactText([{ name: null, email: "hr@example.com" }]), "hr@example.com");
    assert.deepEqual([contactText([]), contactText(null), contactText("Ravi")], ["", "", "Ravi"]);
  },
  "a date is written in words, and anything else is left alone": () => {
    assert.match(niceDate("2026-12-20"), /^20 Dec 2026$/);
    assert.deepEqual(["2026-13-40", "last week", "", undefined].map(niceDate), ["2026-13-40", "last week", "", ""]);
  },
};

let bad = 0;
for (const [name, run] of Object.entries(cases)) {
  try { run(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}
await vite.close();
process.exit(bad ? 1 : 0);
