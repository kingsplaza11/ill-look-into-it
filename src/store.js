/**
 * Promise storage on Forge Key-Value Store.
 * Key format: promise:<issueId>:<commentId>:<index>
 * so all promises on an issue can be listed with one prefix query.
 */
import { kvs, WhereConditions } from '@forge/kvs';

const PREFIX = 'promise';

export const keyFor = (issueId, commentId, index) => `${PREFIX}:${issueId}:${commentId}:${index}`;

export async function listIssuePromises(issueId) {
  const out = [];
  let cursor;
  do {
    let q = kvs
      .query()
      .where('key', WhereConditions.beginsWith(`${PREFIX}:${issueId}:`))
      .limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export const getPromise = (id) => kvs.get(id);
export const savePromise = (promise) => kvs.set(promise.id, promise);

export const store = { keyFor, listIssuePromises, getPromise, savePromise };
