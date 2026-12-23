// The real engine, working in a made-up person's folder.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { CV, HAVELOC, day, newHome, startEngine, tracker } from "./helper.mjs";

function engine(t) {
  const h = newHome();
  const e = startEngine(h.person);
  t.after(async () => { await e.stop(); h.remove(); });
  return { ...h, ...e };
}

describe("engine", { concurrency: true }, () => {
  test("setting up a new person writes their profile and resume", async (t) => {
    const { person, action } = engine(t);
    await action({ action: "new-person", name: "Asha Rao", email: "asha@example.com", city: "Pune", country: "India", roles: "Data Analyst", salary: "", currency: "INR", timezone: "Asia/Kolkata", cv: CV });
    assert.ok(fs.existsSync(path.join(person, "config", "profile.yml")));
    assert.equal(fs.readFileSync(path.join(person, "cv.md"), "utf8").trim(), CV.trim());
  });

  test("a status change is saved, and one made on old data is refused", async (t) => {
    const { person, route } = engine(t);
    fs.writeFileSync(path.join(person, "data", "applications.md"), tracker([{ company: "Acme", role: "Data Analyst" }]));
    assert.equal((await route("pipeline")).json.applications[0].company, "Acme");
    assert.equal((await route("status", { n: "1", status: "Applied", expectStatus: "Evaluated" })).status, 200);
    assert.equal((await route("pipeline")).json.applications[0].status, "Applied");
    assert.equal((await route("status", { n: "1", status: "Rejected", expectStatus: "Evaluated" })).status, 409);
  });

  test("Haveloc jobs are added once, and a closed one can move to My jobs", async (t) => {
    const { person, action, route } = engine(t);
    const link = `${HAVELOC}/jobs/details?jid=7&juuid=u-1`;
    const jobs = [{ link, company: "Acme", role: "Data Analyst", ctc: "8 LPA", location: "Pune", applyBy: day(-2) }];
    assert.equal((await action({ action: "haveloc", step: "save", base: HAVELOC, jobs })).added.length, 1);
    const again = await action({ action: "haveloc", step: "save", base: HAVELOC, jobs });
    assert.deepEqual([again.added.length, again.already], [0, 1]);

    const { inbox } = (await route("pipeline")).json;
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].url, link);
    // The fit check reads the saved posting, so it needs no sign-in.
    const { ref } = await action({ action: "haveloc", step: "ref", url: link });
    assert.ok(fs.existsSync(path.join(person, ref.replace("local:", ""))));

    await action({ action: "tracker", op: "move", url: link, company: "Acme", role: "Data Analyst", location: inbox[0].location, compensation: "8 LPA" });
    const { applications } = (await route("pipeline")).json;
    assert.equal(applications.length, 1);
    assert.equal(applications[0].url, link);
  });

  test("files outside the person's folder can't be deleted", async (t) => {
    const { home, action } = engine(t);
    const outside = path.join(home, "keep.txt");
    fs.writeFileSync(outside, "keep");
    assert.equal((await action({ action: "trash", paths: [outside] })).failed.length, 1);
    assert.ok(fs.existsSync(outside));
  });
});
