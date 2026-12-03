/** Small Jira REST helpers (run as the app). */
import api, { route } from '@forge/api';
import { adfToText } from './adf.js';

const normalizeComment = (c) => ({
  id: String(c.id),
  created: c.created,
  author: {
    accountId: c.author?.accountId,
    displayName: c.author?.displayName,
    timeZone: c.author?.timeZone,
  },
  text: adfToText(c.body),
});

// Per-invocation cache of accountId -> IANA time zone.
const tzCache = new Map();

/** The user's Jira time zone (e.g. "Africa/Lagos"), or null if Jira won't say. */
export async function fetchUserTimeZone(accountId) {
  if (!accountId) return null;
  if (tzCache.has(accountId)) return tzCache.get(accountId);
  let tz = null;
  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/user?accountId=${accountId}`, { headers: { Accept: 'application/json' } });
    if (res.ok) tz = (await res.json()).timeZone || null;
    else console.warn(`[ILLI] user lookup ${accountId} failed: ${res.status}`);
  } catch (e) {
    console.warn('[ILLI] user lookup error', e);
  }
  tzCache.set(accountId, tz);
  return tz;
}

/** Fill in author.timeZone from the user API when the comment payload didn't include it. */
async function withTimeZone(comment) {
  if (!comment.author.timeZone) {
    comment.author.timeZone = await fetchUserTimeZone(comment.author.accountId);
  }
  return comment;
}

export async function fetchComment(issueId, commentId) {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueId}/comment/${commentId}`, {
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) throw new Error(`Fetching comment ${commentId} failed: ${res.status} ${await res.text()}`);
  return withTimeZone(normalizeComment(await res.json()));
}

/** All comments on an issue, oldest first. */
export async function fetchAllComments(issueId) {
  const comments = [];
  let startAt = 0;
  for (;;) {
    const res = await api
      .asApp()
      .requestJira(
        route`/rest/api/3/issue/${issueId}/comment?orderBy=created&startAt=${startAt}&maxResults=100`,
        { headers: { Accept: 'application/json' } }
      );
    if (!res.ok) throw new Error(`Fetching comments failed: ${res.status} ${await res.text()}`);
    const page = await res.json();
    for (const c of page.comments) comments.push(await withTimeZone(normalizeComment(c)));
    startAt += page.comments.length;
    if (!page.comments.length || startAt >= page.total) break;
  }
  return comments;
}
