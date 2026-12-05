/**
 * Sends reminder emails through Jira's issue notify API and records them,
 * so each reminder goes out once. Used by the hourly scheduled trigger and
 * by the "Send due reminders now" button on the Promise Ledger.
 */
import api, { route } from '@forge/api';
import { store } from './store.js';
import { planNudges, composeNudge, markNudged } from './nudges.js';

async function siteBaseUrl() {
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
    if (res.ok) return (await res.json()).baseUrl || '';
  } catch (e) {
    console.warn('[ILLI] serverInfo failed', e);
  }
  return '';
}

async function sendEmail(group, email) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${group.issueId}/notify`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subject: email.subject,
      textBody: email.textBody,
      htmlBody: email.htmlBody,
      to: { users: [{ accountId: group.authorId }], reporter: false, assignee: false, watchers: false, voters: false },
    }),
  });
  if (!res.ok) throw new Error(`notify ${group.issueKey} → ${res.status} ${await res.text()}`);
}

/**
 * Delivers due reminders. Every reminder is always delivered in Jira (the
 * "Reminders for you" box on the Promise Ledger); email is sent too when the
 * site allows outgoing mail. Each reminder is recorded so it goes out once.
 * @param {object} [opts]
 * @param {boolean} [opts.force]  ignore working hours (demo / manual run)
 * @returns {{people: number, promises: number, emails: number, emailDisabled: boolean, emailFailed: number}}
 */
export async function runNudges({ force = false } = {}) {
  const now = new Date();
  const [promises, optOuts] = await Promise.all([store.listAllPromises(), store.listNudgeOptOuts()]);
  const groups = planNudges(promises, { now, optOuts, force });
  const result = { people: 0, promises: 0, emails: 0, emailDisabled: false, emailFailed: 0 };
  if (!groups.length) {
    console.log('[ILLI] nudges: nothing to send');
    return result;
  }

  const baseUrl = await siteBaseUrl();
  const people = new Set();
  for (const group of groups) {
    // 1. In-app reminder (always works) + record it so it's never repeated.
    for (const { promise, kind } of group.items) {
      await store.saveReminder(group.authorId, { promiseId: promise.id, kind, at: now.toISOString() });
      await store.savePromise(markNudged(promise, kind, now));
    }
    people.add(group.authorId);
    result.promises += group.items.length;

    // 2. Email, if this site sends mail (Jira promises only: it uses Jira's notify API).
    //    Once we learn email is disabled, stop trying.
    if (result.emailDisabled || String(group.issueId).startsWith('conf-')) continue;
    try {
      await sendEmail(group, composeNudge(group, baseUrl));
      result.emails += 1;
    } catch (e) {
      if (/Outgoing emails disabled/i.test(String(e?.message))) {
        result.emailDisabled = true;
        console.warn('[ILLI] outgoing email is disabled on this site; reminders delivered in Jira only');
      } else {
        result.emailFailed += 1;
        console.error('[ILLI] reminder email failed', e);
      }
    }
    console.log(`[ILLI] reminded ${group.authorName} about ${group.items.length} promise(s) on ${group.issueKey} (${group.kind})`);
  }
  result.people = people.size;
  return result;
}