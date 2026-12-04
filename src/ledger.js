/**
 * Promise Ledger: site-wide view of promises, built from the stored list.
 * Pure function so it can be unit-tested without Forge.
 */
import { forDisplay } from './process.js';

/** Kept rate = kept / (kept + overdue). Open promises that aren't due yet don't count against anyone. */
export const keptRate = (kept, overdue) => (kept + overdue === 0 ? null : Math.round((100 * kept) / (kept + overdue)));

/**
 * @param {object[]} promises  All stored promises.
 * @param {object}   opts
 * @param {string}   opts.me       Viewer's accountId.
 * @param {object}   [opts.optIns] { accountId: true } for people who joined the leaderboard.
 * @param {Date}     [opts.now]
 */
export function computeLedger(promises, { me, optIns = {}, now = new Date() }) {
  const list = forDisplay(promises, now).filter((p) => p.status !== 'dismissed');

  const open = list.filter((p) => p.status === 'open');
  const overdue = list.filter((p) => p.displayStatus === 'overdue');
  const kept = list.filter((p) => p.status === 'kept');
  const mine = list.filter((p) => p.authorId === me);

  const people = new Map();
  for (const p of list) {
    if (!p.authorId) continue;
    const e = people.get(p.authorId) || { accountId: p.authorId, name: p.authorName, made: 0, kept: 0, open: 0, overdue: 0 };
    e.made += 1;
    if (p.status === 'kept') e.kept += 1;
    if (p.status === 'open') e.open += 1;
    if (p.displayStatus === 'overdue') e.overdue += 1;
    people.set(p.authorId, e);
  }
  const withRate = [...people.values()].map((e) => ({ ...e, keptRate: keptRate(e.kept, e.overdue) }));

  const leaderboard = withRate
    .filter((e) => optIns[e.accountId] && e.keptRate !== null)
    .sort((a, b) => b.keptRate - a.keptRate || b.kept - a.kept || a.name.localeCompare(b.name))
    .map((e, i) => ({ ...e, rank: i + 1 }));

  const myEntry = withRate.find((e) => e.accountId === me) || { made: 0, kept: 0, open: 0, overdue: 0, keptRate: null };

  return {
    me,
    stats: {
      open: open.length,
      overdue: overdue.length,
      kept: kept.length,
      keptRate: keptRate(kept.length, overdue.length),
      people: people.size,
    },
    myStats: myEntry,
    mine,
    overdue,
    everyone: open,
    leaderboard,
    privateCount: withRate.filter((e) => !optIns[e.accountId]).length,
    optedIn: Boolean(optIns[me]),
  };
}
