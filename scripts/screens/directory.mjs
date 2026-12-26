// The employer directory in "Companies you follow": waiting for it, the places to start, and
// what it says is followed. The employers are made up.
export function pretend(t, o) {
  if (!o.directory) return;
  t.dir = "ok"; // or "hang": no answer until t.answerDirectory(). "fail": an error.
  t.waiting = [];
  t.answerDirectory = () => t.waiting.splice(0).forEach((f) => f());
  const hit = (name, x) => ({ name, url: `https://${name.toLowerCase().replace(/ /g, "-")}.example.com`, ats: "lever", jobs: null, ...x });
  const entry = (index, name, on, x) => ({ index, name, url: `https://${name.toLowerCase().replace(/ /g, "-")}.example.com`, provider: "", on, ...x });
  t.list = {
    mapOn: false, file: "", missing: false, boards: [{ index: 0, name: "Internshala", url: "", provider: "internshala", on: true, scannable: true }],
    companies: [entry(0, "Oak Bank", true), entry(1, "Paper Page", true), entry(2, "Willow Labs", false)],
    india: { internshala: { name: "Internshala", present: true, on: true } },
  };
  const readable = { "Oak Bank": true, "Paper Page": false, "Willow Labs": true };
  const list = (check) => JSON.parse(JSON.stringify(check ? { ...t.list, companies: t.list.companies.map((c) => ({ ...c, scannable: readable[c.name] ?? true })) } : t.list));
  t.more.push((m, ok, say) => {
    const a = m.latex;
    if (a?.action === "find-list") { ok(list(a.check)); return true; }
    if (a?.action === "find-add") { t.list.companies.push(entry(t.list.companies.length, a.name, true, { url: a.url })); ok(list()); return true; }
    if (a?.action !== "find-directory") return false;
    const start = !a.query && !a.offset;
    const answer = () => ok({
      total: 4321, employers: 1234, hits: [hit("Oak Bank"), hit("Willow Labs"), hit("Reed Works")],
      picks: start ? [{ group: "Banks and payments", hits: [hit("Oak Bank"), hit("Maple Pay", { ats: "phenom", provider: "phenom" })] }, { group: "Health and science", hits: [hit("Fern Health")] }] : [],
    });
    if (t.dir === "fail") say({ id: m.id, error: "The files could not be read." });
    else if (t.dir === "hang") t.waiting.push(answer);
    else answer();
    return true;
  });
}

export const cases = ({ open, assert, sleep }) => {
  const LATE = "The employer directory is taking too long.";
  /** The Find page with the company list open on Discover, and a directory that behaves like this. */
  const discover = async (dir) => {
    const p = await open(false, { directory: true });
    await p.js((d) => { window.t.dir = d; window.__jdDirectoryLimit = 600; }, dir);
    await p.click("Follow companies");
    await p.click("Discover companies");
    return p;
  };
  const search = (p, text) => p.js((v) => { const e = document.querySelector('[aria-label="Search the employer directory"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, text);
  const READY = "1,234 employers can be followed. Job Desk only scans the ones you follow.";

  return {
    "directory: one that never answers says so, and Try again recovers": async () => {
      const p = await discover("hang");
      await p.says(LATE);
      await p.js(() => { window.t.dir = "ok"; });
      await p.click("Try again");
      await p.says(READY);
      assert.equal(await p.has(LATE), false);
    },
    "directory: one that can't be read says so, and Try again recovers": async () => {
      const p = await discover("fail");
      await p.says("Could not read the employer directory.");
      // The time limit passing later doesn't change what went wrong.
      await sleep(900);
      assert.equal(await p.has(LATE), false);
      await p.js(() => { window.t.dir = "ok"; });
      await p.click("Try again");
      await p.says(READY);
    },
    "directory: a late answer is still shown": async () => {
      const p = await discover("hang");
      await p.says(LATE);
      await p.js(() => window.t.answerDirectory());
      await p.says(READY);
      assert.equal(await p.has(LATE), false);
    },
    "directory: leaving the tab and coming back asks again": async () => {
      const p = await discover("hang");
      await p.says(LATE);
      await p.js(() => { window.t.dir = "ok"; });
      await p.click("My companies");
      await p.says("Your companies and job sites");
      await p.click("Discover companies");
      await p.says(READY);
    },
    "directory: the places to start are shown, and followed only by a click": async () => {
      const p = await discover("ok");
      await p.says("Good places to start");
      await p.says("Maple Pay");
      assert.deepEqual(await p.calls("find-add"), []);
      const groups = () => p.js(() => [...document.querySelectorAll("[role=dialog] details")].map((d) => [d.querySelector("summary").textContent, d.open]));
      assert.deepEqual(await groups(), [["Banks and payments2", true], ["Health and science1", false]]);
      const row = (name) => p.js((n) => [...document.querySelectorAll("[role=dialog] .co-row")].filter((e) => e.querySelector(".link-btn")?.textContent === n).map((e) => [e.querySelector(".small").textContent, e.querySelector(".btn").textContent]), name);
      assert.deepEqual(await row("Oak Bank"), [["lever · You follow this", "Unfollow"], ["lever · You follow this", "Unfollow"]]);
      assert.deepEqual(await row("Willow Labs"), [["lever · In your list, switched off", "Follow"]]);
      assert.deepEqual(await row("Maple Pay"), [["phenom", "Follow"]]);
      await p.until("Follow on Maple Pay", () => { const b = document.querySelector('[aria-label="Follow Maple Pay"]'); if (!b || b.disabled) return false; b.click(); return true; });
      await p.until("Maple Pay followed", () => !!document.querySelector('[aria-label="Unfollow Maple Pay"]'));
      assert.deepEqual((await p.calls("find-add")).map((a) => [a.name, a.url, a.provider]), [["Maple Pay", "https://maple-pay.example.com", "phenom"]]);
      // They are for someone who isn't looking for a name yet.
      await search(p, "reed");
      await p.says("4,321 job pages match");
      assert.equal(await p.has("Good places to start"), false);
    },
    "directory: the count is the Find page's, and a page no scan can read is marked": async () => {
      const p = await open(false, { directory: true });
      const text = "2 companies and 1 job site";
      await p.says(text);
      await p.click("Follow companies");
      await p.until("the same count in the list", (x) => document.querySelector(".scrim.on [role=dialog]")?.innerText.includes(`${x} on`), text);
      await p.says("Can't be scanned: open its careers page yourself");
      const marked = await p.js(() => [...document.querySelectorAll("[role=dialog] .co-row")].filter((e) => e.innerText.includes("Can't be scanned")).map((e) => e.querySelector(".link-btn").textContent));
      assert.deepEqual(marked, ["Paper Page"]);
    },
  };
};
