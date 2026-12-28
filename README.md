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

## Tests

```
node --test
node tools/audit.mjs
node tools/serve-smoke.mjs
```

`serve-smoke.mjs` expects a local Chromium or Chrome binary and agent-local Playwright plus axe-core. Those helpers are not part of the shipped site.

## License

MIT. See `LICENSE`.
