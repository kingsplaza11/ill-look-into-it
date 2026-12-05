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

// Reminder emails are on by default; nudgeoff:<accountId> = true turns them off.
export async function listNudgeOptOuts() {
  const rows = await listByPrefix('nudgeoff:');
  return Object.fromEntries(rows.filter((r) => r.value === true).map((r) => [r.key.slice(9), true]));
}

export async function setNudgesOn(accountId, on) {
  if (on) await kvs.delete(`nudgeoff:${accountId}`);
  else await kvs.set(`nudgeoff:${accountId}`, true);
}

// In-app reminders: reminder:<accountId>:<promiseId> = { promiseId, kind, at }
export async function listReminders(accountId) {
  return (await listByPrefix(`reminder:${accountId}:`)).map((r) => r.value);
}
export const saveReminder = (accountId, r) => kvs.set(`reminder:${accountId}:${r.promiseId}`, r);
export const deleteReminder = (accountId, promiseId) => kvs.delete(`reminder:${accountId}:${promiseId}`);

export const getPromise = (id) => kvs.get(id);
export const savePromise = (promise) => kvs.set(promise.id, promise);
export const deletePromise = (id) => kvs.delete(id);

/** Remove every non-promise record keyed by this account (closed accounts). */
export async function eraseAccount(accountId) {
  await kvs.delete(`optin:${accountId}`);
  await kvs.delete(`nudgeoff:${accountId}`);
  for (const r of await listByPrefix(`reminder:${accountId}:`)) await kvs.delete(r.key);
}

export const store = {
  keyFor, listIssuePromises, listAllPromises, getPromise, savePromise, deletePromise,
  listOptIns, setOptIn, listNudgeOptOuts, setNudgesOn,
  listReminders, saveReminder, deleteReminder, eraseAccount,
};
