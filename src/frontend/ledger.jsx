import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Strong,
  Em,
  Lozenge,
  Button,
  SectionMessage,
  Spinner,
  User,
  Link,
  Toggle,
  Label,
  Tabs,
  TabList,
  Tab,
  TabPanel,
  DynamicTable,
  xcss,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { STATUS, describeDue, looksDone, LOOKS_DONE_HINT, whereHref, whereLabel } from './shared';

const tileStyle = xcss({
  backgroundColor: 'color.background.neutral',
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  minWidth: '160px',
});

const panelStyle = xcss({ paddingTop: 'space.200' });

const StatTile = ({ value, label, appearance }) => (
  <Box xcss={tileStyle}>
    <Stack space="space.050">
      <Heading size="large">{value}</Heading>
      <Inline space="space.050" alignBlock="center">
        {appearance ? <Lozenge appearance={appearance}>{label}</Lozenge> : <Text>{label}</Text>}
      </Inline>
    </Stack>
  </Box>
);

// ---------- Promise tables ----------
const PROMISE_HEAD = {
  cells: [
    { key: 'status', content: 'Status', width: 9 },
    { key: 'who', content: 'Who', width: 15 },
    { key: 'promise', content: 'Promise', width: 30 },
    { key: 'issue', content: 'Where', width: 11 },
    { key: 'due', content: 'Due', width: 18 },
    { key: 'actions', content: '', width: 17 },
  ],
};

function promiseRows(list, { viewerTz, onStatus, busy, showWho = true }) {
  return list.map((p) => {
    const s = STATUS[p.displayStatus] || STATUS.open;
    return {
      key: p.id,
      cells: [
        {
          key: 'status',
          content: (
            <Stack space="space.050">
              <Lozenge appearance={s.appearance}>{s.label}</Lozenge>
              {looksDone(p) && <Lozenge appearance="new">Looks done?</Lozenge>}
            </Stack>
          ),
        },
        { key: 'who', content: showWho && p.authorId ? <User accountId={p.authorId} /> : <Text>{p.authorName}</Text> },
        { key: 'promise', content: <Text><Em>“{p.sentence}”</Em></Text> },
        { key: 'issue', content: <Link href={whereHref(p)}>{whereLabel(p)}</Link> },
        {
          key: 'due',
          content: (
            <Stack space="space.050">
              <Text>{describeDue(p, viewerTz)}</Text>
              {looksDone(p) && <Text>{LOOKS_DONE_HINT}</Text>}
            </Stack>
          ),
        },
        {
          key: 'actions',
          content:
            p.status === 'open' ? (
              <Inline space="space.050">
                <Button spacing="compact" appearance="primary" isDisabled={busy} onClick={() => onStatus(p.id, 'kept')}>
                  {looksDone(p) ? 'Confirm kept' : 'Kept'}
                </Button>
                <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => onStatus(p.id, 'dismissed')}>
                  Not a promise
                </Button>
              </Inline>
            ) : (
              <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => onStatus(p.id, 'open')}>
                Reopen
              </Button>
            ),
        },
      ],
    };
  });
}

const PromiseTable = ({ list, empty, ...rest }) => (
  <DynamicTable head={PROMISE_HEAD} rows={promiseRows(list, rest)} rowsPerPage={10} emptyView={empty} />
);

// ---------- Leaderboard ----------
const LEADER_HEAD = {
  cells: [
    { key: 'rank', content: '#', width: 8 },
    { key: 'who', content: 'Person', width: 32 },
    { key: 'rate', content: 'Kept rate', width: 15 },
    { key: 'kept', content: 'Kept', width: 15 },
    { key: 'overdue', content: 'Overdue', width: 15 },
    { key: 'made', content: 'Promises made', width: 15 },
  ],
};

const leaderRows = (board) =>
  board.map((e) => ({
    key: e.accountId,
    cells: [
      { key: 'rank', content: <Text><Strong>{e.rank === 1 ? '🏆 1' : e.rank}</Strong></Text> },
      { key: 'who', content: <User accountId={e.accountId} /> },
      {
        key: 'rate',
        content: (
          <Lozenge appearance={e.keptRate >= 80 ? 'success' : e.keptRate >= 50 ? 'moved' : 'removed'}>{`${e.keptRate}%`}</Lozenge>
        ),
      },
      { key: 'kept', content: <Text>{e.kept}</Text> },
      { key: 'overdue', content: <Text>{e.overdue}</Text> },
      { key: 'made', content: <Text>{e.made}</Text> },
    ],
  }));

function describeNudgeResult(r) {
  if (!r.promises) return 'No reminders were due. Everyone with an open promise has already been reminded, or turned reminders off.';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  let msg = `Reminded ${r.people === 1 ? '1 person' : `${r.people} people`} about ${plural(r.promises, 'promise')} in Jira`;
  if (r.emails) msg += `, plus ${plural(r.emails, 'email')}`;
  msg += '.';
  if (r.emailDisabled) msg += ' Email is disabled on this site, so reminders appear in the Promise Ledger only.';
  if (r.emailFailed) msg += ` ${plural(r.emailFailed, 'email')} failed; check forge logs.`;
  return msg;
}

// ---------- Page ----------
const App = () => {
  const context = useProductContext();
  const viewerTz = context?.timezone || 'UTC';
  const [ledger, setLedger] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [scan, setScan] = useState(null);

  const run = useCallback(async (fn, payload) => {
    setBusy(true);
    setError(null);
    try {
      setLedger(await invoke(fn, payload));
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    run('getLedger');
  }, [run]);

  if (!ledger && !error) return <Spinner label="Loading the Promise Ledger" />;
  if (!ledger) {
    return (
      <SectionMessage appearance="error" title="Couldn't load the Promise Ledger">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  const onStatus = (id, status) => run('ledgerSetStatus', { id, status });

  // Scans in batches until Jira says there are no more issues (capped at 40 batches).
  const scanRecent = async () => {
    setBusy(true);
    setError(null);
    const totals = { issues: 0, comments: 0, created: 0, kept: 0, running: true, capped: false };
    setScan({ ...totals });
    try {
      let token = null;
      for (let i = 0; i < 40; i++) {
        const r = await invoke('scanRecent', { days: 30, token });
        totals.issues += r.issues;
        totals.comments += r.comments;
        totals.created += r.created;
        totals.kept += r.kept;
        if (r.done) {
          setLedger(r.ledger);
          totals.running = false;
          break;
        }
        token = r.token;
        setScan({ ...totals });
      }
      if (totals.running) {
        totals.running = false;
        totals.capped = true;
        setLedger(await invoke('getLedger'));
      }
      setScan({ ...totals });
    } catch (e) {
      setError(String(e?.message || e));
      setScan(null);
    } finally {
      setBusy(false);
    }
  };
  const tableProps = { viewerTz, onStatus, busy };
  const { stats, myStats } = ledger;

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Text>
          Every “I'll look into it” across your Jira, tracked until it's done. Promises are found automatically in comments;
          nobody has to log anything.
        </Text>
      </Stack>

      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {ledger.reminders?.length > 0 && (
        <SectionMessage appearance="warning" title={`🔔 Reminders for you (${ledger.reminders.length})`}>
          <Stack space="space.100">
            {ledger.reminders.map((r) => (
              <Inline key={r.promiseId} space="space.100" alignBlock="center" shouldWrap>
                <Text>
                  On <Link href={whereHref(r.promise)}>{whereLabel(r.promise)}</Link> you said <Em>“{r.promise.sentence.replace(/[.!]+$/, '')}”</Em>.{' '}
                  {describeDue(r.promise, viewerTz)}.
                </Text>
                <Button spacing="compact" appearance="primary" isDisabled={busy} onClick={() => onStatus(r.promiseId, 'kept')}>
                  Done, mark kept
                </Button>
                <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => run('dismissReminder', { promiseId: r.promiseId })}>
                  Dismiss
                </Button>
              </Inline>
            ))}
          </Stack>
        </SectionMessage>
      )}

      <Inline space="space.200" shouldWrap>
        <StatTile value={stats.open} label="Open promises" />
        <StatTile value={stats.overdue} label="Overdue" appearance={stats.overdue ? 'removed' : 'success'} />
        <StatTile value={stats.kept} label="Kept" appearance="success" />
        <StatTile value={stats.keptRate === null ? '–' : `${stats.keptRate}%`} label="Team kept rate" />
      </Inline>

      {stats.open + stats.kept === 0 && !scan && (
        <SectionMessage appearance="discovery" title="Welcome! Let's find the promises your team has already made">
          <Stack space="space.100">
            <Text>
              New comments are tracked automatically from now on. Scan the last 30 days to pick up promises made before the app was installed.
            </Text>
            <Inline>
              <Button appearance="primary" isDisabled={busy} onClick={scanRecent}>
                Scan the last 30 days
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      )}

      {scan && (
        <SectionMessage appearance={scan.running ? 'information' : 'success'}>
          <Text>
            {scan.running ? 'Scanning… ' : 'Scan complete: '}
            {`${scan.issues} issues, ${scan.comments} comments checked, ${scan.created} promises found, ${scan.kept} already kept.`}
            {scan.capped ? ' Stopped after 400 issues; run it again to continue.' : ''}
          </Text>
        </SectionMessage>
      )}

      <Tabs id="ledger-tabs">
        <TabList>
          <Tab>{`My promises (${myStats.open} open)`}</Tab>
          <Tab>{`Overdue (${stats.overdue})`}</Tab>
          <Tab>{`Everyone (${stats.open})`}</Tab>
          <Tab>Leaderboard</Tab>
        </TabList>

        <TabPanel>
          <Box xcss={panelStyle}>
            <Stack space="space.200">
              <Text>
                You've made <Strong>{myStats.made}</Strong> promise{myStats.made === 1 ? '' : 's'}: <Strong>{myStats.kept}</Strong> kept,{' '}
                <Strong>{myStats.overdue}</Strong> overdue
                {myStats.keptRate === null ? '.' : <>. Kept rate <Strong>{`${myStats.keptRate}%`}</Strong>.</>}
              </Text>
              {ledger.mine.some(looksDone) && (
                <SectionMessage appearance="discovery">
                  <Text>
                    {`${ledger.mine.filter(looksDone).length} of your promises look done: you posted a follow-up, but it wasn't clear which promise it was about. Confirm the ones you finished.`}
                  </Text>
                </SectionMessage>
              )}
              <Inline space="space.100" alignBlock="center">
                <Toggle id="nudges" isChecked={ledger.nudgesOn} isDisabled={busy} onChange={() => run('setNudgesOn', { on: !ledger.nudgesOn })} />
                <Label labelFor="nudges">Remind me privately about my promises (max 3 each, working hours only)</Label>
              </Inline>
              <PromiseTable
                list={ledger.mine}
                empty="You haven't made any promises yet. Comment “I'll look into it” on an issue and it shows up here."
                {...tableProps}
              />
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={panelStyle}>
            <Stack space="space.200">
              <Inline space="space.100" alignBlock="center">
                <Button spacing="compact" isDisabled={busy} onClick={() => run('runNudgesNow')}>
                  Send due reminders now
                </Button>
                <Text>Reminders also go out automatically every hour, during each person's working hours, in Jira and by email.</Text>
              </Inline>
              {ledger.nudgeResult && (
                <SectionMessage appearance={ledger.nudgeResult.emailFailed ? 'warning' : 'success'}>
                  <Text>{describeNudgeResult(ledger.nudgeResult)}</Text>
                </SectionMessage>
              )}
              <PromiseTable list={ledger.overdue} empty="Nothing overdue. Every promise is on track. 🎉" {...tableProps} />
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={panelStyle}>
            <PromiseTable list={ledger.everyone} empty="No open promises right now." {...tableProps} />
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={panelStyle}>
            <Stack space="space.200">
              <Inline space="space.100" alignBlock="center">
                <Toggle id="optin" isChecked={ledger.optedIn} isDisabled={busy} onChange={() => run('setOptIn', { on: !ledger.optedIn })} />
                <Label labelFor="optin">Show me on the leaderboard</Label>
              </Inline>
              <SectionMessage appearance="information">
                <Text>
                  The leaderboard is opt-in. It celebrates people who keep their word; it's never used to shame anyone.
                  {ledger.privateCount > 0
                    ? ` ${ledger.privateCount} ${ledger.privateCount === 1 ? 'person prefers' : 'people prefer'} to stay private.`
                    : ''}
                </Text>
              </SectionMessage>
              <DynamicTable
                head={LEADER_HEAD}
                rows={leaderRows(ledger.leaderboard)}
                emptyView="Nobody has joined the leaderboard yet. Flip the switch above to be the first."
              />
            </Stack>
          </Box>
        </TabPanel>
      </Tabs>

      <Inline space="space.100">
        <Button spacing="compact" isDisabled={busy} onClick={() => run('getLedger')}>
          {busy ? 'Working…' : 'Refresh'}
        </Button>
        <Button spacing="compact" isDisabled={busy} onClick={scanRecent}>
          Scan last 30 days of comments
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