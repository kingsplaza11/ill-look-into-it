/**
 * Promise storage on Forge Key-Value Store.
 * Key format: promise:<issueId>:<commentId>:<index>
 * so all promises on an issue can be listed with one prefix query.
 */
import { kvs, WhereConditions } from '@forge/kvs';

const PREFIX = 'promise';

export const keyFor = (issueId, commentId, index) => `${PREFIX}:${issueId}:${commentId}:${index}`;

async function listByPrefix(prefix) {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export async function listIssuePromises(issueId) {
  return (await listByPrefix(`${PREFIX}:${issueId}:`)).map((r) => r.value);
}

/** Every promise on the site. Fine for hackathon scale (thousands);
 *  for big sites this moves to Forge custom entities with indexes. */
export async function listAllPromises() {
  return (await listByPrefix(`${PREFIX}:`)).map((r) => r.value);
}

// Leaderboard is opt-in: optin:<accountId> = true
export async function listOptIns() {
  const rows = await listByPrefix('optin:');
  return Object.fromEntries(rows.filter((r) => r.value === true).map((r) => [r.key.slice(6), true]));
}

export async function setOptIn(accountId, on) {
  if (on) await kvs.set(`optin:${accountId}`, true);
  else await kvs.delete(`optin:${accountId}`);
}

export const getPromise = (id) => kvs.get(id);
export const savePromise = (promise) => kvs.set(promise.id, promise);

export const store = { keyFor, listIssuePromises, listAllPromises, getPromise, savePromise, listOptIns, setOptIn };