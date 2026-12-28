import { DB_ENGINES, DB_PLAYBOOKS, DB_SYMPTOMS } from './db-data.js';
import { clearNode, copyText, el, hideFunnel, qs, selectedRadio, setHint, showFunnel } from './common.js';

const ENGINE_SET = new Set(DB_ENGINES);
const SYMPTOM_SET = new Set(DB_SYMPTOMS);

const KEYWORD_DENY =
  /\b(?:INSERT|UPDATE|DELETE|MERGE|UPSERT|REPLACE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE|VACUUM|ANALYZE|REINDEX|CLUSTER|COPY|CALL|DO|EXECUTE|PREPARE|DEALLOCATE|LOCK|RESET|DISCARD|LISTEN|NOTIFY|UNLISTEN|LOAD|SECURITY|REFRESH|COMMENT|IMPORT|HANDLER|KILL|SHUTDOWN|INSTALL|UNINSTALL|SET)\b/i;
const INTO_FILE_DENY = /\bINTO\s+(?:OUTFILE|DUMPFILE)\b/i;
const FOR_LOCK_DENY = /\bFOR\s+(?:UPDATE|SHARE|NO\s+KEY\s+UPDATE|KEY\s+SHARE)\b/i;
const PG_STAT_RESET_DENY = /\bPG_STAT_\w*RESET\w*\b/i;
const START_ALLOW = /^(?:SELECT|SHOW|WITH|EXPLAIN)\b/i;
const EXPLAIN_START = /^EXPLAIN\b/i;
const ANALYZE_WORD = /\bANALYZE\b/i;
const FUNCTION_DENY =
  /\b(?:pg_reload_conf|set_config|pg_terminate_backend|pg_cancel_backend|pg_advisory_lock\w*|pg_advisory_xact_lock\w*|pg_rotate_logfile|pg_switch_wal|pg_switch_xlog|pg_create_restore_point|pg_promote|pg_wal_replay_pause|pg_wal_replay_resume|pg_drop_replication_slot|pg_create_physical_replication_slot|pg_create_logical_replication_slot|pg_replication_slot_advance|pg_logical_emit_message|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|lo_\w+|dblink\w*|query_to_xml\w*|nextval|setval|pg_sleep\w*|sleep|get_lock|release_lock|release_all_locks|load_file|benchmark)\s*\(/i;

function stripComments(sql) {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const n = sql[i + 1];
    if (c === "'") {
      out += c;
      i += 1;
      while (i < sql.length) {
        out += sql[i];
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += sql[i + 1];
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (c === '-' && n === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') i += 1;
      out += ' ';
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i + 1 < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i += 2;
      out += ' ';
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

function collapseWs(sql) {
  return sql.replace(/\s+/g, ' ').trim();
}

function blankSingleQuoted(sql) {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    if (sql[i] !== "'") {
      out += sql[i];
      i += 1;
      continue;
    }
    out += "''";
    i += 1;
    while (i < sql.length) {
      if (sql[i] === "'" && sql[i + 1] === "'") {
        i += 2;
        continue;
      }
      if (sql[i] === "'") {
        i += 1;
        break;
      }
      i += 1;
    }
  }
  return out;
}

function hasDollarQuote(sql) {
  let i = 0;
  while (i < sql.length) {
    if (sql[i] === "'") {
      i += 1;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (sql[i] === '$') {
      if (sql[i + 1] === '$') return true;
      let j = i + 1;
      const first = sql[j];
      if (first && ((first >= 'A' && first <= 'Z') || (first >= 'a' && first <= 'z') || first === '_')) {
        j += 1;
        while (j < sql.length) {
          const ch = sql[j];
          const ok =
            (ch >= 'A' && ch <= 'Z') ||
            (ch >= 'a' && ch <= 'z') ||
            (ch >= '0' && ch <= '9') ||
            ch === '_';
          if (!ok) break;
          j += 1;
        }
        if (sql[j] === '$') return true;
      }
    }
    i += 1;
  }
  return false;
}

export function isReadOnlySql(query) {
  if (typeof query !== 'string') return false;

  let statement = collapseWs(stripComments(query));
  if (!statement) return false;

  if (statement.endsWith(';')) {
    statement = statement.slice(0, -1).trim();
    if (!statement) return false;
  }
  if (statement.includes(';')) return false;

  if (!START_ALLOW.test(statement)) return false;
  if (EXPLAIN_START.test(statement) && ANALYZE_WORD.test(statement)) return false;

  if (hasDollarQuote(statement)) return false;

  const scanned = blankSingleQuoted(statement);
  if (KEYWORD_DENY.test(scanned)) return false;
  if (INTO_FILE_DENY.test(scanned)) return false;
  if (FOR_LOCK_DENY.test(scanned)) return false;
  if (PG_STAT_RESET_DENY.test(scanned)) return false;
  if (FUNCTION_DENY.test(scanned)) return false;
  return true;
}

export function triage(engine, symptom) {
  if (!ENGINE_SET.has(engine) || !SYMPTOM_SET.has(symptom)) return null;
  const book = DB_PLAYBOOKS[engine][symptom];
  return {
    checklist: book.checklist.map((item) => ({ id: item.id, text: item.text })),
    sql: book.sql.map((item) => ({ label: item.label, query: item.query })),
    doNot: [...book.doNot],
  };
}

function markdownFor(engine, symptom, result, checked) {
  const lines = [
    '# ' + engine + ' first-10-minutes triage: ' + symptom,
    '',
    '## Checklist',
  ];
  for (const item of result.checklist) {
    const mark = checked.has(item.id) ? 'x' : ' ';
    lines.push('- [' + mark + '] ' + item.text);
  }
  lines.push('', '## Read-only SQL');
  for (const item of result.sql) {
    lines.push('', '### ' + item.label, '', '```sql', item.query, '```');
  }
  lines.push('', '## Do not');
  for (const item of result.doNot) lines.push('- ' + item);
  return lines.join('\n');
}

function boot() {
  const form = qs('db-form');
  if (!form) return;
  const hint = qs('hint');
  const panel = qs('result');
  const checked = new Set();
  let current = null;
  let currentEngine = '';
  let currentSymptom = '';

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const engine = selectedRadio('engine');
    const symptom = selectedRadio('symptom');
    const result = triage(engine, symptom);
    if (!result) {
      current = null;
      panel.hidden = true;
      hideFunnel(qs('funnel'));
      setHint(hint, 'Choose an engine and a symptom to see the first-10-minutes checklist.');
      return;
    }
    for (const item of result.sql) {
      if (!isReadOnlySql(item.query)) {
        current = null;
        panel.hidden = true;
        setHint(hint, 'A shipped query failed the read-only check and was withheld.');
        return;
      }
    }
    setHint(hint, '');
    current = result;
    currentEngine = engine;
    currentSymptom = symptom;
    checked.clear();

    qs('result-title').textContent = engine + ' — ' + symptom;
    const list = qs('checklist');
    clearNode(list);
    for (const item of result.checklist) {
      const id = 'chk-' + item.id;
      const row = el('li');
      const input = el('input', { type: 'checkbox', id });
      input.addEventListener('change', () => {
        if (input.checked) checked.add(item.id);
        else checked.delete(item.id);
      });
      const label = el('label', { htmlFor: id, text: item.text });
      row.appendChild(input);
      row.appendChild(label);
      list.appendChild(row);
    }

    const sqlList = qs('sql-list');
    clearNode(sqlList);
    for (const item of result.sql) {
      const wrap = el('div', { className: 'sql-block' });
      wrap.appendChild(el('h3', { text: item.label }));
      wrap.appendChild(el('pre', { text: item.query }));
      sqlList.appendChild(wrap);
    }

    const doNot = qs('donot');
    clearNode(doNot);
    for (const item of result.doNot) {
      doNot.appendChild(el('li', { text: item }));
    }

    qs('md-fallback').hidden = true;
    qs('copy-status').textContent = '';
    panel.hidden = false;
    showFunnel(qs('funnel'));
  });

  qs('copy-md').addEventListener('click', async () => {
    if (!current) return;
    const md = markdownFor(currentEngine, currentSymptom, current, checked);
    const fallback = qs('md-fallback');
    fallback.textContent = md;
    fallback.hidden = false;
    const status = await copyText(md, fallback);
    qs('copy-status').textContent =
      status === 'copied' ? 'Copied Markdown.' : 'Clipboard unavailable. The Markdown is selected.';
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
