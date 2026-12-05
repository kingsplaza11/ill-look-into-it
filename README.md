# I'll Look Into It

**Every "I'll look into it" in your Jira and Confluence comments, tracked until it's done.**

Teams make dozens of small promises in comments every day: *"I'll check"*, *"let me look into it"*, *"will follow up by Friday"*. Most quietly disappear. I'll Look Into It finds these promises automatically, works out when they're due, notices when they're delivered, and gently reminds the person who made them. Nobody has to log anything.

Built on Atlassian Forge for **Codegeist 2026**. Runs entirely on Atlassian: no external servers, no data leaves your site.

---

## What it does

- **Finds promises in comments.** Jira issue comments and Confluence page comments are read as they're posted. "I'll check the logs today and I'll also update the runbook by Friday" becomes two promises with two due dates.
- **Understands deadlines in each person's time zone.** "today", "tomorrow", "by Friday", "next week", "in 2 days", "EOD". No date given? It assumes three days. A deadline is never earlier than the comment itself.
- **Closes promises by itself.** When the same person follows up with "Dashboard updated" or "Fixed in PR #142", the matching promise is marked kept. If a vague "Fixed!" could refer to several promises, it doesn't guess: they're flagged **Looks done?** for a one-click confirm.
- **Ignores what isn't a promise.** Questions ("Should I look into it?"), refusals, past tense ("I looked into it"), quoted replies and code blocks.
- **Issue panel** on every Jira issue and a **Promises** byline on every Confluence page, with Mark kept / Not a promise / Reopen.
- **Promise Ledger** in both Jira and Confluence (Apps → Promise Ledger): My promises, Overdue, Everyone, and an **opt-in** kept-rate leaderboard. A **Jira promises / Confluence promises** switch at the top (the product you're in comes first) jumps to the other product's Ledger. Forge isolates each product's app data, so each Ledger owns its product's promises.
- **Private reminders.** Hourly, at most three per promise (due soon, overdue, three days overdue), only during the person's working hours (Mon–Fri 09:00–17:59 local). Delivered in Jira, plus email when the site sends mail. Anyone can switch them off.
- **Scan the last 30 days** to pick up promises made before the app was installed.

## Respectful by design

The leaderboard is opt-in and shows how many people prefer to stay private. Reminders are private and capped. Anyone can mark something "Not a promise", and manual decisions are never overwritten. The goal is to help people keep their word, never to shame anyone.

## How it works

| Piece | Forge module | Code |
|---|---|---|
| Promise engine (detection, due dates, fulfilment) | pure JS, unit-tested | `src/detector.js`, `src/process.js` |
| Jira comment trigger | `trigger` on `avi:jira:commented:issue`, `avi:jira:updated:comment` | `src/triggers/comment.js` |
| Confluence comment trigger | `trigger` on `avi:confluence:created:comment`, `avi:confluence:updated:comment` | `src/triggers/confluenceComment.js` |
| Issue panel | `jira:issuePanel` (UI Kit) | `src/frontend/index.jsx` |
| Promise Ledger | `jira:globalPage` + `confluence:globalPage` (UI Kit) | `src/frontend/ledger.jsx`, `src/ledger.js` |
| Confluence page byline | `confluence:contentBylineItem` (UI Kit) | `src/frontend/page.jsx` |
| Hourly reminders | `scheduledTrigger` | `src/nudges.js`, `src/notify.js` |
| Storage | Forge Key-Value Store | `src/store.js` |

## Install (development)

```bash
npm install
forge login
forge deploy
forge install --product jira --site <your-site>.atlassian.net
forge install --product confluence --site <your-site>.atlassian.net   # optional
```

Run the tests (Node 22+):

```bash
node --test test/*.mjs
```

## Try it

1. On any Jira issue, comment: *"I'll check the logs today and I'll also update the runbook by Friday."*
2. Open the **I'll Look Into It** panel on the issue: two promises with their due dates.
3. Comment: *"Runbook updated."* The runbook promise is marked kept; the other stays open.
4. Open **Apps → Promise Ledger** for the team view, and **Overdue → Send due reminders now** to see reminders.

A demo seed script (`scripts/seed-demo.mjs`) posts realistic multi-person conversations for testing; see the comments at the top of the file.

## Privacy

See [PRIVACY.md](PRIVACY.md). Support: [SUPPORT.md](SUPPORT.md).

## License

MIT