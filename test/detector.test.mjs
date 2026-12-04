import test from 'node:test';
import assert from 'node:assert/strict';
import { detectCommitments, looksFulfilled, statusOf, fulfilmentTargets } from '../src/detector.js';

// Wednesday 2 Dec 2026, 10:00 UTC
const NOW = '2026-12-02T10:00:00Z';
const detect = (t) => detectCommitments(t, { createdAt: NOW });

test('classic promises are detected', () => {
  const cases = [
    "I'll look into it",
    'Let me check with the payments team.',
    'I will follow up with the client.',
    "I'll get back to you on this.",
    'Leave it with me.',
    "On it!",
    "I'll send the report over.",
    'I’ll take a look after standup', // smart apostrophe
    "I'm going to investigate the timeout.",
  ];
  for (const c of cases) {
    assert.equal(detect(c).length, 1, `should detect: ${c}`);
  }
});

test('non-commitments are ignored', () => {
  const cases = [
    'Should I look into it?',
    "I won't be able to check this week.",
    'I looked into it and it was a DNS issue.',
    'I already fixed it.',
    'The build is failing on main.',
    'Will this be ready by Friday?',
    'will do',                       // shorthand without a time is too vague
  ];
  for (const c of cases) {
    assert.equal(detect(c).length, 0, `should ignore: ${c}`);
  }
});

test('quoted text and code are ignored', () => {
  assert.equal(detect("> I'll look into it\nThanks, that works.").length, 0);
  assert.equal(detect("Run `I'll check` in the console").length, 0);
  assert.equal(detect("```\nI'll fix it\n```").length, 0);
});

test('hypothetical and conditional promises are filtered or downgraded', () => {
  assert.equal(detect("I could look into it maybe").length, 0);
  const cond = detect("If nobody else picks this up, I'll take a look.");
  assert.ok(cond.length === 1 && cond[0].confidence < 0.8);
});

test('due dates are extracted', () => {
  assert.equal(detect("I'll check today")[0].dueHint, 'today');
  assert.equal(detect("I'll check tomorrow")[0].due, '2026-12-03T17:00:00.000Z');
  assert.equal(detect("I'll send it by Friday")[0].due, '2026-12-04T17:00:00.000Z');
  assert.equal(detect("I'll follow up next week")[0].due, '2026-12-11T17:00:00.000Z');
  assert.equal(detect("I'll fix it in 2 days")[0].due, '2026-12-04T17:00:00.000Z');
  const none = detect("I'll look into it")[0];
  assert.equal(none.explicitDue, false);
  assert.equal(none.due, '2026-12-05T17:00:00.000Z'); // 3-day default
});

test('shorthand counts when a time is attached', () => {
  assert.equal(detect('Will do by EOD').length, 1);
});

test('multiple promises in one comment', () => {
  const r = detect("Thanks for flagging. I'll check the logs today. I'll also update the runbook by Friday.");
  assert.equal(r.length, 2);
});

test('fulfilment detection', () => {
  assert.equal(looksFulfilled('Fixed in PR #142'), true);
  assert.equal(looksFulfilled("Looked into it — turns out the cache TTL was wrong."), true);
  assert.equal(looksFulfilled("Here's the report you asked for."), true);
  assert.equal(looksFulfilled('Not fixed yet, still digging.'), false);
  assert.equal(looksFulfilled('Any update on this?'), false);
});

test('status', () => {
  const c = detect("I'll check tomorrow")[0];
  assert.equal(statusOf(c, '2026-12-02T12:00:00Z'), 'open');
  assert.equal(statusOf(c, '2026-12-03T09:00:00Z'), 'due-soon');
  assert.equal(statusOf(c, '2026-12-04T09:00:00Z'), 'overdue');
});

test('two promises joined by "and" are split, each with its own due date', () => {
  const r = detect("Thanks for flagging. I'll check the logs today and I'll also update the runbook by Friday.");
  assert.equal(r.length, 2);
  assert.equal(r[0].dueHint, 'today');
  assert.equal(r[1].due, '2026-12-04T17:00:00.000Z');
  assert.match(r[1].sentence, /^I'll also update the runbook/);
});

test('"and" inside a single promise does not split it', () => {
  const r = detect("I'll check the logs and the metrics tomorrow.");
  assert.equal(r.length, 1);
  assert.equal(r[0].dueHint, 'tomorrow');
});

test('semicolon-separated promises are split', () => {
  assert.equal(detect("I'll fix the build; let me also check the flaky test.").length, 2);
});

test('time zone: "today" is 5pm in the commenter\'s zone, never before the comment', () => {
  // 23:44 UTC on Wed 2 Dec = 00:44 Thu 3 Dec in Lagos (UTC+1)
  const late = '2026-12-02T23:44:00Z';
  const lagos = (t) => detectCommitments(t, { createdAt: late, timeZone: 'Africa/Lagos' })[0];
  assert.equal(lagos("I'll check the logs today").due, '2026-12-03T16:00:00.000Z');   // Thu 5pm Lagos
  assert.equal(lagos("I'll update the runbook by Friday").due, '2026-12-04T16:00:00.000Z');
  assert.equal(lagos("I'll send it tomorrow").due, '2026-12-04T16:00:00.000Z');

  // Said at 8pm UTC: 5pm has passed, so "today" means 11:59pm, not already overdue
  const evening = detectCommitments("I'll check it today", { createdAt: '2026-12-02T20:00:00Z' })[0];
  assert.equal(evening.due, '2026-12-02T23:59:00.000Z');
  assert.equal(statusOf(evening, '2026-12-02T20:00:01Z'), 'due-soon');
});

test('time zone: daylight saving is handled (New York, March)', () => {
  // Fri 6 Mar 2026 noon NY; DST starts Sun 8 Mar. "by Monday" = Mon 9 Mar 5pm EDT = 21:00 UTC
  const r = detectCommitments("I'll fix it by Monday", { createdAt: '2026-03-06T17:00:00Z', timeZone: 'America/New_York' })[0];
  assert.equal(r.due, '2026-03-09T21:00:00.000Z');
});

test('unknown time zone falls back to UTC', () => {
  const r = detectCommitments("I'll check tomorrow", { createdAt: NOW, timeZone: 'Mars/Olympus' })[0];
  assert.equal(r.due, '2026-12-03T17:00:00.000Z');
});

test('ownership claim + specific promise in one comment is a single promise', () => {
  const r = detect("Leave it with me. I'll dig into the connector logs today.");
  assert.equal(r.length, 1);
  assert.match(r[0].sentence, /dig into the connector logs/);
  assert.equal(detect('On it!').length, 1); // a bare claim still counts
});

test('follow-up closes only the promises it is about; vague replies ask instead of guessing', () => {
  const open = [
    { id: 'a', sentence: "I'll update the dashboard tomorrow" },
    { id: 'b', sentence: "I'll also write a runbook entry by Friday." },
  ];
  const ids = (r) => ({ kept: r.kept.map((p) => p.id), maybe: r.maybe.map((p) => p.id) });
  assert.deepEqual(ids(fulfilmentTargets('Dashboard updated, all good now.', open)), { kept: ['a'], maybe: [] });
  assert.deepEqual(ids(fulfilmentTargets('Runbook entry written and linked.', open)), { kept: ['b'], maybe: [] });
  assert.deepEqual(ids(fulfilmentTargets('Done! Fixed in PR #142.', open)), { kept: [], maybe: ['a', 'b'] }); // vague, several
  assert.deepEqual(ids(fulfilmentTargets('Done! Fixed in PR #142.', [open[0]])), { kept: ['a'], maybe: [] }); // vague, only one
  assert.deepEqual(ids(fulfilmentTargets('Any news on this?', open)), { kept: [], maybe: [] });               // not a fulfilment
});

test('a new promise is not mistaken for finished work', () => {
  assert.equal(looksFulfilled("I'm going to set up the load test environment by Wednesday."), false);
  assert.equal(looksFulfilled("Dashboard fixed. I'll write the runbook tomorrow."), true);
});