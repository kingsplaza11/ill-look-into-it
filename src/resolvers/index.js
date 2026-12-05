import Resolver from '@forge/resolver';
import { fetchAllComments, searchRecentIssues, commentsForIssue } from '../jira.js';
import { processComment, forDisplay } from '../process.js';
import { store } from '../store.js';
import { computeLedger } from '../ledger.js';
import { runNudges } from '../notify.js';
import { pageIssueId, fetchPage, fetchPageComments } from '../confluence.js';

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
  const { suggestedKept, ...rest } = promise; // a manual decision settles any "Looks done?" flag
  await store.savePromise({
    ...rest,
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
async function ledgerFor(accountId, extra = {}) {
  const [promises, optIns, optOuts, reminders] = await Promise.all([
    store.listAllPromises(),
    store.listOptIns(),
    store.listNudgeOptOuts(),
    store.listReminders(accountId),
  ]);
  const ledger = computeLedger(promises, { me: accountId, optIns });
  // Only remind about promises that are still open.
  const byId = new Map(ledger.mine.map((p) => [p.id, p]));
  const myReminders = reminders
    .map((r) => ({ ...r, promise: byId.get(r.promiseId) }))
    .filter((r) => r.promise && r.promise.status === 'open')
    .sort((a, b) => new Date(a.promise.due) - new Date(b.promise.due));
  return { ...ledger, reminders: myReminders, nudgesOn: !optOuts[accountId], ...extra };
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

// Scan recent comments across the whole site, one batch of issues per call so
// no single call runs into Forge's time limit. The page keeps calling with the
// returned token until done.
resolver.define('scanRecent', async ({ payload, context }) => {
  const days = Math.min(Math.max(parseInt(payload?.days ?? 30, 10) || 30, 1), 365);
  const { issues, nextPageToken } = await searchRecentIssues(days, payload?.token || null, 10);
  let comments = 0;
  let created = 0;
  let kept = 0;
  for (const i of issues) {
    const issue = { id: i.id, key: i.key };
    for (const comment of await commentsForIssue(i)) {
      const r = await processComment({ issue, comment, text: comment.text, store });
      comments += 1;
      created += r.created.length;
      kept += r.kept.length;
    }
  }
  console.log(`[ILLI] scanRecent batch: ${issues.length} issues, ${comments} comments, ${created} promises, ${kept} kept`);
  const done = !nextPageToken;
  return {
    done,
    token: nextPageToken,
    issues: issues.length,
    comments,
    created,
    kept,
    ledger: done ? await ledgerFor(context.accountId) : null,
  };
});

resolver.define('dismissReminder', async ({ payload, context }) => {
  await store.deleteReminder(context.accountId, payload?.promiseId);
  return ledgerFor(context.accountId);
});

// ---- Confluence page byline ----
const pageIdFromContext = (context) => String(context.extension?.content?.id || '');

resolver.define('getPagePromises', async ({ context }) => {
  const pageId = pageIdFromContext(context);
  return forDisplay(await store.listIssuePromises(pageIssueId(pageId)));
});

resolver.define('pageSetStatus', async ({ payload, context }) => {
  const id = pageIssueId(pageIdFromContext(context));
  await updateStatus(payload?.id, payload?.status, context.accountId, id);
  return forDisplay(await store.listIssuePromises(id));
});

resolver.define('scanPage', async ({ context }) => {
  const pageId = pageIdFromContext(context);
  const [page, comments] = await Promise.all([fetchPage(pageId), fetchPageComments(pageId)]);
  let created = 0;
  let kept = 0;
  for (const comment of comments) {
    const r = await processComment({ issue: page, comment, text: comment.text, store });
    created += r.created.length;
    kept += r.kept.length;
  }
  return { scanned: comments.length, created, kept, promises: forDisplay(await store.listIssuePromises(page.id)) };
});

// Reminder emails on/off for the current user.
resolver.define('setNudgesOn', async ({ payload, context }) => {
  await store.setNudgesOn(context.accountId, Boolean(payload?.on));
  return ledgerFor(context.accountId);
});

// "Send due reminders now": same rules as the hourly job, minus the working-hours
// check, so you don't have to wait for the top of the hour (handy for demos).
resolver.define('runNudgesNow', async ({ context }) => {
  const result = await runNudges({ force: true });
  return ledgerFor(context.accountId, { nudgeResult: result });
});

export const handler = resolver.getDefinitions();