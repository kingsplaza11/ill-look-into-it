import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DRY = flag('dry-run');
const DELAY = Number(opt('delay', 4)) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));


const SCENARIOS = [
  {
    title: 'Connector 502s: promise made, then kept automatically',
    comments: [
      ['A', 'Customers on the EU cluster are getting 502s from the Salesforce connector since this morning. Can someone take this?'],
      ['B', "Leave it with me. I'll dig into the connector logs today."],
      ['B', 'Found it: the OAuth token refresh was racing with retries. Fixed in PR #318, deploying now.'],
    ],
  },
  {
    title: 'Two promises in one comment, one kept, one left open',
    comments: [
      ['C', 'The Datadog connector dashboard still shows the old base URL.'],
      ['A', "Thanks for flagging. I'll update the dashboard tomorrow and I'll also write a runbook entry by Friday."],
      ['A', 'Dashboard updated, all good now.'],
    ],
  },
  {
    title: 'Casual promise with no date (3-day default), never followed up',
    comments: [
      ['D', 'Onboarding assistant is timing out for accounts with more than 50 seats.'],
      ['C', "Hmm, I'll look into it."],
    ],
  },
  {
    title: 'Not promises: questions, past tense and quotes are ignored',
    comments: [
      ['B', 'Should I look into the retry policy as well, or is that out of scope?'],
      ['A', 'I looked into it last sprint and it was fine. Out of scope.'],
      ['D', '> I\'ll fix it later\nThat\'s what we said in March 😅 let\'s actually schedule it.'],
    ],
  },
  {
    title: 'Next-week promise (stays open, due soon at recording time)',
    comments: [
      ['A', 'Marketing wants the upgrade notes before the launch.'],
      ['D', "On it! I'll send the upgrade notes to marketing next week."],
    ],
  },
  {
    title: 'Ownership claim, then someone else says "fixed" (does NOT close it)',
    comments: [
      ['C', 'Notifications for mentions are arriving twice on mobile.'],
      ['B', "I'll take this. Will check the push dedupe logic tomorrow."],
      ['A', 'Fixed a typo in the issue title while I was here.'],
    ],
  },
  {
    title: 'Follow-up promise to a customer, kept later',
    comments: [
      ['D', 'The Commerce app connector is rejecting refunds over $10k for one customer.'],
      ['C', "I'll follow up with the customer today to get the request IDs."],
      ['C', "Here's what they sent: request IDs attached, it's the currency rounding. Root cause found."],
    ],
  },
  {
    title: 'Promise with a weekday deadline, left open',
    comments: [
      ['B', 'We need a load test before raising the rate limit.'],
      ['D', "I'm going to set up the load test environment by Wednesday."],
    ],
  },
];

const DEFAULT_ISSUES = ['PLAT-22', 'PLAT-23', 'PLAT-30', 'PLAT-31', 'PLAT-38', 'PLAT-39', 'PLAT-9', 'PLAT-33255'];

// ---------------------------------------------------------------------------

const adf = (text) => ({
  type: 'doc',
  version: 1,
  content: text.split('\n').map((line) =>
    line.startsWith('> ')
      ? { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: line.slice(2) }] }] }
      : { type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] }
  ),
});

async function main() {
  let config;
  try {
    config = JSON.parse(await readFile(path.join(here, 'people.json'), 'utf8'));
  } catch {
    console.error('Missing scripts/people.json. Copy scripts/people.example.json and fill it in.');
    process.exit(1);
  }
  const site = String(config.site || '').replace(/\/$/, '');
  const people = (config.people || []).filter((p) => p.email && p.token);
  if (!site || !people.length) {
    console.error('people.json needs "site" and at least one person with "email" and "token".');
    process.exit(1);
  }

  const issues = opt('issues', DEFAULT_ISSUES.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const only = opt('only', '')
    .split(',')
    .map((n) => parseInt(n, 10))
    .filter(Boolean);
  const roles = { A: 0, B: 1, C: 2, D: 3 };
  const personFor = (role) => people[roles[role] % people.length];

  console.log(`Site: ${site}`);
  console.log(`People: ${people.map((p) => p.name || p.email).join(', ')}`);
  console.log(DRY ? 'DRY RUN: nothing will be posted.\n' : '');

  let posted = 0;
  for (let i = 0; i < SCENARIOS.length; i++) {
    if (only.length && !only.includes(i + 1)) continue;
    const scenario = SCENARIOS[i];
    const issue = issues[i % issues.length];
    console.log(`\n#${i + 1} ${issue}: ${scenario.title}`);

    for (const [role, text] of scenario.comments) {
      const person = personFor(role);
      console.log(`   ${(person.name || person.email).padEnd(18)} ${text.split('\n').join(' / ')}`);
      if (DRY) continue;

      const res = await fetch(`${site}/rest/api/3/issue/${encodeURIComponent(issue)}/comment`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${person.email}:${person.token}`).toString('base64')}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: adf(text) }),
      });
      if (!res.ok) {
        console.error(`   ✗ ${res.status} ${await res.text()}`);
        if (res.status === 401) console.error('     Check the email/token for this person.');
        if (res.status === 404) console.error(`     ${issue} not found or no access. Try --issues with keys you can open.`);
        process.exit(1);
      }
      posted += 1;
      await sleep(DELAY);
    }
  }
  console.log(DRY ? '\nDry run complete.' : `\nDone: posted ${posted} comments. Open the Promise Ledger and click Refresh.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
