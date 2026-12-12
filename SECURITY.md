# Security Policy: I'll Look Into It

## Reporting a vulnerability

Please report security issues privately by email to **emahdubem@gmail.com**, with "Security" in the subject line. Do not open a public GitHub issue for security reports.

Please include:
- a description of the issue and its impact
- steps to reproduce it
- the affected app version, if known

You will receive an acknowledgement within 72 hours. Confirmed issues are fixed and deployed as quickly as possible, and reporters are kept informed until the fix is released.

## How the app is built

- **Runs entirely on Atlassian Forge** ("Runs on Atlassian"). There are no external servers, and the app makes no outbound (egress) network calls.
- **No shared secrets.** The app authenticates with Forge-managed app credentials. Users never provide passwords, API tokens or Personal Access Tokens.
- **Least privilege.** The app requests only the permissions it needs to read Jira issues, comments and users, store its own data, send notifications, and report personal data.
- **Data stays on the platform.** All app data is held in Forge hosted storage, encrypted in transit and at rest by Atlassian, and follows the site's data residency location.
- **Privacy.** The app reports stored accounts weekly through Atlassian's Personal Data Reporting API and erases data for closed accounts. See [PRIVACY.md](PRIVACY.md).
- **Dependencies.** The app uses only Atlassian's official Forge packages, and dependencies are checked with `npm audit` before each release.

## Supported versions

Only the latest version on the Atlassian Marketplace is supported. Forge delivers updates to every installation automatically.
