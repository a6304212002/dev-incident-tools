import { copyText, qs, setHint } from './common.js';

export const TIME_ZONES = Object.freeze([
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Africa/Johannesburg',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland',
]);

const SEVERITIES = new Set(['SEV1', 'SEV2', 'SEV3', 'SEV4']);
const STATUSES = new Set(['investigating', 'identified', 'monitoring', 'resolved']);
const NEXT_UPDATES = new Set(['15', '30', '60']);
const ZONE_SET = new Set(TIME_ZONES);

const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}/;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
const TOKEN_RE =
  /\b(?:ghp|gho|ghu|ghs|ghr|github_pat|sk_live|sk_test|xox[baprs]|AKIA)[-_A-Za-z0-9]{8,128}\b|\b[A-Fa-f0-9]{32,128}\b/;

export function stripControls(value) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

export function truncateImpact(value) {
  return stripControls(value).slice(0, 500);
}

export function looksSensitive(value) {
  const sample = truncateImpact(value);
  return EMAIL_RE.test(sample) || IPV4_RE.test(sample) || TOKEN_RE.test(sample);
}

function partsInZone(ms, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const map = {};
  for (const part of fmt.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour === '24' ? '0' : map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

function sameWall(parts, year, month, day, hour, minute) {
  return (
    parts.year === year &&
    parts.month === month &&
    parts.day === day &&
    parts.hour === hour &&
    parts.minute === minute
  );
}

function findMatchingInstant(year, month, day, hour, minute, timeZone) {
  const wanted = Date.UTC(year, month - 1, day, hour, minute, 0);
  let t = wanted;
  for (let i = 0; i < 6; i += 1) {
    const parts = partsInZone(t, timeZone);
    const got = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const delta = wanted - got;
    if (delta === 0) break;
    t += delta;
  }
  const matches = [];
  for (const candidate of [t - 3600000, t, t + 3600000, t - 7200000, t + 7200000]) {
    if (sameWall(partsInZone(candidate, timeZone), year, month, day, hour, minute)) {
      matches.push(candidate);
    }
  }
  matches.sort((a, b) => a - b);
  const unique = [...new Set(matches)];
  return unique;
}

export function resolveLocalTime(localValue, timeZone) {
  const zone = ZONE_SET.has(timeZone) ? timeZone : 'UTC';
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(localValue || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const instants = findMatchingInstant(year, month, day, hour, minute, zone);
  if (instants.length === 0) {
    return {
      ok: false,
      gap: true,
      overlap: false,
      timeZone: zone,
      utcMs: null,
      zonedDisplay: '',
      utcDisplay: '',
    };
  }
  const utcMs = instants[0];
  return {
    ok: true,
    gap: false,
    overlap: instants.length > 1,
    timeZone: zone,
    utcMs,
    zonedDisplay: formatInZone(utcMs, zone),
    utcDisplay: formatInZone(utcMs, 'UTC'),
  };
}

export function formatInZone(ms, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).format(new Date(ms));
}

function nextUpdateLabel(mins) {
  return mins + ' min';
}

export function render(input) {
  if (!input || typeof input !== 'object') return null;
  const severity = String(input.severity || '');
  const status = String(input.status || '');
  const nextUpdate = String(input.nextUpdate || '');
  const timeZone = ZONE_SET.has(input.timeZone) ? input.timeZone : 'UTC';
  const impact = truncateImpact(input.impact || '');
  const resolved = resolveLocalTime(input.startLocal, timeZone);
  if (!SEVERITIES.has(severity) || !STATUSES.has(status) || !NEXT_UPDATES.has(nextUpdate) || !impact || !resolved) {
    return null;
  }
  if (!resolved.ok) {
    return {
      error: 'That local time does not exist in the chosen zone because of a clock change. Pick a nearby valid time.',
      warning: looksSensitive(impact)
        ? 'The impact text looks like it may contain an email, IP address, or token. Remove secrets before sharing.'
        : '',
      slack: '',
      statusPage: '',
      exec: '',
      resolved,
    };
  }

  const warning = looksSensitive(impact)
    ? 'The impact text looks like it may contain an email, IP address, or token. Remove secrets before sharing.'
    : '';
  const overlapNote = resolved.overlap
    ? ' This local time occurs twice because clocks moved back; the earlier instant is used.'
    : '';
  const startLine = resolved.zonedDisplay + ' (' + resolved.utcDisplay + ')' + overlapNote;
  const nextLine = nextUpdateLabel(nextUpdate);

  const slack = [
    '*' + severity + ' | ' + status + '*',
    'Impact: ' + impact,
    'Started: ' + startLine,
    'Next update: ' + nextLine,
  ].join('\n');

  const statusPage = [
    severity + ' — ' + status,
    impact,
    'Started: ' + startLine,
    'We will post the next update in ' + nextLine + '.',
  ].join('\n');

  const exec = [
    severity + ' incident is ' + status + '.',
    'Customer or user impact: ' + impact,
    'Start: ' + startLine,
    'Next update in ' + nextLine + '.',
  ].join('\n');

  return { slack, statusPage, exec, warning, resolved, error: '' };
}

function fillZones(select) {
  for (const zone of TIME_ZONES) {
    const option = document.createElement('option');
    option.value = zone;
    option.textContent = zone;
    if (zone === 'UTC') option.selected = true;
    select.appendChild(option);
  }
}

function boot() {
  const form = qs('status-form');
  if (!form) return;
  fillZones(qs('timezone'));
  const hint = qs('hint');
  const warn = qs('warn');
  const panel = qs('result');

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const impactField = qs('impact');
    if (impactField.value.length > 500) {
      impactField.value = impactField.value.slice(0, 500);
    }
    const output = render({
      severity: qs('severity').value,
      impact: impactField.value,
      startLocal: qs('start').value,
      timeZone: qs('timezone').value || 'UTC',
      status: qs('status').value,
      nextUpdate: qs('next').value,
    });
    if (!output) {
      panel.hidden = true;
      qs('funnel').hidden = true;
      setHint(hint, 'Fill severity, impact, start time, status, and next update to generate drafts.');
      warn.hidden = true;
      return;
    }
    if (output.error) {
      panel.hidden = true;
      qs('funnel').hidden = true;
      setHint(hint, output.error);
      warn.hidden = !output.warning;
      warn.textContent = output.warning || '';
      return;
    }
    setHint(hint, '');
    warn.hidden = !output.warning;
    warn.textContent = output.warning || '';
    qs('out-slack').textContent = output.slack;
    qs('out-status').textContent = output.statusPage;
    qs('out-exec').textContent = output.exec;
    qs('time-readout').textContent =
      'Chosen zone: ' + output.resolved.zonedDisplay + '. UTC equivalent: ' + output.resolved.utcDisplay + '.';
    panel.hidden = false;
    qs('funnel').hidden = false;
  });

  async function copyFrom(preId, statusId) {
    const pre = qs(preId);
    const status = await copyText(pre.textContent, pre);
    qs(statusId).textContent =
      status === 'copied' ? 'Copied.' : 'Clipboard unavailable. The text is selected.';
  }

  qs('copy-slack').addEventListener('click', () => copyFrom('out-slack', 'copy-slack-status'));
  qs('copy-statuspage').addEventListener('click', () => copyFrom('out-status', 'copy-status-status'));
  qs('copy-exec').addEventListener('click', () => copyFrom('out-exec', 'copy-exec-status'));
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
