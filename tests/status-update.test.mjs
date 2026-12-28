import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  looksSensitive,
  render,
  resolveLocalTime,
  truncateImpact,
} from '../assets/js/status-update.js';

function base(overrides = {}) {
  return {
    severity: 'SEV2',
    impact: 'Checkout latency is elevated for EU users.',
    startLocal: '2026-06-15T12:00',
    timeZone: 'UTC',
    status: 'investigating',
    nextUpdate: '30',
    ...overrides,
  };
}

describe('status update renderer', () => {
  it('renders slack, status page, and exec drafts', () => {
    const out = render(base());
    assert.ok(out.slack.includes('SEV2'));
    assert.ok(out.statusPage.includes('investigating'));
    assert.ok(out.exec.includes('Checkout latency'));
    assert.ok(out.resolved.utcDisplay.includes('UTC') || out.resolved.utcDisplay.length > 0);
  });

  it('truncates impact to 500 characters before rendering', () => {
    const long = 'x'.repeat(800);
    assert.equal(truncateImpact(long).length, 500);
    const out = render(base({ impact: long }));
    assert.equal(out.slack.includes('x'.repeat(501)), false);
    assert.ok(out.slack.includes('x'.repeat(500)));
  });

  it('strips control characters', () => {
    const out = render(base({ impact: 'Hello\u0007 world' }));
    assert.ok(out.slack.includes('Hello world'));
    assert.equal(out.slack.includes('\u0007'), false);
  });

  it('renders XSS payloads as literal text', () => {
    const payload = '<img src=x onerror=alert(1)>';
    const out = render(base({ impact: payload }));
    assert.ok(out.slack.includes(payload));
    assert.ok(out.statusPage.includes(payload));
    assert.ok(out.exec.includes(payload));
  });

  it('warns on email, IP, or token-like impact without blocking', () => {
    assert.equal(looksSensitive('write to ops@example.com'), true);
    assert.equal(looksSensitive('host 203.0.113.10 is down'), true);
    assert.equal(looksSensitive('token ghp_abcdefghijklmnopqrstuv'), true);
    const out = render(base({ impact: 'Pager to ops@example.com' }));
    assert.ok(out.warning.length > 0);
    assert.ok(out.slack.includes('Pager to ops@example.com'));
  });

  it('defaults to UTC and never shifts UTC across DST dates', () => {
    const spring = resolveLocalTime('2026-03-08T02:30', 'UTC');
    const fall = resolveLocalTime('2026-11-01T01:30', 'UTC');
    assert.equal(spring.ok, true);
    assert.equal(fall.ok, true);
    assert.equal(new Date(spring.utcMs).toISOString(), '2026-03-08T02:30:00.000Z');
    assert.equal(new Date(fall.utcMs).toISOString(), '2026-11-01T01:30:00.000Z');
    const rendered = render(base({ startLocal: '2026-03-08T02:30', timeZone: 'UTC' }));
    assert.equal(rendered.resolved.timeZone, 'UTC');
    assert.equal(new Date(rendered.resolved.utcMs).toISOString(), '2026-03-08T02:30:00.000Z');
  });

  it('handles America/New_York spring-forward gap and fall-back overlap', () => {
    const gap = resolveLocalTime('2026-03-08T02:30', 'America/New_York');
    assert.equal(gap.gap, true);
    assert.equal(gap.ok, false);

    const before = resolveLocalTime('2026-03-08T01:30', 'America/New_York');
    assert.equal(before.ok, true);
    assert.equal(new Date(before.utcMs).toISOString(), '2026-03-08T06:30:00.000Z');

    const after = resolveLocalTime('2026-03-08T03:30', 'America/New_York');
    assert.equal(after.ok, true);
    assert.equal(new Date(after.utcMs).toISOString(), '2026-03-08T07:30:00.000Z');

    const overlap = resolveLocalTime('2026-11-01T01:30', 'America/New_York');
    assert.equal(overlap.ok, true);
    assert.equal(overlap.overlap, true);
    assert.equal(new Date(overlap.utcMs).toISOString(), '2026-11-01T05:30:00.000Z');
  });

  it('handles Europe/London spring-forward gap and fall-back overlap', () => {
    const gap = resolveLocalTime('2026-03-29T01:30', 'Europe/London');
    assert.equal(gap.gap, true);
    assert.equal(gap.ok, false);

    const before = resolveLocalTime('2026-03-29T00:30', 'Europe/London');
    assert.equal(before.ok, true);
    assert.equal(new Date(before.utcMs).toISOString(), '2026-03-29T00:30:00.000Z');

    const after = resolveLocalTime('2026-03-29T02:30', 'Europe/London');
    assert.equal(after.ok, true);
    assert.equal(new Date(after.utcMs).toISOString(), '2026-03-29T01:30:00.000Z');

    const overlap = resolveLocalTime('2026-10-25T01:30', 'Europe/London');
    assert.equal(overlap.ok, true);
    assert.equal(overlap.overlap, true);
    assert.equal(new Date(overlap.utcMs).toISOString(), '2026-10-25T00:30:00.000Z');
  });

  it('finishes 10000-character pathological scans in under 50 ms', () => {
    const samples = [
      'a'.repeat(10000),
      ('a@').repeat(5000),
      ('1.').repeat(5000),
      ('A').repeat(10000),
      ('<img src=x onerror=alert(1)>').repeat(300).slice(0, 10000),
    ];
    for (const sample of samples) {
      const start = performance.now();
      looksSensitive(sample);
      render(base({ impact: sample }));
      const elapsed = performance.now() - start;
      assert.ok(elapsed < 50, 'elapsed ' + elapsed + ' for sample length ' + sample.length);
    }
  });
});
