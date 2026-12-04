/**
 * Nudge planning: who gets a private reminder, about which promises, and when.
 * Pure logic (no Forge calls) so it can be unit-tested.
 *
 * Rules
 *  - At most three reminders per promise: when it's due soon, when it goes
 *    overdue, and once more after 3 days overdue. Then we stop.
 *  - Only during the person's working hours (Mon–Fri, 09:00–17:59 in their
 *    own time zone). A reminder at 2 am helps nobody.
 *  - People can switch reminders off entirely.
 *  - One email per person per issue, listing all their promises on it.
 */
import { statusOf, localParts } from './detector.js';

const HOUR = 3600 * 1000;

export function isWorkingHours(now, timeZone) {
  let p;
  try {
    p = localParts(new Date(now), timeZone || 'UTC');
  } catch {
    p = localParts(new Date(now), 'UTC');
  }
  return p.weekday >= 1 && p.weekday <= 5 && p.hour >= 9 && p.hour < 18;
}

/** Which reminder (if any) a promise is due for right now. */
export function nudgeKind(p, now) {
  if (p.status !== 'open') return null;
  if (p.suggestedKept) return null; // they said it's done; the panel asks them to confirm instead
  const sent = p.nudges || {};
  const status = statusOf(p, now);
  if (status === 'overdue') {
    const overdueFor = new Date(now).getTime() - new Date(p.due).getTime();
    if (!sent.overdue) return 'overdue';
    if (!sent.overdue3d && overdueFor >= 72 * HOUR) return 'overdue-3d';
    return null;
  }
  if (status === 'due-soon' && !sent.dueSoon) return 'due-soon';
  return null;
}

/**
 * @param {object[]} promises
 * @param {object} opts
 * @param {Date}   [opts.now]
 * @param {object} [opts.optOuts]   { accountId: true } for people who turned reminders off
 * @param {boolean}[opts.force]     ignore working hours (the "send now" demo button)
 * @returns {Array<{authorId, authorName, issueId, issueKey, timeZone, kind, items: Array<{promise, kind}>}>}
 */
export function planNudges(promises, { now = new Date(), optOuts = {}, force = false } = {}) {
  const groups = new Map();
  for (const p of promises) {
    if (!p.authorId || optOuts[p.authorId]) continue;
    const kind = nudgeKind(p, now);
    if (!kind) continue;
    if (!force && !isWorkingHours(now, p.timeZone)) continue;

    const key = `${p.authorId}|${p.issueId}`;
    const g = groups.get(key) || {
      authorId: p.authorId,
      authorName: p.authorName,
      issueId: p.issueId,
      issueKey: p.issueKey,
      timeZone: p.timeZone || 'UTC',
      items: [],
    };
    g.items.push({ promise: p, kind });
    groups.set(key, g);
  }
  // The email's headline kind is the most urgent one in the group.
  const rank = { 'overdue-3d': 0, overdue: 1, 'due-soon': 2 };
  return [...groups.values()].map((g) => ({
    ...g,
    kind: g.items.map((i) => i.kind).sort((a, b) => rank[a] - rank[b])[0],
  }));
}

/** The promise with its reminder recorded, so it's never sent twice. */
export function markNudged(promise, kind, now = new Date()) {
  const at = new Date(now).toISOString();
  const nudges = { ...(promise.nudges || {}) };
  if (kind === 'due-soon') nudges.dueSoon = at;
  if (kind === 'overdue') {
    nudges.overdue = at;
    nudges.dueSoon = nudges.dueSoon || at; // don't send a stale "due soon" afterwards
  }
  if (kind === 'overdue-3d') nudges.overdue3d = at;
  return { ...promise, nudges };
}

function formatDue(iso, timeZone) {
  const opts = { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
  try {
    return new Date(iso).toLocaleString('en-GB', { ...opts, timeZone });
  } catch {
    return new Date(iso).toLocaleString('en-GB', { ...opts, timeZone: 'UTC' });
  }
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Subject + bodies for one reminder email. */
export function composeNudge(group, baseUrl = '') {
  const first = (group.authorName || 'there').split(' ')[0];
  const link = `${baseUrl}/browse/${group.issueKey}`;
  const many = group.items.length > 1;

  const subject = {
    'due-soon': `Reminder: your promise on ${group.issueKey} is due soon`,
    overdue: `Your promise on ${group.issueKey} is overdue`,
    'overdue-3d': `Still open: your promise on ${group.issueKey}`,
  }[group.kind];

  const lines = group.items.map(({ promise, kind }) => {
    const when = formatDue(promise.due, group.timeZone);
    const state = kind === 'due-soon' ? `due ${when}` : `was due ${when}`;
    return { text: `“${promise.sentence}” (${state})`, html: `<li><em>“${escapeHtml(promise.sentence)}”</em> (${escapeHtml(state)})</li>` };
  });

  const intro = `Hi ${first}, on ${group.issueKey} you said:`;
  const ask = 'Done? Open the issue and click "Mark kept" in the I\'ll Look Into It panel. Not really a promise? Click "Not a promise" and we\'ll stop reminding you.';
  const footer = 'You get at most three reminders per promise, only during your working hours. You can switch reminders off on the Promise Ledger page.';

  const textBody = [
    intro,
    '',
    ...lines.map((l) => `  - ${l.text}`),
    '',
    ask,
    link,
    '',
    `— I'll Look Into It`,
    footer,
  ].join('\n');

  const htmlBody = [
    `<p>${escapeHtml(intro)}</p>`,
    `<ul>${lines.map((l) => l.html).join('')}</ul>`,
    `<p>${escapeHtml(ask)}</p>`,
    `<p><a href="${escapeHtml(link)}">Open ${escapeHtml(group.issueKey)}</a></p>`,
    `<p style="color:#6B778C;font-size:12px">I'll Look Into It · ${escapeHtml(footer)}</p>`,
  ].join('');

  return { subject: many ? subject.replace('your promise', 'your promises') : subject, textBody, htmlBody };
}