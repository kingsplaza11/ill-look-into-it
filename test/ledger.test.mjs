import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLedger, keptRate } from '../src/ledger.js';

const NOW = new Date('2026-12-10T12:00:00Z');
const P = (id, authorId, authorName, status, due) => ({ id, authorId, authorName, status, due, issueKey: 'PLAT-1' });

const promises = [
  P('1', 'ada', 'Ada', 'kept', '2026-12-05T17:00:00Z'),
  P('2', 'ada', 'Ada', 'kept', '2026-12-06T17:00:00Z'),
  P('3', 'ada', 'Ada', 'open', '2026-12-08T17:00:00Z'),    // overdue
  P('4', 'tunde', 'Tunde', 'open', '2026-12-01T17:00:00Z'), // overdue (most)
  P('5', 'tunde', 'Tunde', 'open', '2026-12-20T17:00:00Z'), // open, not due
  P('6', 'mitch', 'Mitch', 'kept', '2026-12-02T17:00:00Z'),
  P('7', 'mitch', 'Mitch', 'dismissed', '2026-12-02T17:00:00Z'), // ignored everywhere
];

test('kept rate ignores promises that are not due yet', () => {
  assert.equal(keptRate(2, 1), 67);
  assert.equal(keptRate(0, 0), null);
});

test('site stats', () => {
  const l = computeLedger(promises, { me: 'ada', now: NOW });
  assert.deepEqual(l.stats, { open: 3, overdue: 2, kept: 3, keptRate: 60, people: 3 });
});

test('my promises exclude dismissed and include kept', () => {
  const l = computeLedger(promises, { me: 'mitch', now: NOW });
  assert.deepEqual(l.mine.map((p) => p.id), ['6']);
  assert.equal(l.myStats.keptRate, 100);
});

test('overdue list is most-overdue first', () => {
  const l = computeLedger(promises, { me: 'ada', now: NOW });
  assert.deepEqual(l.overdue.map((p) => p.id), ['4', '3']);
});

test('leaderboard only shows people who opted in, ranked by kept rate', () => {
  const l = computeLedger(promises, { me: 'ada', optIns: { ada: true, mitch: true }, now: NOW });
  assert.deepEqual(l.leaderboard.map((e) => [e.rank, e.name, e.keptRate]), [[1, 'Mitch', 100], [2, 'Ada', 67]]);
  assert.equal(l.privateCount, 1); // Tunde stays private
  assert.equal(l.optedIn, true);
});
