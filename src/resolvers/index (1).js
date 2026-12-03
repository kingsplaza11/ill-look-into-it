import Resolver from '@forge/resolver';
import { fetchAllComments } from '../jira.js';
import { processComment, forDisplay } from '../process.js';
import { store } from '../store.js';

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

// Manual correction from the panel: kept / dismissed ("not a promise") / open.
resolver.define('setStatus', async ({ payload, context }) => {
  const issue = issueFromContext(context);
  const allowed = ['kept', 'dismissed', 'open'];
  if (!allowed.includes(payload?.status)) throw new Error('Invalid status');

  const promise = await store.getPromise(payload.id);
  if (!promise || promise.issueId !== issue.id) throw new Error('Promise not found on this issue');

  const updated = {
    ...promise,
    status: payload.status,
    keptAt: payload.status === 'kept' ? new Date().toISOString() : undefined,
    keptHow: payload.status === 'kept' ? 'manual' : undefined,
    updatedBy: context.accountId,
  };
  await store.savePromise(updated);
  return forDisplay(await store.listIssuePromises(issue.id));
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
