import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DB_ENGINES, DB_SYMPTOMS, listShippedSql } from '../assets/js/db-data.js';
import { isReadOnlySql, triage } from '../assets/js/db-triage.js';

const REJECT = [
  'WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x',
  'WITH x AS (UPDATE t SET a=1 RETURNING *) SELECT * FROM x',
  'WITH x AS (INSERT INTO t VALUES (1) RETURNING *) SELECT 1',
  'with recursive x as (delete from t returning *) select * from x',
  'SELECT pg_reload_conf()',
  'select PG_RELOAD_CONF ()',
  'SELECT * FROM t FOR UPDATE',
  'SELECT * FROM t FOR NO KEY UPDATE',
  'SELECT * FROM t FOR SHARE',
  'SELECT * FROM t FOR KEY SHARE',
  "SELECT set_config('a','b',false)",
  'SELECT pg_stat_reset()',
  "SELECT pg_stat_reset_shared('bgwriter')",
  'SELECT pg_stat_reset_single_table_counters(1)',
  'SELECT pg_stat_reset_single_function_counters(1)',
  "SELECT pg_stat_reset_slru('notify')",
  'SELECT pg_stat_statements_reset()',
  'SELECT pg_terminate_backend(1)',
  'SELECT pg_cancel_backend(1)',
  'SELECT lo_unlink(1)',
  "SELECT nextval('s')",
  'SELECT 1; DROP TABLE t',
  "SELECT * INTO OUTFILE '/tmp/x' FROM t",
  'LOCK TABLE t',
  'EXPLAIN ANALYZE SELECT 1',
  "SELECT GET_LOCK('a',1)",
  'SELECT SLEEP(5)',
  "SELECT LOAD_FILE('/etc/passwd')",
  'KILL 5',
];

const ACCEPT = [
  'SELECT * FROM pg_stat_activity',
  'SHOW PROCESSLIST',
  'SHOW REPLICA STATUS',
  'WITH a AS (SELECT 1) SELECT * FROM a',
  "SELECT 'please update the app' AS note",
  'EXPLAIN SELECT 1',
];

describe('database triage', () => {
  it('covers all 10 engine and symptom combinations', () => {
    let count = 0;
    for (const engine of DB_ENGINES) {
      for (const symptom of DB_SYMPTOMS) {
        const result = triage(engine, symptom);
        count += 1;
        assert.ok(result);
        assert.ok(result.checklist.length >= 4);
        assert.ok(result.sql.length >= 3);
        assert.ok(result.doNot.length >= 5);
        for (const item of result.checklist) {
          assert.ok(item.id);
          assert.ok(item.text);
        }
        for (const item of result.sql) {
          assert.equal(isReadOnlySql(item.query), true, item.query);
        }
      }
    }
    assert.equal(count, 10);
    assert.equal(triage('Oracle', 'high CPU'), null);
    assert.equal(triage('PostgreSQL', 'nope'), null);
  });

  it('rejects the 29 required unsafe statements', () => {
    assert.equal(REJECT.length, 29);
    for (const query of REJECT) {
      assert.equal(isReadOnlySql(query), false, query);
    }
  });

  it('accepts required read-only statements and every shipped query', () => {
    for (const query of ACCEPT) {
      assert.equal(isReadOnlySql(query), true, query);
    }
    const shipped = listShippedSql();
    assert.ok(shipped.length >= 10);
    for (const query of shipped) {
      assert.equal(isReadOnlySql(query), true, query);
    }
  });

  it('rejects empty, commented-only, dollar quotes, and extra statements', () => {
    assert.equal(isReadOnlySql(''), false);
    assert.equal(isReadOnlySql('   -- only a comment\n'), false);
    assert.equal(isReadOnlySql('SELECT $$secret$$'), false);
    assert.equal(isReadOnlySql('SELECT $tag$secret$tag$'), false);
    assert.equal(isReadOnlySql('SELECT 1;'), true);
    assert.equal(isReadOnlySql('SELECT 1; SELECT 2'), false);
  });
});
