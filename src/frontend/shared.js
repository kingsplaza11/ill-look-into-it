/** Display helpers shared by the issue panel and the Promise Ledger. */

export const STATUS = {
  overdue: { label: 'Overdue', appearance: 'removed' },
  'due-soon': { label: 'Due soon', appearance: 'moved' },
  open: { label: 'Open', appearance: 'inprogress' },
  kept: { label: 'Kept', appearance: 'success' },
  dismissed: { label: 'Not a promise', appearance: 'default' },
};

export function formatWhen(iso, timeZone) {
  const opts = { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  try {
    return new Date(iso).toLocaleString('en-GB', { ...opts, timeZone, timeZoneName: 'short' });
  } catch {
    return new Date(iso).toLocaleString('en-GB', { ...opts, timeZone: 'UTC', timeZoneName: 'short' });
  }
}

export function describeDue(p, viewerTz) {
  const due = new Date(p.due);
  const when = formatWhen(p.due, viewerTz);
  if (p.displayStatus === 'kept') return `Kept${p.keptHow === 'auto' ? ' (detected from a follow-up comment)' : ''}`;
  if (p.displayStatus === 'dismissed') return 'Marked as not a promise';
  if (p.displayStatus === 'overdue') {
    const hours = (Date.now() - due.getTime()) / 3600000;
    const ago = hours < 24
      ? `${Math.max(1, Math.round(hours))}h ago`
      : `${Math.round(hours / 24)} day${Math.round(hours / 24) === 1 ? '' : 's'} ago`;
    return `Was due ${when} (${ago})`;
  }
  if (p.displayStatus === 'due-soon') return `Due soon: ${when}`;
  return `Due ${when}${p.explicitDue ? '' : ' (no date given, assumed 3 days)'}`;
}


/** True when a later comment by the same person says it's done, but it wasn't clear which promise. */
export const looksDone = (p) => p.status === 'open' && Boolean(p.suggestedKept);

export const LOOKS_DONE_HINT = 'A later comment says it\'s done. Confirm if this was the one.';

/** Link + label for where a promise was made (Jira issue or Confluence page). */
export const whereHref = (p) => p.url || `/browse/${p.issueKey}`;
export const whereLabel = (p) => (p.source === 'confluence' ? `📄 ${p.issueKey}` : p.issueKey);