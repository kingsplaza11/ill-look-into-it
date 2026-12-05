import test from 'node:test';
import assert from 'node:assert/strict';
import { accountsToReport, runPrivacyReport } from '../src/privacy.js';

const promises = [
  { id: 'p1', authorId: 'ada', authorName: 'Ada', createdAt: '2026-12-01T10:00:00Z' },
  { id: 'p2', authorId: 'ada', authorName: 'Ada', createdAt: '2026-12-03T10:00:00Z' },
  { id: 'p3', authorId: 'tunde', authorName: 'Tunde', createdAt: '2026-12-02T10:00:00Z', profileAt: '2026-12-04T10:00:00Z' },
  { id: 'p4', authorId: 'gone', authorName: 'Gone', createdAt: '2026-12-02T10:00:00Z' },
];

test('one report entry per author, using the latest fetch time', () => {
  const r = accountsToReport(promises);
  assert.deepEqual(r.find((a) => a.accountId === 'ada').updatedAt, '2026-12-03T10:00:00.000Z');
  assert.deepEqual(r.find((a) => a.accountId === 'tunde').updatedAt, '2026-12-04T10:00:00.000Z');
  assert.equal(r.length, 3);
});

test('closed accounts are erased, updated accounts refreshed', async () => {
  const saved = [], deleted = [], erased = [];
  const r = await runPrivacyReport({
    listAllPromises: async () => promises,
    report: async () => [{ accountId: 'gone', status: 'closed' }, { accountId: 'ada', status: 'updated' }],
    savePromise: async (p) => saved.push(p),
    deletePromise: async (id) => deleted.push(id),
    eraseAccount: async (id) => erased.push(id),
    fetchUser: async () => ({ displayName: 'Ada L.', timeZone: 'Africa/Lagos' }),
  }, new Date('2026-12-10T00:00:00Z'));

  assert.deepEqual(deleted, ['p4']);
  assert.deepEqual(erased, ['gone']);
  assert.deepEqual(saved.map((p) => p.id), ['p1', 'p2']);
  assert.equal(saved[0].authorName, 'Ada L.');
  assert.equal(saved[0].profileAt, '2026-12-10T00:00:00.000Z');
  assert.deepEqual(r, { reported: 3, closed: 1, updated: 1 });
});

test('nothing stored means nothing reported', async () => {
  let called = false;
  const r = await runPrivacyReport({ listAllPromises: async () => [], report: async () => { called = true; } });
  assert.equal(called, false);
  assert.equal(r.reported, 0);
});
