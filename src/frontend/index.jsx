import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box,
  Stack,
  Inline,
  Text,
  Strong,
  Em,
  Lozenge,
  Button,
  SectionMessage,
  Spinner,
  User,
  xcss,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const rowStyle = xcss({
  backgroundColor: 'color.background.neutral',
  padding: 'space.150',
  borderRadius: 'border.radius',
});

const STATUS = {
  overdue: { label: 'Overdue', appearance: 'removed' },
  'due-soon': { label: 'Due soon', appearance: 'moved' },
  open: { label: 'Open', appearance: 'inprogress' },
  kept: { label: 'Kept', appearance: 'success' },
  dismissed: { label: 'Not a promise', appearance: 'default' },
};

function formatWhen(iso, timeZone) {
  const opts = { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  try {
    return new Date(iso).toLocaleString('en-GB', { ...opts, timeZone, timeZoneName: 'short' });
  } catch {
    return new Date(iso).toLocaleString('en-GB', { ...opts, timeZone: 'UTC', timeZoneName: 'short' });
  }
}

function describeDue(p, viewerTz) {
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

const PromiseRow = ({ p, onStatus, busy, viewerTz }) => {
  const s = STATUS[p.displayStatus] || STATUS.open;
  const isOpen = p.status === 'open';
  return (
    <Box xcss={rowStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={s.appearance}>{s.label}</Lozenge>
          {p.authorId ? <User accountId={p.authorId} /> : <Text>{p.authorName}</Text>}
        </Inline>
        <Text>
          <Em>“{p.sentence}”</Em>
        </Text>
        <Text>{describeDue(p, viewerTz)}</Text>
        <Inline space="space.100">
          {isOpen ? (
            <>
              <Button appearance="primary" spacing="compact" isDisabled={busy} onClick={() => onStatus(p.id, 'kept')}>
                Mark kept
              </Button>
              <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => onStatus(p.id, 'dismissed')}>
                Not a promise
              </Button>
            </>
          ) : (
            <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => onStatus(p.id, 'open')}>
              Reopen
            </Button>
          )}
        </Inline>
      </Stack>
    </Box>
  );
};

const App = () => {
  const context = useProductContext();
  const viewerTz = context?.timezone || 'UTC';
  const [promises, setPromises] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setPromises(await invoke('getPromises'));
    } catch (e) {
      setError(String(e?.message || e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onStatus = async (id, status) => {
    setBusy(true);
    try {
      setPromises(await invoke('setStatus', { id, status }));
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const scan = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await invoke('scanIssue');
      setPromises(r.promises);
      setNotice(`Scanned ${r.scanned} comment${r.scanned === 1 ? '' : 's'}: found ${r.created} promise${r.created === 1 ? '' : 's'}, ${r.kept} marked kept.`);
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  if (promises === null && !error) return <Spinner label="Loading promises" />;

  const list = promises || [];
  const open = list.filter((p) => p.status === 'open');
  const overdue = list.filter((p) => p.displayStatus === 'overdue').length;
  const kept = list.filter((p) => p.status === 'kept').length;

  return (
    <Stack space="space.200">
      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="success">
          <Text>{notice}</Text>
        </SectionMessage>
      )}

      <Text>
        <Strong>{open.length}</Strong> open · <Strong>{overdue}</Strong> overdue · <Strong>{kept}</Strong> kept
      </Text>

      {list.length === 0 ? (
        <SectionMessage appearance="information" title="No promises on this issue yet">
          <Text>
            When someone comments things like “I'll look into it by Friday”, it shows up here and gets tracked until it's done.
          </Text>
        </SectionMessage>
      ) : (
        <Stack space="space.100">
          {list.map((p) => (
            <PromiseRow key={p.id} p={p} onStatus={onStatus} busy={busy} viewerTz={viewerTz} />
          ))}
        </Stack>
      )}

      <Inline space="space.100">
        <Button spacing="compact" isDisabled={busy} onClick={load}>
          Refresh
        </Button>
        <Button spacing="compact" isDisabled={busy} onClick={scan}>
          {busy ? 'Working…' : 'Scan existing comments'}
        </Button>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
