/**
 * Confluence support: promises made in page comments ("I'll update this
 * section by Friday") are tracked exactly like Jira ones. Each page acts as
 * the "issue": its promises are stored under issueId "conf-<pageId>".
 */
import api, { route, assumeTrustedRoute } from '@forge/api';
import { adfToText } from './adf.js';
import { fetchUser } from './jira.js';

export const pageIssueId = (pageId) => `conf-${pageId}`;

async function getConfluence(r) {
  const res = await api.asApp().requestConfluence(r, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const err = new Error(`Confluence ${res.status}: ${await res.text()}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function bodyText(c) {
  const raw = c?.body?.atlas_doc_format?.value;
  if (!raw) return '';
  try {
    return adfToText(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return '';
  }
}

async function normalize(c) {
  const authorId = c.version?.authorId;
  const user = await fetchUser(authorId);
  return {
    id: `c${c.id}`, // keep Confluence comment ids distinct from Jira's
    created: c.version?.createdAt,
    pageId: String(c.pageId || c.blogPostId || ''),
    author: { accountId: authorId, displayName: user.displayName || 'Someone', timeZone: user.timeZone },
    text: bodyText(c),
  };
}

/** A footer or inline comment by id. */
export async function fetchConfluenceComment(commentId) {
  try {
    return await normalize(await getConfluence(route`/wiki/api/v2/footer-comments/${commentId}?body-format=atlas_doc_format`));
  } catch (e) {
    if (e.status !== 404) throw e;
    return normalize(await getConfluence(route`/wiki/api/v2/inline-comments/${commentId}?body-format=atlas_doc_format`));
  }
}

/** Page title and link, as the "issue" the promise belongs to. */
export async function fetchPage(pageId) {
  const page = await getConfluence(route`/wiki/api/v2/pages/${pageId}`);
  const title = page.title || `Page ${pageId}`;
  return {
    id: pageIssueId(pageId),
    key: title.length > 48 ? `${title.slice(0, 45)}…` : title,
    source: 'confluence',
    url: page._links?.webui ? `/wiki${page._links.webui}` : `/wiki/pages/viewpage.action?pageId=${pageId}`,
  };
}

/** All footer + inline comments on a page, oldest first. */
export async function fetchPageComments(pageId) {
  const out = [];
  for (const kind of ['footer', 'inline']) {
    let r =
      kind === 'footer'
        ? route`/wiki/api/v2/pages/${pageId}/footer-comments?body-format=atlas_doc_format&limit=100`
        : route`/wiki/api/v2/pages/${pageId}/inline-comments?body-format=atlas_doc_format&limit=100`;
    for (let guard = 0; r && guard < 20; guard++) {
      const data = await getConfluence(r);
      for (const c of data.results || []) out.push(await normalize({ ...c, pageId }));
      const next = data._links?.next; // e.g. /wiki/api/v2/pages/1/footer-comments?cursor=...
      // Pagination links come from Confluence itself, so they're safe to use as-is.
      r = next ? assumeTrustedRoute(next.startsWith('/wiki') ? next : `/wiki${next}`) : null;
    }
  }
  return out.sort((a, b) => new Date(a.created) - new Date(b.created));
}
