---
title: "Git reflog recovery: how to get back lost commits after a bad rebase, reset --hard, or force push"
devto_tags:
  - git
  - reflog
  - versioncontrol
  - debugging
hashnode_tags:
  - git
  - reflog
  - versioncontrol
  - debugging
---

# Git reflog recovery: how to get back lost commits after a bad rebase, reset --hard, or force push

You ran `git reset --hard`, finished a rebase, or watched a force push rewrite a branch, and the commits you needed are gone from `git log`. In many of those cases the commits are still in the repository. Git usually keeps a local record of where HEAD and your branches have pointed. That record is the reflog.

This walkthrough is the first-hour order: stop, snapshot, read the reflog, then decide. The commands below are read-only, or they only create a new branch name. They match the free MIT starter [git-recovery-starter](https://github.com/a6304212002/git-recovery-starter?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-git-reflog_top-cta), which contains `recovery-command-card.md`, the read-only script `git_snapshot.py`, and a synthetic example in `examples/sample-snapshot-summary.md`.

The examples use synthetic paths such as `/example/harborline-payroll`. They are not a real repository.

## The first rule: stop, then snapshot

Before you try to "fix" anything, stop writing to the repository.

Do not run these until the lost work is recovered or copied somewhere safe:

- `git gc`
- `git prune`
- `git reflog expire`
- `git fetch` (a fetch can move remote-tracking refs and overwrite the previous position you still need)

Uncommitted changes that were never added with `git add` are not stored as Git objects. The reflog cannot bring those back. Say that out loud before you spend the next hour looking for them.

From a directory next to the repository, take a read-only snapshot. The starter script needs Python 3.9+ and Git 2.30+. It never writes inside the repository, and it redacts credentials in remote URLs.

```bash
python3 git_snapshot.py --repo /path/to/repo --out /path/to/snapshot-dir --bundle
```

If you are already inside the repository, the card uses:

```bash
python3 git_snapshot.py --repo . --out ../git-snapshot --bundle
```

Then read `summary.md` in the snapshot directory. The synthetic sample in the starter lists these files first:

1. `HEAD.txt` — current commit, and whether HEAD is attached to a branch.
2. `status-porcelain-v2.txt` — uncommitted changes still in the working tree.
3. `reflog-all.txt` — recent ref movements, including resets, rebases, and checkouts.
4. `fsck-unreachable.txt` — commits that are no longer referenced, including dropped stashes.
5. `stash-list.txt` — stashes that still exist.
6. `refs.txt` — every branch, tag, and remote-tracking ref with its SHA.
7. `remotes.txt` — remote URLs with credentials redacted.
8. `commits/` — last 50 commits on each local branch.

The sample summary ends with a synthetic repository path, `/example/harborline-payroll`, and `Bundle written: yes`. Treat the snapshot as evidence. Do not clean it up while you are still deciding.

## Read-only checks you can run by hand

If you want the same facts without opening the snapshot files, these commands only read:

```bash
git status --porcelain=v2 --branch
git reflog --all --date=iso-strict
git fsck --unreachable --no-reflogs
git stash list
```

`git reflog --all` is the one to read slowly. Lost commits after `git reset --hard`, a finished rebase, or `git commit --amend` are usually still named there. A deleted branch tip is often still in the HEAD reflog even after the branch ref is gone. A dropped stash is usually listed by `git fsck --unreachable --no-reflogs` as an unreachable commit whose subject starts with `On ` or `WIP on`.

The reflog is per clone. Another machine's reflog is not visible in this clone. If this clone never had the commits, look for a clone that still does.

## Match the accident before you move anything

The starter command card names the common accidents S1 through S5. Confirm the SHA in the snapshot before any recovery step. The sequences on the card that use `git reset --hard` are recovery steps, and `git reset --hard` discards uncommitted changes. This article does not ask you to run those resets. It stops at reading, and at creating a new branch that points at a commit you already found.

| Accident | What the card says to capture | Safe next step in this article |
| --- | --- | --- |
| S1 `git reset --hard` | `HEAD@{1}` | Read the reflog and write the SHA down. Do not stash yet. |
| S2 bad rebase | `ORIG_HEAD` | Read `ORIG_HEAD` and confirm it in the snapshot. |
| S3 force push, this clone has not fetched | `origin/main` | Create a recovery branch from `origin/main` before any fetch. |
| S3 force push, this clone already fetched | `origin/main@{1}` | Create a recovery branch from the previous remote-tracking position. |
| S4 deleted branch | `HEAD@{1}` | Create a new branch at the SHA the reflog still names. |
| S5 detached HEAD | `HEAD@{1}` | Create a new branch so the detached commit has a name. |

Capture the lost SHA before you stash. `git stash push` writes a new HEAD reflog entry, so `HEAD@{1}` and `ORIG_HEAD` after the stash are not reliable.

### S1 and S2: find the SHA, do not reset from memory

These two commands only resolve a name to a SHA. They do not change the working tree:

```bash
git rev-parse HEAD@{1}
git rev-parse ORIG_HEAD
```

Compare that SHA with `reflog-all.txt`. If they disagree, trust the snapshot you took before any later command, not a reflog entry created after the accident.

The card's S1 sequence captures `HEAD@{1}`, then stashes, then resets to the captured SHA. The S2 sequence does the same with `ORIG_HEAD`. Both end in `git reset --hard`. Leave that step until the SHA is confirmed and any uncommitted work you still care about has been copied. If you only need to keep the lost commit reachable, a new branch is enough.

### S3, S4, and S5: give the lost commit a branch name

Creating a branch adds a ref. It does not rewrite the current branch, and it does not delete commits. Use a name that does not already exist.

Force push, and this clone has not fetched yet:

```bash
git branch recover/pre-force-push origin/main
```

Force push, and this clone already fetched, so `origin/main` may already be the rewritten tip:

```bash
git branch recover/pre-force-push origin/main@{1}
```

Deleted branch, when the HEAD reflog still names the old tip:

```bash
git branch recovered-branch HEAD@{1}
```

Detached HEAD:

```bash
git branch recover/detached-head HEAD@{1}
```

After the branch exists, inspect it without checking it out:

```bash
git log --oneline -n 20 recover/pre-force-push
```

Force-push recovery needs a clone that still has the old commits, or the overwritten SHA. If neither is true here, another clone or a bundle from the snapshot is the next place to look. Hosting-side restore is outside this starter.

## What NOT to do

- Do not run `git gc`, `git gc --prune=now`, `git prune`, or `git reflog expire`. Nothing in the starter survives `git gc --prune=now` or an expired reflog.
- Do not `git fetch` to "see what the remote has" before you have copied the old remote-tracking position.
- Do not `git stash push` before you have written down the lost SHA.
- Do not `git reset --hard` to a SHA you have not confirmed in the snapshot. It discards uncommitted changes.
- Do not assume unstaged work that was never added can be recovered from Git. It cannot.
- Do not look at another laptop's reflog from this clone. The reflog does not travel with the remote.

S6 (amend or a dropped stash) and S7 (what cannot be recovered) are not in the free command card. The free starter covers the snapshot, the read-only checks, and the S1–S5 one-line commands.

## A short checklist

1. Stop. No gc, prune, reflog expire, or fetch.
2. Snapshot outside the repository with `git_snapshot.py`.
3. Read `summary.md`, then the reflog.
4. Write down the SHA for the accident you actually had.
5. If you need the commit to stay reachable, create a new branch at that SHA.
6. Only then decide whether a reset is necessary, and only after uncommitted work is copied.

## Further reading

The free MIT starter is [git-recovery-starter](https://github.com/a6304212002/git-recovery-starter?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-git-reflog_footer-cta): `recovery-command-card.md`, `git_snapshot.py`, and `examples/sample-snapshot-summary.md`. If you want the fuller playbooks alongside database and on-call incident runbooks, they are bundled in the paid [SRE Incident 3-Pack](https://grokbotuser62.gumroad.com/l/sre-incident-3-pack?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-git-reflog_footer-cta). Disclosure: the paid kit linked here is my own product.
