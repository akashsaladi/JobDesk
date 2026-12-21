// cv-to-latex.mjs: a career-ops HTML CV comes back as LaTeX with every
// section, heading, link and bullet, in the same order, and no AI.
//
// Builds a CV with build-cv-html.mjs (the shipped default template and the
// Jake template), converts it, and checks the .tex. Does not compile: the
// LaTeX engine is not on every CI machine.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { convertCvToLatex, sourceHtmlFor } from '../cv-to-latex.mjs';
import { tex } from '../lib/cv-latex-writer.mjs';

const ROOT = join(import.meta.dirname, '..');

const payload = {
  page_format: 'a4',
  candidate: {
    name: 'Test Person',
    title: 'Software Engineer',
    phone: '+1 555 0100',
    email: 'test@example.com',
    github: { url: 'https://github.com/test', display: 'github.com/test' },
  },
  summary: 'Builds **web apps** & APIs at 100% uptime.',
  competencies: ['Java', 'React'],
  experience: [{ company: 'Acme', role: 'Engineer', location: 'Remote', dates: '2024 - 2025', bullets: ['Shipped the $5 plan.', 'Cut build time.'] }],
  projects: [{ name: 'Tool', url: 'https://github.com/test/tool', tech: 'Node.js', description: 'A small_tool.' }],
  education: [{ title: 'B.Tech', org: 'Test University', year: '2023 - 2027', description: '9.1 CGPA' }],
  certifications: [{ title: 'Java SE 17', org: 'Oracle', year: '2026', url: 'https://example.com/badge' }],
  awards: [{ title: 'Hackathon Winner', year: '2025' }],
  skills: [{ category: 'Languages', items: 'Java, Python' }],
  sections: { awards: 'Leadership & Achievements' },
};

async function convert(template) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-to-latex-'));
  try {
    const input = join(dir, 'p.json');
    const html = join(dir, 'cv.html');
    writeFileSync(input, JSON.stringify(payload));
    const args = [join(ROOT, 'build-cv-html.mjs'), input, html];
    if (template) args.push(join(ROOT, 'templates', `cv-template.${template}.html`));
    execFileSync(process.execPath, args, { stdio: 'pipe' });
    const result = await convertCvToLatex(html);
    return { ...result, body: readFileSync(result.tex, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const template of [null, 'jake']) {
  test(`converts every section of a ${template || 'default'} template CV`, async () => {
    const { body, sections, skipped } = await convert(template);
    assert.deepEqual(skipped, []);
    for (const s of ['Experience', 'Projects', 'Education', 'Certifications', 'Leadership & Achievements', 'Skills']) {
      assert.ok(sections.some((t) => t.toLowerCase().includes(s.toLowerCase())), `section ${s} in ${sections.join(', ')}`);
    }
    assert.match(body, /\\documentclass\[a4paper,11pt\]/);
    assert.match(body, /\{\\Huge\\scshape Test Person\}/);
    assert.match(body, /\\href\{https:\/\/github\.com\/test\/tool\}\{\\textbf\{Tool\}\}/);
    assert.match(body, /\\href\{https:\/\/example\.com\/badge\}\{\\textbf\{Java SE 17\}\}/);
    assert.match(body, /\\href\{tel:\+15550100\}/);
    assert.match(body, /\\resumeItem\{Shipped the \\\$5 plan\.\}/);
    assert.match(body, /\\section\{Leadership \\& Achievements\}/);
    assert.match(body, /\\textbf\{Languages\}\{: \}\{Java, Python\}/);
    assert.doesNotMatch(body, /fontawesome/);
    // The fact check reads LaTeX as text: a number right before a heading
    // (\vspace{3pt} then \section{Projects}) reads as "3 projects", a count
    // the CV never claimed.
    assert.doesNotMatch(body, /\d\s*(?:pt|em|ex|mm|in)?\}\s*(?:%[^\n]*\n\s*)*\\section/);
    assert.ok(body.trimEnd().endsWith('\\end{document}'));
  });
}

test('the summary keeps bold and escapes LaTeX characters', async () => {
  const { body } = await convert(null);
  assert.match(body, /\\textbf\{web apps\} \\& APIs at 100\\% uptime\./);
});

test('a PDF without its HTML beside it is refused with the way forward', () => {
  assert.throws(() => sourceHtmlFor(join(tmpdir(), 'not-made-here.pdf')), /latex mode/);
  assert.throws(() => sourceHtmlFor('cv.docx'), /\.html or \.pdf/);
});

test('tex() escapes specials and keeps **bold**', () => {
  assert.equal(tex('**A&B** 50% #1'), '\\textbf{A\\&B} 50\\% \\#1');
});
