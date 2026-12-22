// web/tests/lib/getting-started.test.mjs — the beginner guide ticks a step only
// when what is on disk shows it was done, and follows the newest evaluated job.
//
// Run:  node --test tests/lib/getting-started.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import { gettingStartedSteps, pickGuideJob, statusKey } from '../../src/lib/getting-started.mjs';

const base = { cliInstalled: false, hasCv: false, profileMissing: false, job: null, pdfReady: false };
const doneIds = (r) => r.steps.filter((s) => s.done).map((s) => s.id);

test('a fresh install starts at the AI step with nothing done', () => {
  const r = gettingStartedSteps(base);
  assert.equal(r.current, 'ai');
  assert.equal(r.doneCount, 0);
});

test('with AI and CV, the next step is the first job', () => {
  const r = gettingStartedSteps({ ...base, cliInstalled: true, hasCv: true });
  assert.deepEqual(doneIds(r), ['ai', 'cv']);
  assert.equal(r.current, 'evaluate');
});

test('an evaluated job moves on to the tailored CV, then to applying', () => {
  const job = { status: 'Evaluated' };
  assert.equal(gettingStartedSteps({ ...base, cliInstalled: true, hasCv: true, job }).current, 'tailor');
  assert.equal(gettingStartedSteps({ ...base, cliInstalled: true, hasCv: true, job, pdfReady: true }).current, 'apply');
});

test('a sent application counts the CV step done even without a tailored PDF', () => {
  const r = gettingStartedSteps({ ...base, cliInstalled: true, hasCv: true, job: { status: '**Applied** 2026-12-01' } });
  assert.deepEqual(doneIds(r), ['ai', 'cv', 'evaluate', 'tailor', 'apply']);
  assert.equal(r.current, 'track');
});

test('an answer from the employer finishes the guide', () => {
  const r = gettingStartedSteps({ ...base, cliInstalled: true, hasCv: true, job: { status: 'Interview' } });
  assert.equal(r.current, null);
  assert.equal(r.doneCount, 6);
});

test('SKIP and Discarded are not sent applications', () => {
  for (const status of ['SKIP', 'Discarded', 'Evaluated']) {
    assert.equal(gettingStartedSteps({ ...base, job: { status } }).steps.find((s) => s.id === 'apply').done, false, status);
  }
});

test('a missing profile is only flagged once there is a CV', () => {
  assert.equal(gettingStartedSteps({ ...base, profileMissing: true }).profileMissing, false);
  assert.equal(gettingStartedSteps({ ...base, hasCv: true, profileMissing: true }).profileMissing, true);
});

test('the guide follows the newest evaluated job', () => {
  const apps = [
    { n: '2', score: '4.1/5', report: '[2](reports/002.md)' },
    { n: '10', score: '3.0/5', report: '[10](reports/010.md)' },
    { n: '11', score: 'N/A', report: '' },
  ];
  assert.equal(pickGuideJob(apps).n, '10');
  assert.equal(pickGuideJob([{ n: '1', score: 'N/A', report: '' }]), null);
  assert.equal(pickGuideJob([]), null);
});

test('statusKey reads the state word out of a decorated cell', () => {
  assert.equal(statusKey('**Applied** 2026-12-01'), 'applied');
  assert.equal(statusKey(''), '');
  assert.equal(statusKey(undefined), '');
});
