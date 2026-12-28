#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

const CSP =
  'default-src \'none\'; script-src \'self\'; style-src \'self\'; img-src \'self\' data:; font-src \'none\'; connect-src \'none\'; manifest-src \'none\'; form-action \'none\'; base-uri \'none\'; object-src \'none\'; require-trusted-types-for \'script\'; trusted-types \'none\'';

const HTML_PAGES = [
  'index.html',
  'git-recovery/index.html',
  'db-triage/index.html',
  'status-update/index.html',
  'privacy.html',
  '404.html',
];

const REQUIRED_TREE = [
  'index.html',
  'git-recovery/index.html',
  'db-triage/index.html',
  'status-update/index.html',
  'assets/css/site.css',
  'assets/js/common.js',
  'assets/js/git-recovery.js',
  'assets/js/git-data.js',
  'assets/js/db-triage.js',
  'assets/js/db-data.js',
  'assets/js/status-update.js',
  'assets/img/og-home.png',
  'assets/img/og-git-recovery.png',
  'assets/img/og-db-triage.png',
  'assets/img/og-status-update.png',
  'privacy.html',
  '404.html',
  'robots.txt',
  'sitemap.xml',
  'LICENSE',
  'README.md',
  '.nojekyll',
  'tools/audit.mjs',
  'tools/serve-smoke.mjs',
];

const APPROVED_URLS = [
  'https://a6304212002.github.io/dev-incident-tools/',
  'https://a6304212002.github.io/dev-incident-tools/git-recovery/',
  'https://a6304212002.github.io/dev-incident-tools/db-triage/',
  'https://a6304212002.github.io/dev-incident-tools/status-update/',
  'https://a6304212002.github.io/dev-incident-tools/privacy.html',
  'https://a6304212002.github.io/dev-incident-tools/sitemap.xml',
  'https://a6304212002.github.io/dev-incident-tools/assets/img/og-home.png',
  'https://a6304212002.github.io/dev-incident-tools/assets/img/og-git-recovery.png',
  'https://a6304212002.github.io/dev-incident-tools/assets/img/og-db-triage.png',
  'https://a6304212002.github.io/dev-incident-tools/assets/img/og-status-update.png',
  'https://github.com/a6304212002/git-recovery-starter',
  'https://github.com/a6304212002/db-incident-starter',
  'https://github.com/a6304212002/incident-command-starter',
  'https://grokbotuser62.gumroad.com/l/git-disaster-recovery-kit',
  'https://grokbotuser62.gumroad.com/l/database-incident-runbook-kit',
  'https://grokbotuser62.gumroad.com/l/oncall-incident-command-kit',
  'https://schema.org',
  'https://github.com/' + 'a6304212002/',
  'https://' + 'a6304212002.github.io/',
  'http://www.sitemaps.org/schemas/sitemap/0.9',
];

const BANNED_SINKS = [
  'ev' + 'al(',
  'new ' + 'Function',
  'inner' + 'HTML',
  'outer' + 'HTML',
  'insertAdjacent' + 'HTML',
  'document.' + 'write',
];

const TRACKING = [
  'analy' + 'tics',
  'gt' + 'ag',
  'document.' + 'cookie',
  'local' + 'Storage.',
  'session' + 'Storage.',
  'indexed' + 'DB',
  'service' + 'Worker',
  'fet' + 'ch(',
  'XMLHttp' + 'Request',
  'send' + 'Beacon',
  'Web' + 'Socket',
];

const PRIVACY =
  "This page runs entirely in your browser. It sends no data, sets no cookies, and uses no analytics. Note: GitHub Pages (the host) may keep standard server logs; see GitHub's privacy statement.";

const failures = [];

function fail(message) {
  failures.push(message);
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function exists(rel) {
  try {
    statSync(join(ROOT, rel));
    return true;
  } catch {
    return false;
  }
}

for (const rel of REQUIRED_TREE) {
  if (!exists(rel)) fail('G01 missing ' + rel);
}
if (!exists('tests') || !statSync(join(ROOT, 'tests')).isDirectory()) fail('G01 missing tests/');

const shipped = walk(ROOT).map((full) => relative(ROOT, full).replaceAll('\\', '/'));
const allowedExtra = shipped.filter(
  (rel) => rel.startsWith('tests/') && rel.endsWith('.mjs'),
);
for (const rel of shipped) {
  if (REQUIRED_TREE.includes(rel)) continue;
  if (allowedExtra.includes(rel)) continue;
  fail('G01 unexpected file ' + rel);
}

for (const page of HTML_PAGES) {
  const html = read(page);
  const charset = html.indexOf('<meta charset="utf-8">');
  if (charset < 0) fail(page + ' missing charset');
  const after = html.slice(charset + '<meta charset="utf-8">'.length);
  const cspMatch = after.match(/^\s*<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  if (!cspMatch) fail(page + ' CSP is not the first element after charset');
  else if (cspMatch[1] !== CSP) fail(page + ' CSP content mismatch');
  if (!html.includes('<meta name="referrer" content="no-referrer">')) fail(page + ' missing referrer');
  if (html.includes('frame-ancestors')) fail(page + ' must not set frame-ancestors in meta CSP');
  if (/<script(?![^>]*type="application\/ld\+json")(?![^>]*type="module")[^>]*>/i.test(html)) {
    fail(page + ' unexpected script tag');
  }
  if (/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")/i.test(html)) {
    fail(page + ' inline script');
  }
  if (/<style[\s>]/i.test(html)) fail(page + ' inline style block');
  if (/\sstyle\s*=/.test(html)) fail(page + ' style attribute');
  if (/\son[a-z]+\s*=/.test(html)) fail(page + ' inline event handler');
  if (!html.includes('lang="en"')) fail(page + ' missing lang=en');
  if (!html.includes(PRIVACY)) fail(page + ' missing privacy notice');
  if (!html.includes('Questions or corrections: open an issue in the GitHub repository linked above.')) {
    fail(page + ' missing support line');
  }
  if (page !== '404.html' && /(?:href|src)="\/assets\//.test(html)) {
    fail(page + ' uses root-absolute asset path');
  }
  if (page === '404.html') {
    if (!html.includes('/dev-incident-tools/assets/css/site.css')) fail('404 missing prefixed CSS');
    if (!html.includes('href="/dev-incident-tools/"')) fail('404 missing prefixed home link');
  }
}

const textFiles = shipped.filter((rel) => !rel.endsWith('.png'));
for (const rel of textFiles) {
  const text = read(rel);
  for (const sink of BANNED_SINKS) {
    if (text.includes(sink)) fail(rel + ' banned sink ' + sink);
  }
  if (/setTimeout\s*\(\s*['"`]/.test(text) || /setInterval\s*\(\s*['"`]/.test(text)) {
    fail(rel + ' string timer');
  }
  const trackingHaystack = text.split(PRIVACY).join('');
  for (const token of TRACKING) {
    if (trackingHaystack.includes(token)) fail(rel + ' tracking token ' + token);
  }
  if (!rel.startsWith('tools/') && !rel.startsWith('tests/')) {
    const urls = text.match(/https?:\/\/[^\s"'<>]+/g) || [];
    for (const raw of urls) {
      const url = raw.replace(/[),.;]+$/, '');
      const ok = APPROVED_URLS.some((approved) => url === approved || url.startsWith(approved));
      if (!ok) fail(rel + ' unapproved URL ' + url);
    }
  }
  if (rel.endsWith('.html') || rel.endsWith('.js') || rel === 'README.md') {
    if (/\$\s?\d/.test(text)) fail(rel + ' G11 price-like token');
    if (text.includes('US' + 'D')) fail(rel + ' G11 currency token');
    if (/\bv\d+\.\d+/.test(text)) fail(rel + ' G11 version token');
    if (/\bversion\s+\d/.test(text)) fail(rel + ' G11 version phrase');
    if (text.includes('software' + 'Version')) fail(rel + ' G11 schema version field');
    if (/\bfree trial\b/i.test(text) || new RegExp('\\bpri' + 'ce\\b', 'i').test(text)) fail(rel + ' G11 price wording');
  }
  const g12 = new RegExp('\\b(?:T' + 'BD|TO' + 'DO|FIX' + 'ME)\\b|\\[planned\\]|\\bPLACE' + 'HOLDER\\b');
  if (g12.test(text)) {
    fail(rel + ' G12 marker');
  }
  if (new RegExp('@gm' + 'ail|@ya' + 'hoo|@hot' + 'mail|@out' + 'look', 'i').test(text)) fail(rel + ' G05 email');
  if (/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/.test(text)) fail(rel + ' G05 phone');
  if (!rel.startsWith('tools/') && !rel.startsWith('tests/')) {
    const handleHits = [...text.matchAll(new RegExp('a630' + '4212002', 'g'))];
    for (const hit of handleHits) {
      const start = Math.max(0, hit.index - 40);
      const window = text.slice(start, hit.index + 40);
      const allowed =
        window.includes('https://github.com/' + 'a6304212002/') ||
        window.includes('https://' + 'a6304212002.github.io/');
      if (!allowed) fail(rel + ' G05 handle outside approved URL');
    }
  }
}

const license = read('LICENSE');
if (!license.includes('Copyright (c) 2026 dev-incident-tools contributors')) {
  fail('G09 copyright line');
}
if (!license.startsWith('MIT License')) fail('G09 MIT header');

for (const page of HTML_PAGES) {
  const html = read(page);
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
  if (title.length > 60) fail(page + ' title length ' + title.length);
  if (desc.length > 155) fail(page + ' description length ' + desc.length);
  if (!desc.includes('runs in your browser, no data sent')) fail(page + ' description phrase');
}

function pageBytes(page) {
  const html = read(page);
  let total = Buffer.byteLength(html);
  const css = [...html.matchAll(/href="([^"]+site\.css)"/g)].map((m) => m[1]);
  const js = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]);
  const resolve = (from, spec) => {
    if (spec.startsWith('/dev-incident-tools/')) return spec.slice('/dev-incident-tools/'.length);
    const base = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
    const parts = (base + spec).split('/');
    const out = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') out.pop();
      else out.push(part);
    }
    return out.join('/');
  };
  const seen = new Set();
  const addJs = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const body = read(rel);
    total += Buffer.byteLength(body);
    for (const match of body.matchAll(/from '\.\/([^']+)'/g)) {
      addJs(rel.slice(0, rel.lastIndexOf('/') + 1) + match[1]);
    }
  };
  for (const href of css) total += Buffer.byteLength(read(resolve(page, href)));
  for (const src of js) addJs(resolve(page, src));
  return total;
}

for (const page of HTML_PAGES) {
  const bytes = pageBytes(page);
  if (bytes >= 60 * 1024) fail(page + ' G08 budget ' + bytes);
  else console.log('G08 ' + page + ' ' + bytes + ' bytes');
}

if (failures.length) {
  console.error('AUDIT FAIL');
  for (const item of failures) console.error('- ' + item);
  process.exit(1);
}

console.log('AUDIT PASS');
console.log('CSP identical on ' + HTML_PAGES.length + ' pages');
console.log('Approved origins only');
console.log('Banned sinks = 0');
