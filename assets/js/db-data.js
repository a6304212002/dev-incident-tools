/** Frozen triage playbooks. Every shipped query must stay read-only. */

function freezePlaybook(playbook) {
  return Object.freeze({
    checklist: Object.freeze(playbook.checklist.map((item) => Object.freeze({ ...item }))),
    sql: Object.freeze(playbook.sql.map((item) => Object.freeze({ ...item }))),
    doNot: Object.freeze([...playbook.doNot]),
  });
}

const PLAYBOOKS = {
  PostgreSQL: {
    'too many connections': freezePlaybook({
      checklist: [
        { id: 'pg-conn-1', text: 'Confirm the error text and whether new sessions fail while existing sessions still run.' },
        { id: 'pg-conn-2', text: 'Count sessions by state and compare against max_connections.' },
        { id: 'pg-conn-3', text: 'Identify idle-in-transaction sessions and long-running queries.' },
        { id: 'pg-conn-4', text: 'Check application pool sizes and recent deploy or traffic changes.' },
        { id: 'pg-conn-5', text: 'Note reserved superuser slots before considering any session cancel.' },
      ],
      sql: [
        { label: 'Sessions by state', query: 'SELECT state, count(*) AS n FROM pg_stat_activity GROUP BY state ORDER BY n DESC' },
        { label: 'Connection limit', query: 'SHOW max_connections' },
        { label: 'Active sessions', query: 'SELECT pid, usename, datname, application_name, client_addr, state, wait_event_type, wait_event, query_start FROM pg_stat_activity ORDER BY query_start NULLS LAST' },
        { label: 'Idle in transaction', query: "SELECT pid, usename, application_name, state, xact_start, query FROM pg_stat_activity WHERE state = 'idle in transaction' ORDER BY xact_start" },
      ],
      doNot: [
        'Do not raise max_connections as the first response.',
        'Do not terminate sessions until you know the owner and the query.',
        'Do not restart PostgreSQL to clear connections.',
        'Do not run VACUUM FULL or other exclusive maintenance during the incident.',
        'Do not paste production credentials or full query logs into chat.',
        'Do not disable authentication or open pg_hba to the world.',
      ],
    }),
    'locks/blocking': freezePlaybook({
      checklist: [
        { id: 'pg-lock-1', text: 'Identify blocked sessions and the blocking pid.' },
        { id: 'pg-lock-2', text: 'Read the blocking query, transaction age, and application name.' },
        { id: 'pg-lock-3', text: 'Check for idle-in-transaction blockers holding locks.' },
        { id: 'pg-lock-4', text: 'See whether a migration, vacuum, or DDL is waiting on AccessExclusiveLock.' },
        { id: 'pg-lock-5', text: 'Record pids and timestamps before any cancel decision.' },
      ],
      sql: [
        { label: 'Ungranted locks', query: 'SELECT locktype, relation::regclass AS relation, mode, granted, pid FROM pg_locks WHERE NOT granted' },
        { label: 'Blocking pairs', query: 'SELECT a.pid AS blocked_pid, a.usename AS blocked_user, a.query AS blocked_query, b.pid AS blocking_pid, b.query AS blocking_query FROM pg_stat_activity a JOIN pg_locks la ON la.pid = a.pid AND NOT la.granted JOIN pg_locks lb ON lb.locktype = la.locktype AND lb.database IS NOT DISTINCT FROM la.database AND lb.relation IS NOT DISTINCT FROM la.relation AND lb.pid <> la.pid AND lb.granted JOIN pg_stat_activity b ON b.pid = lb.pid' },
        { label: 'Long transactions', query: 'SELECT pid, usename, state, xact_start, now() - xact_start AS xact_age, query FROM pg_stat_activity WHERE xact_start IS NOT NULL ORDER BY xact_start' },
        { label: 'Lock overview', query: 'SELECT pid, locktype, mode, granted, relation::regclass AS relation FROM pg_locks ORDER BY granted, pid' },
      ],
      doNot: [
        'Do not cancel or terminate a blocker until you know the transaction owner.',
        'Do not kill autovacuum without checking wraparound risk.',
        'Do not run LOCK TABLE to inspect contention.',
        'Do not restart the instance to clear locks.',
        'Do not start a second migration while the first is blocked.',
        'Do not assume the blocked query is the root cause.',
      ],
    }),
    'high CPU': freezePlaybook({
      checklist: [
        { id: 'pg-cpu-1', text: 'Confirm CPU is on the database host, not only the application tier.' },
        { id: 'pg-cpu-2', text: 'List non-idle sessions and their runtime.' },
        { id: 'pg-cpu-3', text: 'Look for a sudden query mix change, missing index, or sequential scan storm.' },
        { id: 'pg-cpu-4', text: 'Check autovacuum, checkpoints, and replication apply if present.' },
        { id: 'pg-cpu-5', text: 'Capture a short sample of pg_stat_activity before the spike ends.' },
      ],
      sql: [
        { label: 'Non-idle sessions', query: "SELECT pid, usename, state, now() - query_start AS runtime, left(query, 200) AS query FROM pg_stat_activity WHERE state <> 'idle' ORDER BY query_start" },
        { label: 'Statement totals if available', query: 'SELECT query, calls, total_exec_time, mean_exec_time FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 20' },
        { label: 'Database stats', query: 'SELECT datname, numbackends, xact_commit, xact_rollback, blks_read, blks_hit, tup_returned, tup_fetched FROM pg_stat_database ORDER BY numbackends DESC' },
        { label: 'Checkpointer and bgwriter', query: 'SELECT * FROM pg_stat_bgwriter' },
      ],
      doNot: [
        'Do not restart PostgreSQL as the first CPU response.',
        'Do not run EXPLAIN ANALYZE on a hot production query during the spike.',
        'Do not create indexes CONCURRENTLY without checking disk and locks.',
        'Do not terminate the top CPU session until you know the owner.',
        'Do not enable broad debug logging that fills disk.',
        'Do not change shared_buffers or work_mem in a panic.',
      ],
    }),
    'disk full': freezePlaybook({
      checklist: [
        { id: 'pg-disk-1', text: 'Confirm which filesystem is full: data, WAL, logs, or temp.' },
        { id: 'pg-disk-2', text: 'Check database sizes and the largest relations.' },
        { id: 'pg-disk-3', text: 'Look for WAL accumulation from a stuck slot or replica.' },
        { id: 'pg-disk-4', text: 'Check log directory growth and leftover base backups.' },
        { id: 'pg-disk-5', text: 'Keep a read-only session open if new writes already fail.' },
      ],
      sql: [
        { label: 'Database sizes', query: 'SELECT datname, pg_database_size(datname) AS bytes FROM pg_database ORDER BY bytes DESC' },
        { label: 'Largest relations', query: "SELECT n.nspname, c.relname, pg_total_relation_size(c.oid) AS bytes FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' ORDER BY bytes DESC LIMIT 20" },
        { label: 'Replication slots', query: 'SELECT slot_name, slot_type, active, restart_lsn, wal_status FROM pg_replication_slots' },
        { label: 'WAL receiver or sender', query: 'SELECT pid, usename, application_name, client_addr, state, sync_state FROM pg_stat_replication' },
      ],
      doNot: [
        'Do not delete files under the data directory by hand.',
        'Do not drop replication slots until you know which replica needs them.',
        'Do not run VACUUM FULL on a full disk.',
        'Do not truncate WAL with OS tools.',
        'Do not restart into a full disk without a recovery plan.',
        'Do not copy large dumps onto the same full volume.',
      ],
    }),
    'replication lag': freezePlaybook({
      checklist: [
        { id: 'pg-repl-1', text: 'Confirm whether this node is primary or in recovery.' },
        { id: 'pg-repl-2', text: 'Measure replay lag and inspect sender state.' },
        { id: 'pg-repl-3', text: 'Check replica CPU, disk, and long queries that block replay.' },
        { id: 'pg-repl-4', text: 'Look for inactive slots or network errors in recent logs.' },
        { id: 'pg-repl-5', text: 'Decide whether reads can move off the lagging replica.' },
      ],
      sql: [
        { label: 'Recovery flag', query: 'SELECT pg_is_in_recovery() AS in_recovery' },
        { label: 'Replay lag', query: 'SELECT now() - pg_last_xact_replay_timestamp() AS replica_lag' },
        { label: 'Senders', query: 'SELECT pid, usename, application_name, client_addr, state, sync_state, replay_lag FROM pg_stat_replication' },
        { label: 'Slots', query: 'SELECT slot_name, slot_type, active, restart_lsn FROM pg_replication_slots' },
      ],
      doNot: [
        'Do not promote a replica without an incident commander decision.',
        'Do not pause WAL replay unless that is an approved drill step.',
        'Do not drop replication slots to force catch-up.',
        'Do not rebuild a replica during peak traffic without capacity.',
        'Do not point writes at a replica.',
        'Do not ignore a slot that retains WAL on a nearly full primary.',
      ],
    }),
  },
  MySQL: {
    'too many connections': freezePlaybook({
      checklist: [
        { id: 'my-conn-1', text: 'Confirm the Too many connections error and whether admin sessions still work.' },
        { id: 'my-conn-2', text: 'Compare Threads_connected with max_connections.' },
        { id: 'my-conn-3', text: 'Group processlist rows by user, host, and command.' },
        { id: 'my-conn-4', text: 'Check application pool settings and connection leaks.' },
        { id: 'my-conn-5', text: 'Keep one admin path available before any session action.' },
      ],
      sql: [
        { label: 'Process list', query: 'SHOW PROCESSLIST' },
        { label: 'Full process list', query: 'SHOW FULL PROCESSLIST' },
        { label: 'Threads connected', query: "SHOW GLOBAL STATUS LIKE 'Threads_connected'" },
        { label: 'Max connections', query: "SHOW VARIABLES LIKE 'max_connections'" },
        { label: 'Sessions by user', query: 'SELECT user, host, db, command, time, state FROM information_schema.processlist ORDER BY time DESC' },
      ],
      doNot: [
        'Do not raise max_connections as the first response.',
        'Do not KILL sessions until you know the owner.',
        'Do not restart MySQL to clear connections.',
        'Do not flush hosts without understanding blocked clients.',
        'Do not paste production credentials into chat.',
        'Do not disable skip_name_resolve or grants in a panic.',
      ],
    }),
    'locks/blocking': freezePlaybook({
      checklist: [
        { id: 'my-lock-1', text: 'Find waiting transactions and the blocking thread.' },
        { id: 'my-lock-2', text: 'Read InnoDB status for the latest deadlock or lock wait.' },
        { id: 'my-lock-3', text: 'Check for long-running transactions holding row locks.' },
        { id: 'my-lock-4', text: 'See whether metadata locks are blocking DDL.' },
        { id: 'my-lock-5', text: 'Record thread ids and query text before any kill.' },
      ],
      sql: [
        { label: 'InnoDB transactions', query: 'SELECT * FROM information_schema.innodb_trx' },
        { label: 'InnoDB status', query: 'SHOW ENGINE INNODB STATUS' },
        { label: 'Process list', query: 'SHOW FULL PROCESSLIST' },
        { label: 'Metadata locks if available', query: 'SELECT object_type, object_schema, object_name, lock_type, lock_status, owner_thread_id FROM performance_schema.metadata_locks' },
      ],
      doNot: [
        'Do not KILL the blocker until the transaction owner is known.',
        'Do not run LOCK TABLES to diagnose the wait.',
        'Do not restart MySQL to clear locks.',
        'Do not start overlapping DDL on the same table.',
        'Do not assume a sleeping thread is harmless if it holds a transaction.',
        'Do not change innodb_lock_wait_timeout during the incident.',
      ],
    }),
    'high CPU': freezePlaybook({
      checklist: [
        { id: 'my-cpu-1', text: 'Confirm CPU is on the MySQL host.' },
        { id: 'my-cpu-2', text: 'List running threads and long statements.' },
        { id: 'my-cpu-3', text: 'Check Threads_running and recent digest or slow-query clues.' },
        { id: 'my-cpu-4', text: 'Look for a missing index, full scan, or sudden traffic change.' },
        { id: 'my-cpu-5', text: 'Capture processlist output before the spike ends.' },
      ],
      sql: [
        { label: 'Full process list', query: 'SHOW FULL PROCESSLIST' },
        { label: 'Threads running', query: "SHOW GLOBAL STATUS LIKE 'Threads_running'" },
        { label: 'Handler counters', query: "SHOW GLOBAL STATUS LIKE 'Handler_read%'" },
        { label: 'Innodb row reads', query: "SHOW GLOBAL STATUS LIKE 'Innodb_rows_read'" },
      ],
      doNot: [
        'Do not restart MySQL as the first CPU response.',
        'Do not run EXPLAIN ANALYZE equivalents that execute heavy SQL.',
        'Do not add indexes without checking disk and metadata locks.',
        'Do not KILL the top thread until the owner is known.',
        'Do not enable the general query log on a busy primary.',
        'Do not change innodb_buffer_pool_size during the spike.',
      ],
    }),
    'disk full': freezePlaybook({
      checklist: [
        { id: 'my-disk-1', text: 'Confirm which volume is full: datadir, binlogs, redo, tmp, or logs.' },
        { id: 'my-disk-2', text: 'Measure schema and table sizes from information_schema.' },
        { id: 'my-disk-3', text: 'Check binary log retention and replica delay that pins logs.' },
        { id: 'my-disk-4', text: 'Look for leftover dumps, core files, or tmp tables.' },
        { id: 'my-disk-5', text: 'Keep an admin session if writes already fail.' },
      ],
      sql: [
        { label: 'Schema sizes', query: 'SELECT table_schema, ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) AS mb FROM information_schema.tables GROUP BY table_schema ORDER BY mb DESC' },
        { label: 'Largest tables', query: 'SELECT table_schema, table_name, ROUND((data_length + index_length) / 1024 / 1024, 2) AS mb FROM information_schema.tables ORDER BY (data_length + index_length) DESC LIMIT 20' },
        { label: 'Binary log status', query: 'SHOW BINARY LOG STATUS' },
        { label: 'Replica status', query: 'SHOW REPLICA STATUS' },
      ],
      doNot: [
        'Do not delete ibdata, redo, or binlog files by hand.',
        'Do not PURGE BINARY LOGS until replicas no longer need them.',
        'Do not OPTIMIZE TABLE on a full disk.',
        'Do not restart mysqld onto a full volume without a plan.',
        'Do not copy a dump onto the same full filesystem.',
        'Do not disable binlog to save space during an incident.',
      ],
    }),
    'replication lag': freezePlaybook({
      checklist: [
        { id: 'my-repl-1', text: 'Read replica status and seconds behind source.' },
        { id: 'my-repl-2', text: 'Check IO and SQL thread states and last error.' },
        { id: 'my-repl-3', text: 'Look for long transactions or single-threaded apply delay.' },
        { id: 'my-repl-4', text: 'Confirm replica disk and CPU headroom.' },
        { id: 'my-repl-5', text: 'Decide whether reads should leave the lagging replica.' },
      ],
      sql: [
        { label: 'Replica status', query: 'SHOW REPLICA STATUS' },
        { label: 'Legacy slave status', query: 'SHOW SLAVE STATUS' },
        { label: 'Process list', query: 'SHOW PROCESSLIST' },
        { label: 'Binary log status', query: 'SHOW BINARY LOG STATUS' },
      ],
      doNot: [
        'Do not promote a replica without an incident commander decision.',
        'Do not skip replication errors with sql_slave_skip_counter.',
        'Do not RESET REPLICA during an unexplained lag.',
        'Do not point writes at a replica.',
        'Do not rebuild a replica during peak traffic without capacity.',
        'Do not ignore a stopped SQL thread while lag grows.',
      ],
    }),
  },
};

export const DB_ENGINES = Object.freeze(['PostgreSQL', 'MySQL']);
export const DB_SYMPTOMS = Object.freeze([
  'too many connections',
  'locks/blocking',
  'high CPU',
  'disk full',
  'replication lag',
]);

export const DB_PLAYBOOKS = Object.freeze({
  PostgreSQL: Object.freeze(PLAYBOOKS.PostgreSQL),
  MySQL: Object.freeze(PLAYBOOKS.MySQL),
});

export function listShippedSql() {
  const out = [];
  for (const engine of DB_ENGINES) {
    for (const symptom of DB_SYMPTOMS) {
      for (const item of DB_PLAYBOOKS[engine][symptom].sql) {
        out.push(item.query);
      }
    }
  }
  return out;
}
