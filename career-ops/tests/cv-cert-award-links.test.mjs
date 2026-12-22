// A certificate or award with a `url` (a credential badge, an event page)
// renders its title as a link, the way a project name is linked; an unsafe or
// missing url leaves plain text.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { validatePayload } from '../lib/cv-payload-schema.mjs';

const ROOT = join(import.meta.dirname, '..');

const payload = {
  candidate: { name: 'Test Person', email: 'test@example.com' },
  experience: [{ company: 'Acme', role: 'Engineer', dates: '2024 - 2025', bullets: ['Built things.'] }],
  certifications: [
    { title: 'Java SE 17 Developer', org: 'Oracle', year: '2026', url: 'https://example.com/badge/1' },
    { title: 'Plain Cert', year: '2025' },
    { title: 'Bad Link Cert', url: 'javascript:alert(1)' },
  ],
  awards: [{ title: 'Hackathon Winner', year: '2025', url: 'example.org/event' }],
};

function render(template) {
  const dir = mkdtempSync(join(tmpdir(), 'cert-links-'));
  try {
    const input = join(dir, 'p.json');
    const out = join(dir, 'cv.html');
    writeFileSync(input, JSON.stringify(payload));
    const args = [join(ROOT, 'build-cv-html.mjs'), input, out];
    if (template) args.push(template);
    execFileSync(process.execPath, args, { stdio: 'pipe' });
    return readFileSync(out, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('url is a known key for certifications and awards', () => {
  const { errors, warnings } = validatePayload(payload, 'html');
  assert.deepEqual(errors, []);
  assert.ok(!warnings.some((w) => /\burl\b/.test(w)), warnings.join('\n'));
});

test('default template links certificate and award titles', () => {
  const html = render();
  assert.match(html, /<a href="https:\/\/example\.com\/badge\/1">Java SE 17 Developer<\/a>/);
  assert.match(html, /<a href="https:\/\/example\.org\/event">Hackathon Winner<\/a>/);
  assert.match(html, /Plain Cert/);
  assert.doesNotMatch(html, /<a href="[^"]*">Plain Cert/);
  assert.doesNotMatch(html, /javascript:/);
});

test('template with its own certification partial links the title too', () => {
  const html = render(join(ROOT, 'templates', 'cv-template.jake.html'));
  assert.match(html, /<a href="https:\/\/example\.com\/badge\/1">Java SE 17 Developer<\/a>/);
});
