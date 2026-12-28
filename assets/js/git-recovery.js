import {
  BACKUP_WARNING,
  GIT_OTHERS_PULLED,
  GIT_PUSHED,
  GIT_SCENARIOS,
  GIT_UNCOMMITTED,
  HARD_RESET_UNCOMMITTED_WARNING,
  READ_ONLY_CHECKS,
  SECRET_WARNING,
} from './git-data.js';
import { clearNode, copyText, el, hideFunnel, qs, selectedRadio, setHint, showFunnel } from './common.js';

const HAPPENED_IDS = new Set(GIT_SCENARIOS.map((item) => item.id));
const PUSHED_IDS = new Set(GIT_PUSHED.map((item) => item.id));
const OTHERS_IDS = new Set(GIT_OTHERS_PULLED.map((item) => item.id));
const UNCOMMITTED_IDS = new Set(GIT_UNCOMMITTED.map((item) => item.id));

function isComplete(answers) {
  return Boolean(
    answers &&
      HAPPENED_IDS.has(answers.happened) &&
      PUSHED_IDS.has(answers.pushed) &&
      OTHERS_IDS.has(answers.othersPulled) &&
      UNCOMMITTED_IDS.has(answers.uncommittedLost),
  );
}

function riskFor(answers) {
  if (answers.happened === 'committed-secret') return 'high';
  if (answers.othersPulled === 'yes') return 'high';
  if (answers.happened === 'force-pushed' && answers.othersPulled !== 'no') return 'high';
  if (answers.pushed === 'yes' || answers.othersPulled === 'unknown') return 'medium';
  if (answers.happened === 'force-pushed' || answers.happened === 'deleted-remote-branch') return 'medium';
  return 'low';
}

function sharedHistoryWarnings(answers) {
  const warnings = [];
  if (answers.othersPulled === 'yes') {
    warnings.push('Others already pulled. Prefer additive recovery and coordinate before any history rewrite.');
  } else if (answers.othersPulled === 'unknown') {
    warnings.push('It is unknown whether others pulled. Confirm with the team before rewriting shared history.');
  }
  if (answers.pushed === 'yes') {
    warnings.push('The affected commits reached a remote. Treat the remote tip as shared until proven otherwise.');
  }
  return warnings;
}

function scenarioSteps(answers) {
  const localOnly = answers.pushed === 'no' && answers.othersPulled === 'no';
  switch (answers.happened) {
    case 'reset-hard':
      return [
        { cmd: 'git reflog', note: 'Find the commit SHA from before the hard reset.' },
        { cmd: 'git status', note: 'Confirm the working tree state before moving HEAD again.' },
        localOnly
          ? { cmd: 'git reset --hard <sha>', note: 'Move the branch back to the recovered commit if the reset was local only.' }
          : { cmd: 'git branch recovered-reset <sha>', note: 'Create a recovery branch at the old tip instead of rewriting a shared branch.' },
        { cmd: 'git fsck --lost-found', note: 'Look for staged blobs if files disappeared with the reset.' },
      ];
    case 'deleted-local-branch':
      return [
        { cmd: 'git reflog', note: 'Find the tip SHA of the deleted local branch.' },
        { cmd: 'git log --all --oneline', note: 'Confirm the commit still exists under another ref or as a dangling tip.' },
        { cmd: 'git branch <branch> <sha>', note: 'Recreate the local branch at the recovered SHA.' },
        { cmd: 'git fetch origin', note: 'If the branch still exists on the remote, fetch before recreating from origin.' },
      ];
    case 'deleted-remote-branch':
      return [
        { cmd: 'git fetch origin', note: 'Refresh remote-tracking refs and confirm the branch is gone.' },
        { cmd: 'git log --all --oneline', note: 'Find a remaining local or remote-tracking SHA for the deleted branch.' },
        { cmd: 'git branch <branch> <sha>', note: 'Keep a local branch at the last known tip.' },
        { cmd: 'git push origin <sha>:refs/heads/<branch>', note: 'Restore the remote branch only after the team agrees the ref should return.' },
      ];
    case 'force-pushed':
      return [
        { cmd: 'git reflog', note: 'On a machine that had the old tip, find the SHA from before the force-push.' },
        { cmd: 'git fetch origin', note: 'See the current remote tip and compare it with the recovered SHA.' },
        { cmd: 'git branch recovered-force-push <sha>', note: 'Save the old tip on a recovery branch.' },
        localOnly
          ? { cmd: 'git push --force-with-lease origin <sha>:refs/heads/<branch>', note: 'Restore the remote only if nobody else depends on the rewritten history.' }
          : { cmd: 'git log --all --oneline', note: 'Ask anyone who pulled the old tip to share that SHA before any second rewrite.' },
      ];
    case 'bad-rebase':
      return [
        { cmd: 'git status', note: 'If a rebase is still in progress, stop and inspect the state.' },
        { cmd: 'git rebase --abort', note: 'Abort an in-progress rebase to return to the pre-rebase branch tip.' },
        { cmd: 'git reflog', note: 'If the rebase already finished, find ORIG_HEAD or the pre-rebase SHA.' },
        localOnly
          ? { cmd: 'git reset --hard <sha>', note: 'Restore the branch to the pre-rebase commit when the rewrite is still local.' }
          : { cmd: 'git branch recovered-rebase <sha>', note: 'Park the pre-rebase tip on a recovery branch before touching the shared branch.' },
      ];
    case 'amended-lost':
      return [
        { cmd: 'git reflog', note: 'Find the commit SHA from before the amend or other rewrite.' },
        { cmd: 'git show <sha>', note: 'Confirm the recovered commit is the lost work.' },
        localOnly
          ? { cmd: 'git reset --hard <sha>', note: 'Restore the branch to the pre-amend commit if it was never shared.' }
          : { cmd: 'git cherry-pick <sha>', note: 'Reapply the lost commit on top of shared history instead of rewriting it.' },
        { cmd: 'git branch recovered-amend <sha>', note: 'Keep a named branch at the recovered commit.' },
      ];
    case 'stash-dropped':
      return [
        { cmd: 'git stash list', note: 'Confirm the stash entry is gone from the stash list.' },
        { cmd: 'git fsck --lost-found', note: 'Search dangling commits that may be the dropped stash.' },
        { cmd: 'git log --all --oneline', note: 'Inspect recovered commit subjects for stash messages.' },
        { cmd: 'git stash apply <sha>', note: 'Apply the recovered stash commit if fsck or the reflog still shows it.' },
      ];
    case 'committed-secret':
      return [
        { cmd: 'git log --all --oneline', note: 'Identify which commits contain the secret after the credential is rotated.' },
        { cmd: 'git show <sha>', note: 'Confirm the secret location without copying the secret into chat.' },
        { cmd: 'git status', note: 'Check for uncommitted copies of the secret in the working tree.' },
        answers.pushed === 'yes'
          ? { cmd: 'git branch recovered-secret <sha>', note: 'After rotation, plan a coordinated history rewrite; do not treat rewrite as the first step.' }
          : { cmd: 'git reset --hard <sha>', note: 'If the secret commit is still local, you may rewrite after rotation; rotation still comes first.' },
      ];
    default:
      return [];
  }
}

export function recommend(answers) {
  if (!isComplete(answers)) return null;

  const warnings = [BACKUP_WARNING];
  if (answers.happened === 'committed-secret') {
    warnings.push(SECRET_WARNING);
  }
  if (answers.happened === 'reset-hard' && answers.uncommittedLost === 'yes') {
    warnings.push(HARD_RESET_UNCOMMITTED_WARNING);
  }
  if (answers.uncommittedLost === 'yes' && answers.happened !== 'reset-hard') {
    warnings.push('Uncommitted work is not stored in commits. Check the working tree, editor backups, and fsck blobs before rewriting history.');
  }
  warnings.push(...sharedHistoryWarnings(answers));

  return {
    risk: riskFor(answers),
    readOnlyChecks: [...READ_ONLY_CHECKS],
    steps: scenarioSteps(answers),
    warnings,
  };
}

function readAnswers() {
  return {
    happened: selectedRadio('happened'),
    pushed: selectedRadio('pushed'),
    othersPulled: selectedRadio('othersPulled'),
    uncommittedLost: selectedRadio('uncommittedLost'),
  };
}

function renderList(listNode, items, ordered) {
  clearNode(listNode);
  for (const item of items) {
    if (typeof item === 'string') {
      listNode.appendChild(el('li', { text: item }));
    } else {
      const li = el('li');
      li.appendChild(el('code', { text: item.cmd }));
      li.appendChild(el('span', { text: ' — ' + item.note }));
      listNode.appendChild(li);
    }
  }
  listNode.parentElement.hidden = items.length === 0 && ordered;
}

function renderResult(result) {
  const panel = qs('result');
  const risk = qs('risk');
  risk.textContent = 'Risk: ' + result.risk;
  risk.dataset.risk = result.risk;
  renderList(qs('warnings'), result.warnings);
  renderList(qs('checks'), result.readOnlyChecks);
  renderList(qs('steps'), result.steps, true);
  panel.hidden = false;
  showFunnel(qs('funnel'));
}

function resultAsText(result) {
  const lines = ['Risk: ' + result.risk, '', 'Warnings:'];
  for (const warning of result.warnings) lines.push('- ' + warning);
  lines.push('', 'Read-only checks:');
  for (const check of result.readOnlyChecks) lines.push('- ' + check);
  lines.push('', 'Steps:');
  for (const step of result.steps) lines.push('- ' + step.cmd + ' — ' + step.note);
  return lines.join('\n');
}

function boot() {
  const form = qs('git-form');
  if (!form) return;
  const hint = qs('hint');
  const resultPanel = qs('result');
  let lastResult = null;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const answers = readAnswers();
    const result = recommend(answers);
    if (!result) {
      lastResult = null;
      resultPanel.hidden = true;
      hideFunnel(qs('funnel'));
      setHint(hint, 'Choose an answer in every group to see recovery steps.');
      return;
    }
    setHint(hint, '');
    lastResult = result;
    renderResult(result);
  });

  qs('copy-result').addEventListener('click', async () => {
    if (!lastResult) return;
    const status = await copyText(resultAsText(lastResult), qs('copy-fallback'));
    qs('copy-status').textContent = status === 'copied' ? 'Copied recovery plan.' : 'Clipboard unavailable. The plan text is selected.';
    qs('copy-fallback').hidden = false;
    qs('copy-fallback').textContent = resultAsText(lastResult);
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
