import test from 'node:test';
import assert from 'node:assert/strict';
import { isWorkingHours, nudgeKind, planNudges, markNudged, composeNudge } from '../src/nudges.js';

// Thu 10 Dec 2026, 10:00 UTC = 11:00 in Lagos (working hours)
const NOW = new Date('2026-12-10T10:00:00Z');
const P = (id, extra = {}) => ({
  id, authorId: 'ada', authorName: 'Ada Lovelace', issueId: '100', issueKey: 'PLAT-9',
  status: 'open', sentence: `Promise ${id}`, timeZone: 'Africa/Lagos', ...extra,
});

test('working hours are Mon–Fri 09:00–17:59 in the person\'s own zone', () => {
  assert.equal(isWorkingHours(NOW, 'Africa/Lagos'), true);                       // Thu 11:00
  assert.equal(isWorkingHours('2026-12-10T22:00:00Z', 'Africa/Lagos'), false);   // Thu 23:00
  assert.equal(isWorkingHours('2026-12-12T10:00:00Z', 'Africa/Lagos'), false);   // Saturday
  assert.equal(isWorkingHours(NOW, 'America/Los_Angeles'), false);               // 02:00 in LA
});

test('reminder kinds: due soon, overdue, then once more at 3 days, then stop', () => {
  assert.equal(nudgeKind(P('a', { due: '2026-12-10T16:00:00Z' }), NOW), 'due-soon');
  assert.equal(nudgeKind(P('b', { due: '2026-12-20T16:00:00Z' }), NOW), null);           // not due for days
  assert.equal(nudgeKind(P('c', { due: '2026-12-09T16:00:00Z' }), NOW), 'overdue');
  const once = P('d', { due: '2026-12-09T16:00:00Z', nudges: { overdue: 'x' } });
  assert.equal(nudgeKind(once, NOW), null);                                              // only 18h overdue
  const old = P('e', { due: '2026-12-06T16:00:00Z', nudges: { overdue: 'x' } });
  assert.equal(nudgeKind(old, NOW), 'overdue-3d');
  assert.equal(nudgeKind({ ...old, nudges: { overdue: 'x', overdue3d: 'y' } }, NOW), null); // max reached
  assert.equal(nudgeKind(P('f', { status: 'kept', due: '2026-12-09T16:00:00Z' }), NOW), null);
});

test('plan groups by person+issue, respects opt-outs and quiet hours', () => {
  const promises = [
    P('1', { due: '2026-12-09T16:00:00Z' }),                       // overdue
    P('2', { due: '2026-12-10T16:00:00Z' }),                       // due soon, same issue → same email
    P('3', { due: '2026-12-09T16:00:00Z', issueId: '200', issueKey: 'PLAT-22' }),
    P('4', { due: '2026-12-09T16:00:00Z', authorId: 'tunde', authorName: 'Tunde' }),  // opted out
    P('5', { due: '2026-12-09T16:00:00Z', authorId: 'lee', authorName: 'Lee', timeZone: 'America/Los_Angeles' }), // asleep
  ];
  const plan = planNudges(promises, { now: NOW, optOuts: { tunde: true } });
  assert.deepEqual(plan.map((g) => [g.issueKey, g.items.length, g.kind]), [['PLAT-9', 2, 'overdue'], ['PLAT-22', 1, 'overdue']]);

  const forced = planNudges(promises, { now: NOW, optOuts: { tunde: true }, force: true });
  assert.equal(forced.length, 3); // Lee included when forced; Tunde never
});

test('marking prevents repeats; overdue also suppresses a stale due-soon', () => {
  const p = markNudged(P('1', { due: '2026-12-09T16:00:00Z' }), 'overdue', NOW);
  assert.ok(p.nudges.overdue && p.nudges.dueSoon);
  assert.equal(nudgeKind(p, NOW), null);
});

test('email quotes the person\'s own words, in their time zone, safely escaped', () => {
  const group = planNudges([P('1', { due: '2026-12-09T16:00:00Z', sentence: "I'll fix <script> today" })], { now: NOW })[0];
  const email = composeNudge(group, 'https://acme.atlassian.net');
  assert.equal(email.subject, 'Your promise on PLAT-9 is overdue');
  assert.match(email.textBody, /Hi Ada, on PLAT-9 you said:/);
  assert.match(email.textBody, /was due Wed 9 Dec, 17:00 GMT\+1/);
  assert.match(email.textBody, /https:\/\/acme\.atlassian\.net\/browse\/PLAT-9/);
  assert.match(email.htmlBody, /&lt;script&gt;/);
  assert.doesNotMatch(email.htmlBody, /<script>/);
});

test('no reminders for promises that a later comment says are done', () => {
  assert.equal(nudgeKind(P('g', { due: '2026-12-09T16:00:00Z', suggestedKept: { byCommentId: '9' } }), NOW), null);
});