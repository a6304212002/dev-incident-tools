/** Frozen scenario metadata for the Git recovery picker. */
export const GIT_SCENARIOS = Object.freeze([
  Object.freeze({
    id: 'reset-hard',
    label: 'reset --hard',
    faq: 'A hard reset moves HEAD and discards the working tree. Commits that were on the branch are usually still in the reflog. Uncommitted edits that were never staged are gone.',
  }),
  Object.freeze({
    id: 'deleted-local-branch',
    label: 'deleted local branch',
    faq: 'Deleting a local branch removes the ref, not the commits. The reflog and git log --all still show the tip if the objects remain.',
  }),
  Object.freeze({
    id: 'deleted-remote-branch',
    label: 'deleted remote branch',
    faq: 'A deleted remote branch can be restored from any clone that still has the tip commit. Coordinate before pushing the ref back if others already fetched the deletion.',
  }),
  Object.freeze({
    id: 'force-pushed',
    label: 'force-pushed over commits',
    faq: 'A force-push replaces the remote tip. Recovery uses a remaining clone or the pusher reflog. If others already pulled the new history, prefer a coordinated restore over a second rewrite.',
  }),
  Object.freeze({
    id: 'bad-rebase',
    label: 'bad rebase',
    faq: 'An in-progress rebase can be aborted. A finished rebase is undone from ORIG_HEAD or the reflog. Shared branches need a coordinated restore if the rebase was pushed.',
  }),
  Object.freeze({
    id: 'amended-lost',
    label: 'amended/lost commit',
    faq: 'Amend replaces the previous commit object. The old commit usually remains reachable from the reflog until garbage collection.',
  }),
  Object.freeze({
    id: 'stash-dropped',
    label: 'stash dropped',
    faq: 'A dropped stash is no longer in git stash list. The stash commit may still exist as a dangling object that git fsck --lost-found can surface.',
  }),
  Object.freeze({
    id: 'committed-secret',
    label: 'committed secret',
    faq: 'Treat a committed secret as leaked. Rotate or revoke the credential first. History rewrite is secondary and needs coordination if the commit was pushed.',
  }),
]);

export const GIT_PUSHED = Object.freeze([
  Object.freeze({ id: 'yes', label: 'yes' }),
  Object.freeze({ id: 'no', label: 'no' }),
]);

export const GIT_OTHERS_PULLED = Object.freeze([
  Object.freeze({ id: 'yes', label: 'yes' }),
  Object.freeze({ id: 'no', label: 'no' }),
  Object.freeze({ id: 'unknown', label: 'unknown' }),
]);

export const GIT_UNCOMMITTED = Object.freeze([
  Object.freeze({ id: 'yes', label: 'yes' }),
  Object.freeze({ id: 'no', label: 'no' }),
]);

export const READ_ONLY_CHECKS = Object.freeze([
  'git reflog',
  'git fsck --lost-found',
  'git log --all --oneline',
]);

export const BACKUP_WARNING = 'Back up .git before anything: cp -a .git ../git-backup';
export const SECRET_WARNING = 'rotate the secret first; history rewrite is secondary';
export const HARD_RESET_UNCOMMITTED_WARNING = 'unrecoverable unless staged; try fsck for staged blobs';
