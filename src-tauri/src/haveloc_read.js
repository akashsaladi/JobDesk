// Runs inside the Haveloc window to read what the page shows. It only reads:
// no clicks, no typing, no requests. BASE is filled in with the portal's address.
(() => {
  const BASE = __BASE__;
  const here = location.href;
  // Set just before Job Desk moves the window to another page, so an old page is never read as the new one.
  const old = !!window.__jdOld;
  if (!here.startsWith(BASE + "/") && here !== BASE) return { ok: false, url: here, old };
  const clean = (s) => String(s == null ? "" : s).replace(/[ \t\u00a0]+/g, " ").trim();
  const text = (document.body ? document.body.innerText : "").slice(0, 300000);

  // Tables, one array of cell texts per row.
  const tables = [...document.querySelectorAll("table")].slice(0, 5).map((t) =>
    [...t.rows].slice(0, 500).map((r) => [...r.cells].map((c) => clean(c.innerText).replace(/\s*\n\s*/g, " | ").slice(0, 400))));

  // Links to other pages of the same site.
  const links = [];
  for (const a of document.querySelectorAll("a[href]")) {
    if (links.length >= 400) break;
    if (a.href.startsWith(BASE + "/")) links.push([a.href, clean(a.innerText).slice(0, 200)]);
  }

  // Job rows open their page with a click, not a link, so read the job records the
  // page is already showing (its React props) to learn each job's own address.
  const records = [];
  const seen = new Set();
  const looked = new WeakSet();
  const jobLike = (o) => o && typeof o === "object" && !Array.isArray(o)
    && ("jobTitle" in o || "companyName" in o) && (o.id != null || o.uuid != null || o.jobUuid != null);
  const flat = (o) => {
    const r = {};
    // The ids first: a job's own address is made of them.
    for (const k of ["id", "uuid", "jobUuid", "companyId", "companyUuid", ...Object.keys(o).slice(0, 150)]) {
      const v = o[k];
      if (v == null || typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 3000)) r[k] = v;
    }
    return r;
  };
  const take = (o) => {
    const id = String(o.uuid != null ? o.uuid : o.jobUuid != null ? o.jobUuid : o.id);
    if (seen.has(id) || records.length >= 1000) return;
    seen.add(id);
    records.push(flat(o));
  };
  const scan = (v) => {
    if (!v || typeof v !== "object" || looked.has(v)) return;
    looked.add(v);
    if (Array.isArray(v)) { for (const x of v.slice(0, 1000)) if (jobLike(x)) take(x); }
    else if (jobLike(v)) take(v);
  };
  try {
    const els = [...document.querySelectorAll("tr, [role=listitem], article, li, main, [role=region]")].slice(0, 3000);
    for (const el of els) {
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      let f = key ? el[key] : null;
      for (let i = 0; f && i < 12; i++, f = f.return) {
        const p = f.memoizedProps;
        if (p && typeof p === "object") for (const k in p) if (k !== "children") scan(p[k]);
      }
    }
  } catch (e) { /* the text is still enough */ }

  const rows = records.length > 0 || tables.some((t) => t.length > 1);
  // Haveloc's loading screen shows a slogan, and says "Loading" only to screen readers.
  // Under it the page looks finished but has no jobs.
  // A job's own page has these headings once it is drawn. Parts of it may go on loading after that.
  const job = here.startsWith(BASE + "/jobs/details");
  const shown = job ? /(^|\n)\s*(apply by|about the job|who can apply|student eligibility criteria|ctc|(internship )?stipend)\s*(\n|$)/i.test(text) : rows;
  // Haveloc fetches its words apart from the page. Until they come it shows their names, such as
  // "detail.loading". That looks finished, and it isn't. A drawn job always has the back link.
  const names = job && /(^|\n)\s*detail\.(loading|loadFailed|notFound|backLink)\s*(\n|$)/i.test(text);
  // Before the job is there the page can be empty but for the menu, with nothing that says it is loading.
  // It is waited for, unless Haveloc has said it can't show the job.
  const over = /(couldn.t load (this job|your account)|this job doesn.t exist|session limit reached)/i.test(text);
  const loading = names || !shown && (job && !over && performance.now() - (window.__jdFrom || 0) < 20000 || !!document.querySelector('.haveloc-message-loader, .dot-pulse--page, [role=status][aria-label^="Loading"]')
    || /(^|\n)\s*Loading[^\n]{0,30}(\u2026|\.\.\.)\s*(\n|$)/.test(text.slice(0, 3000)));
  // The count is there before the rows are.
  const listed = Number((/([\d,]+)\s+jobs?\s+listed/i.exec(text) || [])[1]?.replace(/,/g, "") || 0);
  const busy = !!document.querySelector("[aria-busy=true], [role=progressbar]") || (listed > 0 && !rows);
  return { ok: true, old, url: here, title: document.title, text, tables, links, records, busy, loading };
})()
