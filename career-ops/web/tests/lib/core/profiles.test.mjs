// web/tests/lib/core/profiles.test.mjs — the person switcher's rules: which
// folders under people/ count, what a switch writes, and when it is refused.
//
// Run:  node --test tests/lib/core/profiles.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  activeProfileId,
  displayName,
  isProfileId,
  listProfiles,
  markerContent,
  pinnedBy,
} from '../../../src/lib/core/profiles.mjs';

const realFs = {
  listDirs(dir) {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      return [];
    }
  },
  exists: (f) => fs.existsSync(f),
  readText(f) {
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      return null;
    }
  },
};

function checkout() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'co-profiles-'));
  const person = (id, files) => {
    for (const [rel, text] of Object.entries(files)) {
      const file = path.join(root, 'people', id, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
  };
  return { root, person };
}

test('lists folders with a cv.md or profile.yml, named from candidate.full_name', () => {
  const { root, person } = checkout();
  person('sam', { 'cv.md': '# CV\n', 'config/profile.yml': 'candidate:\n  full_name: "Sam Rivera"\n' });
  person('alex', { 'config/profile.yml': 'candidate:\n  email: a@example.com\n' });
  person('empty', { 'notes.txt': 'not a data root' });
  fs.mkdirSync(path.join(root, 'people', '.hidden', 'x'), { recursive: true });
  fs.writeFileSync(path.join(root, 'people', '.hidden', 'cv.md'), '# CV\n');

  const got = listProfiles(root, realFs);
  assert.deepEqual(got.map((p) => [p.id, p.name]), [['alex', 'alex'], ['sam', 'Sam Rivera']]);
  assert.equal(got[1].root, path.join(root, 'people', 'sam'));
});

test('no people/ folder means no profiles', () => {
  const { root } = checkout();
  assert.deepEqual(listProfiles(root, realFs), []);
});

test('the active profile is the one whose folder is the data root', () => {
  const { root, person } = checkout();
  person('sam', { 'cv.md': '# CV\n' });
  person('alex', { 'cv.md': '# CV\n' });
  const profiles = listProfiles(root, realFs);
  assert.equal(activeProfileId(path.join(root, 'people', 'sam'), profiles, 'linux'), 'sam');
  assert.equal(activeProfileId(root, profiles, 'linux'), null);
  assert.equal(activeProfileId(path.join(root, 'people', 'SAM'), profiles, 'win32'), 'sam');
});

test('profile ids are plain folder names', () => {
  for (const ok of ['sam', 'Sam-2', 'a_b']) assert.equal(isProfileId(ok), true, ok);
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a\\b', '.hidden', 'a b', null, 7]) {
    assert.equal(isProfileId(bad), false, String(bad));
  }
});

test('the marker points at people/<id>, relative to the checkout', () => {
  assert.equal(markerContent('sam'), 'people/sam\n');
  assert.throws(() => markerContent('../etc'));
});

test('an exported data root fixes the person', () => {
  assert.equal(pinnedBy({}), null);
  assert.equal(pinnedBy({ CAREER_OPS_ROOT: '  ' }), null);
  assert.equal(pinnedBy({ CAREER_OPS_ROOT: '/data' }), 'CAREER_OPS_ROOT');
  assert.equal(pinnedBy({ CAREER_OPS_DATA_DIR: '/data' }), 'CAREER_OPS_DATA_DIR');
});

test('display name falls back to empty on bad or missing YAML', () => {
  assert.equal(displayName(null), '');
  assert.equal(displayName('candidate: [oops'), '');
  assert.equal(displayName('candidate:\n  full_name: 42\n'), '');
});
