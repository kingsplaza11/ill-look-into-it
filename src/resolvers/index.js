import Resolver from '@forge/resolver';
import { fetchAllComments } from '../jira.js';
import { processComment, forDisplay } from '../process.js';
import { store } from '../store.js';
import { computeLedger } from '../ledger.js';

const resolver = new Resolver();

const issueFromContext = (context) => ({
  id: String(context.extension.issue.id),
  key: context.extension.issue.key,
});

// List promises on the current issue, sorted overdue → due soon → open → kept.
resolver.define('getPromises', async ({ context }) => {
  const issue = issueFromContext(context);
  const promises = await store.listIssuePromises(issue.id);
  return forDisplay(promises);
});

// Manual correction: kept / dismissed ("not a promise") / open.
async function updateStatus(id, status, accountId, issueId) {
  if (!['kept', 'dismissed', 'open'].includes(status)) throw new Error('Invalid status');
  const promise = await store.getPromise(id);
  if (!promise || (issueId && promise.issueId !== issueId)) throw new Error('Promise not found');
  await store.savePromise({
    ...promise,
    status,
    keptAt: status === 'kept' ? new Date().toISOString() : undefined,
    keptHow: status === 'kept' ? 'manual' : undefined,
    updatedBy: accountId,
  });
}

// From the issue panel: returns that issue's promises.
resolver.define('setStatus', async ({ payload, context }) => {
  const issue = issueFromContext(context);
  await updateStatus(payload?.id, payload?.status, context.accountId, issue.id);
  return forDisplay(await store.listIssuePromises(issue.id));
});

// ---- Promise Ledger (global page) ----
async function ledgerFor(accountId) {
  const [promises, optIns] = await Promise.all([store.listAllPromises(), store.listOptIns()]);
  return computeLedger(promises, { me: accountId, optIns });
}

resolver.define('getLedger', async ({ context }) => ledgerFor(context.accountId));

resolver.define('ledgerSetStatus', async ({ payload, context }) => {
  await updateStatus(payload?.id, payload?.status, context.accountId);
  return ledgerFor(context.accountId);
});

// Each person decides for themselves whether they appear on the leaderboard.
resolver.define('setOptIn', async ({ payload, context }) => {
  await store.setOptIn(context.accountId, Boolean(payload?.on));
  return ledgerFor(context.accountId);
});

// Backfill: run the detector over comments that existed before the app was installed.
resolver.define('scanIssue', async ({ context }) => {
  const issue = issueFromContext(context);
  const comments = await fetchAllComments(issue.id);
  let created = 0;
  let kept = 0;
  for (const comment of comments) {
    const r = await processComment({ issue, comment, text: comment.text, store });
    created += r.created.length;
    kept += r.kept.length;
  }
  const zones = [...new Set(comments.map((c) => `${c.author.displayName}=${c.author.timeZone || 'UTC fallback'}`))];
  console.log(`[ILLI] scan ${issue.key}: ${comments.length} comments, ${created} promises, ${kept} kept; zones: ${zones.join(', ')}`);
  return {
    scanned: comments.length,
    created,
    kept,
    promises: forDisplay(await store.listIssuePromises(issue.id)),
  };
});

export const handler = resolver.getDefinitions();