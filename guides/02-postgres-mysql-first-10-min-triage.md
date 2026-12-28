---
title: "PostgreSQL is slow or locked: the first 10 minutes of read-only checks (with a MySQL version)"
devto_tags:
  - postgresql
  - mysql
  - database
  - debugging
hashnode_tags:
  - postgresql
  - mysql
  - database
  - devops
  - sre
---

# PostgreSQL is slow or locked: the first 10 minutes of read-only checks (with a MySQL version)

The API is timing out, someone says "the database is locked", and the first instinct is to kill sessions or fail over. The first 10 minutes are better spent on read-only checks that tell you which problem you actually have.

This order follows the free MIT starter [db-incident-starter](https://github.com/a6304212002/db-incident-starter?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-db-triage_top-cta). That starter contains `first-10-minutes-card.md` and one small read-only quick-health file per engine: `sql/postgres/quick-health.sql` and `sql/mysql/quick-health.sql`. The SQL is read-only. Use a read-only role.

The starter was tested on PostgreSQL 13–17 and on MySQL 8.0 and 8.4. It does not cover MariaDB, managed services, SQL Server, Oracle, recovery from accidental deletion, or point-in-time recovery.

Examples below use synthetic names such as `app-prod-01` and `example.com`.

## Step 0: rule out causes that are not the database

If the API times out while the database looks healthy, check the application before you pick a database scenario.

Compare database active sessions and query latency with application pool wait. Also check network or DNS errors, an upstream dependency, the load balancer, and an application retry storm.

If database sessions and latency are normal and the pool is waiting, the database may not be the incident. Hand that off to the incident commander and the application team instead of changing the database.

## Match the symptom

The card maps six symptoms. The "often mistaken for" column is there so you do not treat a pool problem as a lock, or a lock as a slow query.

| Symptom | Scenario | Often mistaken for | First PostgreSQL query | First MySQL query |
| --- | --- | --- | --- | --- |
| Too many connections | S1 | Application pool saturation. Check database connection count against pool wait. | `SELECT count(*) FROM pg_stat_activity;` | `SHOW GLOBAL STATUS LIKE 'Threads_connected';` |
| Queries hang or deadlock | S2 | A slow query. Check `pg_blocking_pids` or `sys.innodb_lock_waits`. | `SELECT pid, pg_blocking_pids(pid) FROM pg_stat_activity;` | `SELECT * FROM sys.innodb_lock_waits;` |
| Latency jump | S3 | A lock wait. Check active runtime and confirm no blocker. | `SELECT pid, now() - query_start, query FROM pg_stat_activity WHERE state = 'active';` | `SELECT id, time, info FROM information_schema.processlist WHERE command <> 'Sleep';` |
| Stale replica reads | S4 | Primary slowness. Check replica lag while primary sessions look normal. | `SELECT now() - pg_last_xact_replay_timestamp();` | `SHOW REPLICA STATUS;` |
| Writes fail or disk alarm | S5 | A slow query from IO wait. Check WAL or binlog size. | `SELECT sum(size) FROM pg_ls_waldir();` | `SHOW BINARY LOGS;` |
| ALTER or CREATE INDEX waits | S6 | A DML lock wait. Check pending DDL or metadata locks. | `SELECT * FROM pg_locks WHERE NOT granted;` | `SELECT * FROM performance_schema.metadata_locks WHERE lock_status = 'PENDING';` |

Every query in that table is a read. None of them terminates a session, fails over, or deletes WAL or binlog files.

## Quick-health SQL from the starter

Run the quick-health file for your engine with a read-only role. PostgreSQL expects `pg_monitor`. MySQL expects `PROCESS`.

PostgreSQL, `sql/postgres/quick-health.sql`:

```sql
-- engine: postgres
-- min version: 13
-- privileges: pg_monitor
-- read-only: yes
SELECT count(*) AS connections,
       current_setting('max_connections')::int AS max_connections
FROM pg_stat_activity;

SELECT pid, state, now() - query_start AS runtime, left(query, 120) AS query
FROM pg_stat_activity
WHERE pid <> pg_backend_pid()
ORDER BY query_start
LIMIT 20;
```

MySQL, `sql/mysql/quick-health.sql`:

```sql
-- engine: mysql
-- min version: 8.0
-- privileges: PROCESS
-- read-only: yes
SHOW GLOBAL STATUS LIKE 'Threads_connected';
SHOW GLOBAL VARIABLES LIKE 'max_connections';

SELECT id, user, command, time, state, LEFT(info, 120) AS info
FROM information_schema.processlist
ORDER BY time DESC
LIMIT 20;
```

The second query on each engine shows a short prefix of the statement text, not a full dump. That is enough to see whether one statement has been active for a long time, without pasting a large query into the incident channel.

## How to read the first result

These shapes are synthetic. They are illustrations of what to look at, not measurements from a real system.

PostgreSQL connection check, synthetic:

```text
 connections | max_connections
-------------+-----------------
          42 |             100
```

If the connection count is not near the limit, "too many connections" may be the application pool on `app-prod-01`, not the database. Go back to step 0.

MySQL connection check, synthetic:

```text
Variable_name      Value
Threads_connected  18
```

Compare that with `max_connections` from the same quick-health file.

For a hang, the useful question is whether a session is blocked by another session. On PostgreSQL, look at `pg_blocking_pids(pid)`. On MySQL, look at `sys.innodb_lock_waits`. If nothing is blocking, a long runtime on an active query points toward S3 rather than S2.

For stale reads, check replica lag while the primary still looks normal. `SELECT now() - pg_last_xact_replay_timestamp();` is the PostgreSQL check on the card. `SHOW REPLICA STATUS;` is the MySQL check. Do not restart the primary because a replica is behind.

For writes failing or a disk alarm, look at WAL or binlog size before you delete anything: `SELECT sum(size) FROM pg_ls_waldir();` or `SHOW BINARY LOGS;`.

For `ALTER` or `CREATE INDEX` waiting, look for locks that are not granted, or metadata locks that are pending. That is a different wait from an ordinary row lock between two writes.

## What NOT to do

The starter is explicit: do not terminate sessions, fail over, or delete WAL or binlog files from this card.

- Do not `pg_terminate_backend` or `KILL` a session just because a query looks old. First see whether it is blocking others, and whether it is the cause.
- Do not fail over because latency jumped. Confirm whether the primary is actually unavailable.
- Do not delete WAL or binlog files to clear a disk alarm during the first look.
- Do not treat application pool saturation as a database lock without comparing pool wait to database sessions.
- Do not paste query text that contains customer data, passwords, or tokens into the incident channel. The quick-health queries already limit the statement text to 120 characters, and even that prefix can contain sensitive values.
- Do not use this starter for MariaDB, managed database consoles, accidental deletion, or point-in-time recovery. Those are out of scope.

## A 10-minute order

1. Step 0: is the database actually the problem?
2. Name the symptom: connections, hang, latency, stale replica, writes or disk, or waiting DDL.
3. Run the matching first query for PostgreSQL or MySQL, with a read-only role.
4. Run the quick-health file for that engine.
5. Write down what you saw, using evidence pointers rather than secrets.
6. Only after that, decide whether a change is needed. This starter does not include that change.

## Further reading

The free MIT starter is [db-incident-starter](https://github.com/a6304212002/db-incident-starter?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-db-triage_footer-cta): the first-10-minutes card and the two quick-health SQL files. If you want the fuller S1–S6 runbooks alongside Git recovery and on-call command playbooks, they are bundled in the paid [SRE Incident 3-Pack](https://grokbotuser62.gumroad.com/l/sre-incident-3-pack?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-db-triage_footer-cta). Disclosure: the paid kit linked here is my own product.
