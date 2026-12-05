import test from 'node:test';
import assert from 'node:assert/strict';
import { adfToText } from '../src/adf.js';
import { processComment, forDisplay } from '../src/process.js';

const doc = (...paras) => ({ type: 'doc', version: 1, content: paras });
const p = (...content) => ({ type: 'paragraph', content });
const t = (text) => ({ type: 'text', text });

test('ADF to text keeps paragraphs and mentions, drops quotes and code', () => {
  const body = doc(
    p(t('Thanks '), { type: 'mention', attrs: { text: '@Alana' } }, t('.')),
    p(t("I'll check the logs today.")),
    { type: 'blockquote', content: [p(t("I'll fix it"))] },
    { type: 'codeBlock', content: [t("I'll deploy")] },
  );
  const text = adfToText(body);
  assert.match(text, /Thanks @Alana\./);
  assert.match(text, /I'll check the logs today\./);
  assert.doesNotMatch(text, /fix it|deploy/);
});

function memoryStore() {
  const m = new Map();
  return {
    m,
    keyFor: (i, c, n) => `promise:${i}:${c}:${n}`,
    listIssuePromises: async (i) => [...m.values()].filter((v) => v.issueId === i),
    getPromise: async (id) => m.get(id),
    savePromise: async (v) => { m.set(v.id, v); },
  };
}

const issue = { id: '10009', key: 'PLAT-9' };
const mitch = { accountId: 'acc-mitch', displayName: 'Mitch Davis' };
const alana = { accountId: 'acc-alana', displayName: 'Alana Grant' };

test('promise is created, then kept by a follow-up from the same person', async () => {
  const store = memoryStore();
  const r1 = await processComment({ issue, store,
    comment: { id: '1', created: '2026-12-02T10:00:00Z', author: mitch },
    text: "I'll look into the base url issue by Friday." });
  assert.equal(r1.created.length, 1);
  assert.equal(r1.created[0].authorName, 'Mitch Davis');

  // Someone else saying "fixed" does not close Mitch's promise
  const r2 = await processComment({ issue, store,
    comment: { id: '2', created: '2026-12-03T10:00:00Z', author: alana },
    text: 'Fixed the typo in the title.' });
  assert.equal(r2.kept.length, 0);

  const r3 = await processComment({ issue, store,
    comment: { id: '3', created: '2026-12-04T09:00:00Z', author: mitch },
    text: 'Fixed in PR #142, the base url now comes from config.' });
  assert.equal(r3.kept.length, 1);
  assert.equal(store.m.get('promise:10009:1:0').status, 'kept');
});

test('re-processing (backfill or edit) never undoes a manual decision', async () => {
  const store = memoryStore();
  const args = { issue, store, comment: { id: '5', created: '2026-12-02T10:00:00Z', author: alana }, text: "I'll send the report tomorrow. I'll also update the dashboard by Friday." };
  await processComment(args);
  const ids = [...store.m.keys()];
  assert.equal(ids.length, 2);
  store.m.set(ids[0], { ...store.m.get(ids[0]), status: 'dismissed' });
  await processComment(args);
  assert.equal(store.m.get(ids[0]).status, 'dismissed');
  assert.equal(store.m.size, 2);
});

test('display sorting puts overdue first and kept last', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const list = forDisplay([
    { id: 'a', status: 'kept', due: '2026-12-01T17:00:00Z' },
    { id: 'b', status: 'open', due: '2026-12-20T17:00:00Z' },
    { id: 'c', status: 'open', due: '2026-12-05T17:00:00Z' },
  ], now);
  assert.deepEqual(list.map((x) => [x.id, x.displayStatus]), [['c', 'overdue'], ['b', 'open'], ['a', 'kept']]);
});

test('vague "Fixed!" with several open promises flags them instead of closing', async () => {
  const store = memoryStore();
  await processComment({ issue, store, comment: { id: '10', created: '2026-12-02T10:00:00Z', author: mitch },
    text: "I'll update the dashboard tomorrow. I'll check the retry logic by Friday." });
  const r = await processComment({ issue, store, comment: { id: '11', created: '2026-12-03T10:00:00Z', author: mitch },
    text: 'Fixed!' });
  assert.equal(r.kept.length, 0);
  assert.equal(r.suggested.length, 2);
  const all = [...store.m.values()];
  assert.ok(all.every((p) => p.status === 'open' && p.suggestedKept?.byCommentId === '11'));

  // A specific follow-up still closes the one it names, and clears its flag
  const r2 = await processComment({ issue, store, comment: { id: '12', created: '2026-12-03T11:00:00Z', author: mitch },
    text: 'Retry logic checked, looks fine.' });
  assert.equal(r2.kept.length, 1);
  const kept = [...store.m.values()].find((p) => p.status === 'kept');
  assert.match(kept.sentence, /retry logic/);
  assert.equal(kept.suggestedKept, undefined);
});

test('Confluence promises carry their source and page link', async () => {
  const store = memoryStore();
  const page = { id: 'conf-98765', key: 'Q1 launch plan', source: 'confluence', url: '/wiki/spaces/ENG/pages/98765/Q1+launch+plan' };
  const r = await processComment({ issue: page, store,
    comment: { id: 'c501', created: '2026-12-02T10:00:00Z', author: alana },
    text: "I'll update the rollout section by Friday." });
  assert.equal(r.created.length, 1);
  assert.equal(r.created[0].source, 'confluence');
  assert.equal(r.created[0].url, '/wiki/spaces/ENG/pages/98765/Q1+launch+plan');
  assert.equal(r.created[0].issueKey, 'Q1 launch plan');
});

test('rescanning unchanged comments writes nothing; the cache reads each issue once', async () => {
  const { withIssueCache } = await import('../src/process.js');
  const base = memoryStore();
  let reads = 0, writes = 0;
  const counting = { ...base,
    listIssuePromises: async (i) => { reads++; return base.listIssuePromises(i); },
    savePromise: async (v) => { writes++; return base.savePromise(v); } };
  const comments = [
    { id: '1', created: '2026-12-02T10:00:00Z', author: mitch, text: "I'll fix the build tomorrow." },
    { id: '2', created: '2026-12-02T11:00:00Z', author: alana, text: 'Thanks!' },
    { id: '3', created: '2026-12-02T12:00:00Z', author: alana, text: "I'll review it by Friday." },
  ];
  const scan = async () => { const s = withIssueCache(counting); for (const c of comments) await processComment({ issue, store: s, comment: c, text: c.text }); };
  await scan();
  assert.equal(reads, 1);
  assert.equal(writes, 2);
  await scan();                       // second scan: nothing changed
  assert.equal(writes, 2);
});