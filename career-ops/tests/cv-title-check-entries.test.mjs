// parseCvExperienceEntries() keeps every company heading parseCvExperience()
// walks, incomplete ones included, with the cv.md lines it read them from.
// The web app's CV pre-check finds "a job with no dates" through it, and its
// date fix writes at those lines, so both the list and the line numbers are
// pinned here, along with parseCvExperience() returning exactly what it did.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCvExperience, parseCvExperienceEntries } from '../cv-title-check.mjs';
import { findExperienceSectionRanges, findExperienceSections } from '../lib/cv-markdown.mjs';

const CV = [
  '# CV -- Fixture',                     // 0
  '',                                     // 1
  '## Work Experience',                   // 2
  '',                                     // 3
  '### Acme -- Remote',                   // 4
  '',                                     // 5
  '**Engineer**',                         // 6
  'Jan 2024 - Present',                   // 7
  '',                                     // 8
  '- Built things.',                      // 9
  '',                                     // 10
  '### Lab (UROP) -- City',               // 11
  '',                                     // 12
  '**Researcher**',                       // 13
  '',                                     // 14
  '- Built an autoencoder in 2025.',      // 15
  '',                                     // 16
  '### Startup -- City',                  // 17
  '',                                     // 18
  '- No title here.',                     // 19
  '',                                     // 20
  '### Inline Co -- City',                // 21
  '**Intern** (Jun 2023 - Aug 2023)',     // 22
  '',                                     // 23
  '## Projects',                          // 24
  '',                                     // 25
  '### Not A Job -- Here',                // 26
  '**Side project**',                     // 27
  '2022',                                 // 28
].join('\n');

test('every heading is listed, with its file lines', () => {
  const entries = parseCvExperienceEntries(CV);
  assert.deepEqual(entries.map((e) => e.company), ['Acme', 'Lab (UROP)', 'Startup', 'Inline Co']);
  assert.deepEqual(entries[0], {
    company: 'Acme', title: 'Engineer', dates: 'Jan 2024 - Present', datesRaw: 'Jan 2024 - Present',
    headingLine: 4, titleLine: 6, datesLine: 7,
  });
  // A bullet straight under the title is read as the dates, as parseCvExperience reads it;
  // datesRaw lets a caller see it is a bullet.
  assert.equal(entries[1].titleLine, 13);
  assert.equal(entries[1].datesLine, 15);
  assert.equal(entries[1].datesRaw, '- Built an autoencoder in 2025.');
  assert.deepEqual(
    { title: entries[2].title, dates: entries[2].dates, titleLine: entries[2].titleLine, headingLine: entries[2].headingLine },
    { title: null, dates: null, titleLine: null, headingLine: 17 },
  );
  assert.deepEqual(
    { title: entries[3].title, dates: entries[3].dates, titleLine: entries[3].titleLine, datesLine: entries[3].datesLine },
    { title: 'Intern', dates: 'Jun 2023 - Aug 2023', titleLine: 22, datesLine: null },
  );
});

test('parseCvExperience is the complete entries, unchanged in shape', () => {
  assert.deepEqual(parseCvExperience(CV), parseCvExperienceEntries(CV)
    .filter((e) => e.title && e.dates)
    .map(({ company, title, dates }) => ({ company, title, dates })));
  for (const entry of parseCvExperience(CV)) assert.deepEqual(Object.keys(entry), ['company', 'title', 'dates']);
});

test('an inverted Title — Employer heading keeps its file lines', () => {
  const cv = [
    '## Professional Experience',                       // 0
    '',                                                 // 1
    '### Delivery Manager — Acme Agency',               // 2
    '**Lyon | January 2021 – December 2025**',          // 3
    '',                                                 // 4
    '- Led delivery.',                                  // 5
  ].join('\n');
  // The title is on the heading line and the dates on the bold line, so a
  // date fix never needs to write here and the bold line is not a bullet.
  assert.deepEqual(parseCvExperienceEntries(cv), [{
    company: 'Acme Agency', title: 'Delivery Manager', dates: 'January 2021 – December 2025',
    datesRaw: '**Lyon | January 2021 – December 2025**', headingLine: 2, titleLine: 2, datesLine: 3,
  }]);
  assert.deepEqual(parseCvExperience(cv), [
    { company: 'Acme Agency', title: 'Delivery Manager', dates: 'January 2021 – December 2025' },
  ]);
});

test('section ranges point at the lines the sections came from', () => {
  const crlf = CV.replace(/\n/g, '\r\n');
  const ranges = findExperienceSectionRanges(crlf);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].start, 3);
  const lines = crlf.split('\r\n');
  // The section's lines are normalized (Pandoc dashes and the like), so check
  // position, not text: it ends right before "## Projects", and each blank
  // line sits where a blank line is in the file.
  assert.equal(ranges[0].start + ranges[0].lines.length, lines.indexOf('## Projects'));
  ranges[0].lines.forEach((line, i) => assert.equal(line.trim() === '', lines[ranges[0].start + i].trim() === ''));
  assert.deepEqual(findExperienceSections(crlf), ranges.map((r) => r.lines));
});
