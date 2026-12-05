/**
 * Personal data reporting (Atlassian user privacy requirements).
 *
 * The app stores a display name and time zone with each promise. Once a week
 * we report every account we hold data for, then:
 *   - closed  -> erase everything about that account
 *   - updated -> fetch the name / time zone again
 *
 * Pure logic with injected dependencies, so it can be unit tested without Forge.
 */

/** One entry per author: { accountId, updatedAt } where updatedAt is the
 *  latest time we fetched that person's profile data. */
export function accountsToReport(promises) {
  const latest = new Map();
  for (const p of promises) {
    if (!p?.authorId) continue;
    const at = p.profileAt || p.createdAt;
    if (!at) continue;
    const prev = latest.get(p.authorId);
    if (!prev || new Date(at) > new Date(prev)) latest.set(p.authorId, at);
  }
  return [...latest].map(([accountId, at]) => ({
    accountId,
    updatedAt: new Date(at).toISOString(),
  }));
}

/**
 * @param deps.listAllPromises () => Promise<promise[]>
 * @param deps.report          (accounts) => Promise<[{accountId, status}]>
 * @param deps.savePromise     (promise) => Promise
 * @param deps.deletePromise   (id) => Promise
 * @param deps.eraseAccount    (accountId) => Promise   // opt-ins, reminders, settings
 * @param deps.fetchUser       (accountId) => Promise<{displayName, timeZone}>
 */
export async function runPrivacyReport(deps, now = new Date()) {
  const promises = await deps.listAllPromises();
  const accounts = accountsToReport(promises);
  if (!accounts.length) return { reported: 0, closed: 0, updated: 0 };

  const results = (await deps.report(accounts)) || [];
  const closed = new Set(results.filter((r) => r.status === 'closed').map((r) => r.accountId));
  const updated = new Set(results.filter((r) => r.status === 'updated').map((r) => r.accountId));

  for (const id of closed) {
    for (const p of promises.filter((x) => x.authorId === id)) await deps.deletePromise(p.id);
    await deps.eraseAccount(id);
  }

  const stamp = now.toISOString();
  for (const id of updated) {
    if (closed.has(id)) continue;
    const user = await deps.fetchUser(id);
    for (const p of promises.filter((x) => x.authorId === id)) {
      await deps.savePromise({
        ...p,
        authorName: user?.displayName || 'Someone',
        timeZone: user?.timeZone || p.timeZone || 'UTC',
        profileAt: stamp,
      });
    }
  }

  return { reported: accounts.length, closed: closed.size, updated: updated.size };
}
