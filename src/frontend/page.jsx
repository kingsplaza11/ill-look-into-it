/**
 * Confluence page byline: "Promises" opens this popup listing the promises
 * made in this page's comments, with the same Kept / Not a promise actions.
 */
import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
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
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { STATUS, describeDue, looksDone, LOOKS_DONE_HINT } from './shared';

const Row = ({ p, viewerTz, busy, onStatus }) => {
  const s = STATUS[p.displayStatus] || STATUS.open;
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={s.appearance}>{s.label}</Lozenge>
        {looksDone(p) && <Lozenge appearance="new">Looks done?</Lozenge>}
        {p.authorId ? <User accountId={p.authorId} /> : <Text>{p.authorName}</Text>}
      </Inline>
      <Text>
        <Em>“{p.sentence}”</Em>
      </Text>
      <Text>{describeDue(p, viewerTz)}</Text>
      {looksDone(p) && <Text>{LOOKS_DONE_HINT}</Text>}
      <Inline space="space.100">
        {p.status === 'open' ? (
          <>
            <Button spacing="compact" appearance="primary" isDisabled={busy} onClick={() => onStatus(p.id, 'kept')}>
              {looksDone(p) ? 'Confirm kept' : 'Mark kept'}
            </Button>
            <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => onStatus(p.id, 'dismissed')}>
              Not a promise
            </Button>
          </>
        ) : (
          <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => onStatus(p.id, 'open')}>
            Reopen
          </Button>
        )}
      </Inline>
    </Stack>
  );
};

const App = () => {
  const context = useProductContext();
  const viewerTz = context?.timezone || 'UTC';
  const [promises, setPromises] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const call = useCallback(async (fn, payload) => {
    setBusy(true);
    setError(null);
    try {
      const r = await invoke(fn, payload);
      if (Array.isArray(r)) setPromises(r);
      else {
        setPromises(r.promises);
        setNotice(`Scanned ${r.scanned} comment${r.scanned === 1 ? '' : 's'}: ${r.created} promise${r.created === 1 ? '' : 's'} found, ${r.kept} kept.`);
      }
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    call('getPagePromises');
  }, [call]);

  if (promises === null && !error) return <Spinner label="Loading promises" />;
  const list = (promises || []).filter((p) => p.status !== 'dismissed');
  const open = list.filter((p) => p.status === 'open').length;

  return (
    <Stack space="space.200">
      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="success">
          <Text>{notice}</Text>
        </SectionMessage>
      )}
      <Text>
        <Strong>{open}</Strong> open promise{open === 1 ? '' : 's'} in this page's comments
      </Text>
      {list.length === 0 ? (
        <Text>No promises yet. When someone comments “I'll update this section by Friday”, it's tracked here.</Text>
      ) : (
        list.map((p) => <Row key={p.id} p={p} viewerTz={viewerTz} busy={busy} onStatus={(id, status) => call('pageSetStatus', { id, status })} />)
      )}
      <Inline space="space.100">
        <Button spacing="compact" isDisabled={busy} onClick={() => call('getPagePromises')}>
          Refresh
        </Button>
        <Button spacing="compact" isDisabled={busy} onClick={() => call('scanPage')}>
          Scan existing comments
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
