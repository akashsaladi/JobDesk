// Reads a career-ops CV back out of its rendered HTML, so it can be written in
// another format (cv-to-latex.mjs) without asking an AI to retype it.
//
// Every shipped template and the section partials mark their parts with the
// same class names (job-role, job-period, edu-title, cert-year, ...), and a
// personal template made from them keeps those names. The extractor below runs
// inside a browser page (Playwright) and returns plain data: no HTML leaves it.
//
// Text keeps two things from the markup: bold (as **text**) and the link on a
// project, certificate or award title (as `url`). Everything else is plain.

/**
 * @typedef {{ text: string, href: string }} ContactItem
 * @typedef {{
 *   key: 'summary'|'competencies'|'experience'|'projects'|'education'|'certifications'|'awards'|'skills'|'other',
 *   title: string,
 *   text?: string,
 *   tags?: string[],
 *   entries?: Record<string, any>[],
 * }} CvSection
 * @typedef {{ lang: string, paper: 'a4'|'letter', name: string, headline: string, contact: ContactItem[], sections: CvSection[] }} CvModel
 */

/**
 * Runs in the page. Kept free of closures over Node values: Playwright sends
 * its source text to the browser.
 */
export function extractCvModelInPage() {
  const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  // Text of a node with <strong>/<b> kept as **bold**; elements matching
  // `skip` (a badge inside a title, a category label inside a line) left out.
  const rich = (node, skip) => {
    if (!node) return '';
    let out = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { out += child.textContent; continue; }
      if (child.nodeType !== 1) continue;
      if (skip && child.matches(skip)) continue;
      const tag = child.tagName;
      if (tag === 'STYLE' || tag === 'SCRIPT') continue;
      const inner = rich(child, skip);
      out += (tag === 'STRONG' || tag === 'B') && inner.trim() ? `**${inner.trim()}**` : inner;
      if (tag === 'BR' || tag === 'LI' || tag === 'DIV' || tag === 'P') out += ' ';
    }
    return out;
  };
  const text = (root, sel, skip) => {
    const el = sel ? root.querySelector(sel) : root;
    return el ? squash(rich(el, skip)) : '';
  };
  // Separators a template puts around a value (", SRM", "(Oracle)", ": text",
  // "96.1% | ") belong to the layout, not to the value.
  const unwrap = (s) => {
    let v = squash(s).replace(/^[,:|·–—-]\s*/, '').replace(/\s*[,|·]\s*$/, '');
    if (/^\(.*\)$/.test(v)) v = v.slice(1, -1).trim();
    return v;
  };
  const hrefOf = (root, sel) => {
    const el = root.querySelector(sel);
    const a = el && (el.tagName === 'A' ? el : el.querySelector('a[href]'));
    return a ? a.getAttribute('href') || '' : '';
  };
  const bullets = (root) => [...root.querySelectorAll('li')].map((li) => squash(rich(li))).filter(Boolean);

  const readers = {
    experience: (sec) => [...sec.querySelectorAll('.job')].map((job) => ({
      company: unwrap(text(job, '.job-company')),
      role: text(job, '.job-role'),
      dates: text(job, '.job-period'),
      location: unwrap(text(job, '.job-location')),
      context: text(job, '.job-context'),
      bullets: bullets(job),
    })),
    projects: (sec) => [...sec.querySelectorAll('.project')].map((p) => ({
      name: text(p, '.project-title', '.project-badge'),
      url: hrefOf(p, '.project-title'),
      badge: text(p, '.project-badge'),
      tech: text(p, '.project-tech'),
      description: text(p, '.project-desc'),
      bullets: bullets(p),
    })),
    education: (sec) => [...sec.querySelectorAll('.edu-item')].map((e) => ({
      title: text(e, '.edu-title', '.edu-org'),
      org: unwrap(text(e, '.edu-org')),
      year: text(e, '.edu-year'),
      location: unwrap(text(e, '.edu-location')),
      description: unwrap(text(e, '.edu-desc')),
    })),
    certifications: (sec) => [...sec.querySelectorAll('.cert-item')].map((c) => ({
      title: text(c, '.cert-title'),
      url: hrefOf(c, '.cert-title'),
      org: unwrap(text(c, '.cert-org')),
      year: text(c, '.cert-year'),
    })),
    awards: (sec) => [...sec.querySelectorAll('.award-item')].map((a) => ({
      title: text(a, '.award-title'),
      url: hrefOf(a, '.award-title'),
      org: unwrap(text(a, '.award-org')),
      year: text(a, '.award-year'),
    })),
    skills: (sec) => [...sec.querySelectorAll('.skill-item')].map((s) => {
      const category = unwrap(text(s, '.skill-category').replace(/:\s*$/, ''));
      return { category, items: unwrap(text(s, null, '.skill-category')) };
    }),
  };
  // Which reader a section needs is decided by what it holds, not by its
  // heading: a renamed heading ("Positions & Achievements") still holds awards.
  const kindOf = (sec) => {
    if (sec.querySelector('.job')) return 'experience';
    if (sec.querySelector('.project')) return 'projects';
    if (sec.querySelector('.edu-item')) return 'education';
    if (sec.querySelector('.cert-item')) return 'certifications';
    if (sec.querySelector('.award-item')) return 'awards';
    if (sec.querySelector('.skill-item')) return 'skills';
    if (sec.querySelector('.competency-tag')) return 'competencies';
    if (sec.querySelector('.summary-text')) return 'summary';
    return 'other';
  };

  const sections = [];
  for (const titleEl of document.querySelectorAll('.section-title')) {
    const sec = titleEl.closest('.section') || titleEl.parentElement;
    if (!sec) continue;
    const key = kindOf(sec);
    const title = squash(titleEl.textContent);
    if (key === 'summary') sections.push({ key, title, text: text(sec, '.summary-text') });
    else if (key === 'competencies') sections.push({ key, title, tags: [...sec.querySelectorAll('.competency-tag')].map((t) => squash(t.textContent)).filter(Boolean) });
    else if (key === 'other') sections.push({ key, title, text: squash(rich(sec, '.section-title')) });
    else sections.push({ key, title, entries: readers[key](sec) });
  }

  const contactRow = document.querySelector('.contact-row');
  const contact = contactRow
    ? [...contactRow.children].map((el) => ({
      text: squash(el.textContent),
      href: el.tagName === 'A' ? el.getAttribute('href') || '' : '',
    })).filter((c) => c.text)
    : [];
  const page = document.querySelector('.page');
  const width = page ? getComputedStyle(page).maxWidth : '';
  return {
    lang: document.documentElement.getAttribute('lang') || 'en',
    // 210mm is A4; the HTML builder writes 8.5in for Letter.
    paper: /^7[89]\d(\.\d+)?px$|210mm/.test(width) ? 'a4' : 'letter',
    name: text(document, 'h1'),
    headline: text(document, '.header-title'),
    contact,
    sections,
  };
}

/**
 * Load a CV's HTML in headless Chromium and read it into a CvModel. Network
 * requests are blocked: the page is our own file and needs nothing remote.
 *
 * @param {string} html
 * @returns {Promise<CvModel>}
 */
export async function readCvModel(html) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route('**/*', (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    return await page.evaluate(extractCvModelInPage);
  } finally {
    await browser.close();
  }
}
