# dev-incident-tools

Static, client-side mini-tools for the first minutes of a developer incident. The pages are plain HTML, CSS, and ES modules. There is no build step.

Intended public URL after a future GitHub Pages publish: `https://a6304212002.github.io/dev-incident-tools/`

## Tools

- Git Disaster Recovery Command Picker at `git-recovery/`
- PostgreSQL / MySQL First-10-Minutes Incident Triage at `db-triage/`
- On-Call Incident Status Update Generator at `status-update/`

Each tool runs in your browser, no data sent.

## Local use

Serve the directory over HTTP, then open the site under a local path. Example:

```
python3 -m http.server 8080
```

Then visit the local server root on port 8080. For a GitHub Pages style subpath, place this directory at `dev-incident-tools/` under the server root and open `/dev-incident-tools/`.

`file://` is not supported because browsers block ES modules on `file://`.

## Privacy

This page runs entirely in your browser. It sends no data, sets no cookies, and uses no analytics. Note: GitHub Pages (the host) may keep standard server logs; see GitHub's privacy statement.

Questions or corrections: open an issue in the GitHub repository linked above.

Starter repositories:

- https://github.com/a6304212002/git-recovery-starter
- https://github.com/a6304212002/db-incident-starter
- https://github.com/a6304212002/incident-command-starter

## Technical Guides

- [Git reflog recovery: how to get back lost commits after a bad rebase, reset --hard, or force push](guides/01-git-reflog-disaster-recovery.md)
- [PostgreSQL is slow or locked: the first 10 minutes of read-only checks (with a MySQL version)](guides/02-postgres-mysql-first-10-min-triage.md)
- [The first 10 minutes of an incident: who owns it, what to check, and what to tell people](guides/03-oncall-incident-command-first-10-min.md)
- [SPF, DKIM and DMARC audit checklist: check a domain's email authentication with dig, then automate it](guides/04-email-spf-dkim-dmarc-audit-checklist.md)
- [OpenAPI breaking changes: a checklist and a CI gate that fails the build on incompatible API changes](guides/05-openapi-breaking-change-ci-gate.md)
- [CrashLoopBackOff and OOMKilled: A Read-Only First-10-Minutes Triage Order for Kubernetes and Docker](guides/06-container-crashloop-oom-first-10-min.md)

## Tests

```
node --test
node tools/audit.mjs
node tools/serve-smoke.mjs
```

`serve-smoke.mjs` expects a local Chromium or Chrome binary and agent-local Playwright plus axe-core. Those helpers are not part of the shipped site.

## License

MIT. See `LICENSE`.
