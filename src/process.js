/**
 * Core logic shared by the comment trigger and the "scan existing comments"
 * backfill. The store is passed in so this can be unit-tested without Forge.
 */
import { detectCommitments, fulfilmentTargets, statusOf } from './detector.js';

/**
 * @param {object} args
 * @param {{id: string, key: string}} args.issue
 * @param {{id: string, created: string, author: {accountId: string, displayName: string}}} args.comment
 * @param {string} args.text   Plain-text comment body.
 * @param {object} args.store  { keyFor, listIssuePromises, savePromise }
 * @returns {{created: object[], kept: object[], suggested: object[]}}
 */
export async function processComment({ issue, comment, text, store }) {
  const authorId = comment.author?.accountId;
  const existing = await store.listIssuePromises(issue.id);
  const result = { created: [], kept: [], suggested: [] };

  // 1. Does this comment fulfil earlier open promises by the same person?
  if (authorId) {
    const commentTime = new Date(comment.created).getTime();
    const candidates = existing.filter(
      (p) =>
        p.status === 'open' &&
        p.authorId === authorId &&
        p.commentId !== comment.id &&
        new Date(p.createdAt).getTime() <= commentTime
    );
    const { kept, maybe } = fulfilmentTargets(text, candidates);
    for (const p of kept) {
      const { suggestedKept, ...rest } = p;
      const updated = { ...rest, status: 'kept', keptAt: comment.created, keptByCommentId: comment.id, keptHow: 'auto' };
      await store.savePromise(updated);
      result.kept.push(updated);
    }
    for (const p of maybe) {
      if (p.suggestedKept?.byCommentId === comment.id) continue; // already flagged by this comment
      const updated = { ...p, suggestedKept: { byCommentId: comment.id, at: comment.created } };
      await store.savePromise(updated);
      result.suggested.push(updated);
    }
  }

  // 2. New promises in this comment.
  const found = detectCommitments(text, {
    createdAt: comment.created,
    timeZone: comment.author?.timeZone,
  });
  for (let i = 0; i < found.length; i++) {
    const id = store.keyFor(issue.id, comment.id, i);
    const prev = existing.find((e) => e.id === id);
    if (prev && prev.status !== 'open') continue; // never undo a kept/dismissed decision
    if (prev && prev.sentence === found[i].sentence && prev.due === found[i].due) continue; // unchanged: no write

    const promise = {
      id,
      issueId: issue.id,
      issueKey: issue.key,
      source: issue.source || 'jira',
      ...(issue.url ? { url: issue.url } : {}),
      commentId: comment.id,
      authorId,
      authorName: comment.author?.displayName || 'Someone',
      timeZone: comment.author?.timeZone || 'UTC',
      createdAt: comment.created,
      status: 'open',
      ...found[i],
    };
    await store.savePromise(promise);
    result.created.push(promise);
  }
  return result;
}

/** Add a display status (open / due-soon / overdue / kept / dismissed) and sort for the UI. */
export function forDisplay(promises, now = new Date()) {
  const order = { overdue: 0, 'due-soon': 1, open: 2, kept: 3, dismissed: 4 };
  return promises
    .map((p) => ({ ...p, displayStatus: p.status === 'open' ? statusOf(p, now) : p.status }))
    .sort(
      (a, b) =>
        order[a.displayStatus] - order[b.displayStatus] || new Date(a.due) - new Date(b.due)
    );
}

/**
 * Wraps a store so each issue's promises are read from storage once per run
 * (scans process many comments per issue; re-reading for each was slow).
 */
export function withIssueCache(store) {
  const cache = new Map();
  return {
    ...store,
    async listIssuePromises(issueId) {
      if (!cache.has(issueId)) cache.set(issueId, await store.listIssuePromises(issueId));
      return cache.get(issueId).map((p) => ({ ...p }));
    },
    async savePromise(promise) {
      await store.savePromise(promise);
      const list = cache.get(promise.issueId);
      if (!list) return;
      const i = list.findIndex((p) => p.id === promise.id);
      if (i >= 0) list[i] = promise;
      else list.push(promise);
    },
  };
}
