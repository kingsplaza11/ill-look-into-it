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

// Per-invocation cache of accountId -> { displayName, timeZone }.
const userCache = new Map();

/** A user's display name and Jira time zone. Works for Confluence authors too (same Atlassian account). */
export async function fetchUser(accountId) {
  if (!accountId) return { displayName: null, timeZone: null };
  if (userCache.has(accountId)) return userCache.get(accountId);
  let user = { displayName: null, timeZone: null };
  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/user?accountId=${accountId}`, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const u = await res.json();
      user = { displayName: u.displayName || null, timeZone: u.timeZone || null };
    } else console.warn(`[ILLI] user lookup ${accountId} failed: ${res.status}`);
  } catch (e) {
    console.warn('[ILLI] user lookup error', e);
  }
  userCache.set(accountId, user);
  return user;
}

/** The user's Jira time zone (e.g. "Africa/Lagos"), or null if Jira won't say. */
export async function fetchUserTimeZone(accountId) {
  return (await fetchUser(accountId)).timeZone;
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

/**
 * Issues updated in the last `days` days, newest first, one page at a time
 * (enhanced JQL search). Comments come embedded so most issues need no extra call.
 */
export async function searchRecentIssues(days, nextPageToken, maxResults = 10) {
  const body = { jql: `updated >= -${days}d ORDER BY updated DESC`, maxResults, fields: ['comment'] };
  if (nextPageToken) body.nextPageToken = nextPageToken;
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Issue search failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return {
    issues: (data.issues || []).map((i) => ({ id: String(i.id), key: i.key, comment: i.fields?.comment })),
    nextPageToken: data.isLast || !data.nextPageToken ? null : data.nextPageToken,
  };
}

/** All comments for an issue from a search result, oldest first. */
export async function commentsForIssue(issue) {
  const c = issue.comment;
  if (!c || !c.total) return [];
  if (Array.isArray(c.comments) && c.comments.length >= c.total) {
    const out = [];
    for (const raw of c.comments) out.push(await withTimeZone(normalizeComment(raw)));
    return out.sort((a, b) => new Date(a.created) - new Date(b.created));
  }
  return fetchAllComments(issue.id);
}