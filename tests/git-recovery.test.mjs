import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BACKUP_WARNING, HARD_RESET_UNCOMMITTED_WARNING, READ_ONLY_CHECKS, SECRET_WARNING } from '../assets/js/git-data.js';
import { recommend } from '../assets/js/git-recovery.js';

const HAPPENED = [
  'reset-hard',
  'deleted-local-branch',
  'deleted-remote-branch',
  'force-pushed',
  'bad-rebase',
  'amended-lost',
  'stash-dropped',
  'committed-secret',
];
const PUSHED = ['yes', 'no'];
const OTHERS = ['yes', 'no', 'unknown'];
const UNCOMMITTED = ['yes', 'no'];

describe('git recovery recommend', () => {
  it('returns null for incomplete answers', () => {
    assert.equal(recommend({}), null);
    assert.equal(recommend({ happened: 'reset-hard', pushed: 'no', othersPulled: 'no' }), null);
    assert.equal(
      recommend({ happened: 'reset-hard', pushed: 'maybe', othersPulled: 'no', uncommittedLost: 'no' }),
      null,
    );
  });

  it('covers all 96 combinations with required shape and checks', () => {
    let count = 0;
    for (const happened of HAPPENED) {
      for (const pushed of PUSHED) {
        for (const othersPulled of OTHERS) {
          for (const uncommittedLost of UNCOMMITTED) {
            const result = recommend({ happened, pushed, othersPulled, uncommittedLost });
            count += 1;
            assert.ok(result, happened);
            assert.ok(['low', 'medium', 'high'].includes(result.risk));
            assert.equal(result.warnings[0], BACKUP_WARNING);
            for (const check of READ_ONLY_CHECKS) {
              assert.ok(result.readOnlyChecks.includes(check), check);
            }
            assert.ok(result.steps.length >= 3);
            for (const step of result.steps) {
              assert.equal(typeof step.cmd, 'string');
              assert.equal(typeof step.note, 'string');
              assert.equal(step.cmd.includes('${'), false);
            }
            const blob = JSON.stringify(result);
            assert.equal(blob.includes('<script'), false);
            if (happened === 'committed-secret') {
              assert.ok(result.warnings.includes(SECRET_WARNING));
              assert.equal(result.risk, 'high');
            }
            if (happened === 'reset-hard' && uncommittedLost === 'yes') {
              assert.ok(result.warnings.includes(HARD_RESET_UNCOMMITTED_WARNING));
            }
            if (othersPulled === 'yes') {
              assert.equal(result.risk, 'high');
            }
          }
        }
      }
    }
    assert.equal(count, 96);
  });
});
