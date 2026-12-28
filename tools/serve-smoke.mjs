#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { get } from 'node:http';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const PREFIX = '/dev-incident-tools';
const ARTIFACT_SHOTS = '/opt/cursor/artifacts/screenshots';
const LOCAL_SHOTS = join(ROOT, '..', '..', 'smoke-screenshots');

function fail(message) {
  console.error('SMOKE FAIL: ' + message);
  process.exitCode = 1;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    '/tmp/dit-smoke/node_modules/playwright',
    join(ROOT, '..', '..', 'dit-smoke', 'node_modules', 'playwright'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const require = createRequire(join(candidate, 'package.json'));
      return require('playwright');
    } catch {
      // try next
    }
  }
  throw new Error('Playwright is required as an agent-local helper and is not shipped.');
}

function loadAxeSource() {
  const candidates = [
    process.env.AXE_PATH,
    '/tmp/dit-smoke/node_modules/axe-core/axe.min.js',
    join(ROOT, '..', '..', 'dit-smoke', 'node_modules', 'axe-core', 'axe.min.js'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
  }
  throw new Error('axe-core is required as an agent-local helper and is not shipped.');
}

const SERVER_PY = `
import os, posixpath, urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.environ["SMOKE_ROOT"]
PREFIX = "/dev-incident-tools"

class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        parsed = urllib.parse.urlparse(path)
        rel = urllib.parse.unquote(parsed.path)
        if rel.startswith(PREFIX):
            rel = rel[len(PREFIX):] or "/"
        rel = posixpath.normpath(rel).lstrip("/")
        full = os.path.join(ROOT, rel)
        if os.path.isdir(full):
            index = os.path.join(full, "index.html")
            if os.path.isfile(index):
                return index
        return full

    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isfile(path):
            return SimpleHTTPRequestHandler.send_head(self)
        self.send_response(404)
        body = open(os.path.join(ROOT, "404.html"), "rb").read()
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        return None

    def log_message(self, fmt, *args):
        return

port = int(os.environ["SMOKE_PORT"])
ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
`;

function waitFor(url) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      tries += 1;
      const req = get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (tries >= 50) reject(new Error('server did not start'));
        else setTimeout(attempt, 100);
      });
    };
    attempt();
  });
}

async function main() {
  const playwright = loadPlaywright();
  const axeSource = loadAxeSource();
  const port = await freePort();
  const stage = mkdtempSync(join(tmpdir(), 'dit-smoke-'));
  const site = join(stage, 'dev-incident-tools');
  cpSync(ROOT, site, {
    recursive: true,
    filter: (src) => !src.includes('/.git') && !src.endsWith('/.git'),
  });

  const py = spawn('python3', ['-c', SERVER_PY], {
    env: { ...process.env, SMOKE_ROOT: site, SMOKE_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const origin = 'http://127.0.0.1:' + port;
  try {
    await waitFor(origin + PREFIX + '/');
    const browser = await playwright.chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext();
    const page = await context.newPage();
    const problems = [];
    const external = [];

    const expectedMissing = origin + PREFIX + '/db-triage/missing/page';
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const loc = msg.location();
      const locUrl = loc && loc.url ? loc.url : '';
      if (locUrl === expectedMissing || locUrl.endsWith('/favicon.ico')) return;
      problems.push('console: ' + msg.text());
    });
    page.on('pageerror', (err) => problems.push('pageerror: ' + err.message));
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith(origin) && !url.startsWith('data:')) external.push(url);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url() !== expectedMissing) {
        problems.push('http ' + res.status() + ' ' + res.url());
      }
    });

    async function open(path) {
      const res = await page.goto(origin + path, { waitUntil: 'networkidle' });
      return res;
    }

    await open(PREFIX + '/');
    if ((await page.locator('h1').textContent()) !== 'Developer incident mini-tools') {
      fail('home heading');
    }

    await open(PREFIX + '/git-recovery/');
    await page.check('#h-reset');
    await page.check('#p-no');
    await page.check('#o-no');
    await page.check('#u-yes');
    await page.click('button[type="submit"]');
    await page.waitForSelector('#result:not([hidden])');
    const gitText = await page.locator('#result').innerText();
    if (!gitText.includes('Back up .git before anything: cp -a .git ../git-backup')) fail('git backup warning');
    if (!gitText.includes('unrecoverable unless staged; try fsck for staged blobs')) fail('git uncommitted warning');
    if (await page.locator('#funnel').isHidden()) fail('git funnel hidden after result');

    await open(PREFIX + '/db-triage/');
    await page.check('#e-pg');
    await page.check('#s-conn');
    await page.click('button[type="submit"]');
    await page.waitForSelector('#result:not([hidden])');
    const dbText = await page.locator('#result').innerText();
    if (!dbText.includes('pg_stat_activity')) fail('db sql missing');
    await page.check('#chk-pg-conn-1');
    await page.click('#copy-md');

    await open(PREFIX + '/status-update/');
    await page.selectOption('#severity', 'SEV1');
    await page.fill('#impact', '<img src=x onerror=alert(1)>');
    await page.fill('#start', '2026-06-15T12:00');
    await page.selectOption('#status', 'investigating');
    await page.selectOption('#next', '15');
    await page.click('button[type="submit"]');
    await page.waitForSelector('#result:not([hidden])');
    const slack = await page.locator('#out-slack').textContent();
    if (!slack.includes('<img src=x onerror=alert(1)>')) fail('xss not literal');
    if ((await page.locator('img[src="x"]').count()) !== 0) fail('xss created an element');
    const bodyText = await page.locator('body').innerText();
    if (!bodyText.includes('Nothing you type is sent anywhere.')) fail('status privacy sentence');

    const missing = await page.goto(origin + PREFIX + '/db-triage/missing/page', { waitUntil: 'networkidle' });
    if (!missing) fail('missing navigation');
    const missingHtml = await page.content();
    if (!missingHtml.includes('Page not found')) fail('404 body');
    const cssHref = await page.locator('link[rel="stylesheet"]').getAttribute('href');
    const cssRes = await page.request.get(origin + cssHref);
    if (cssRes.status() !== 200) fail('404 css status ' + cssRes.status());
    const homeHref = await page.locator('main a').first().getAttribute('href');
    const homeRes = await page.request.get(origin + homeHref);
    if (homeRes.status() !== 200) fail('404 home status ' + homeRes.status());

    await open(PREFIX + '/git-recovery/');
    await context.setOffline(true);
    await page.check('#h-stash');
    await page.check('#p-yes');
    await page.check('#o-unk');
    await page.check('#u-no');
    await page.click('button[type="submit"]');
    await page.waitForSelector('#result:not([hidden])');
    const offlineText = await page.locator('#warnings').innerText();
    if (!offlineText.includes('Back up .git before anything')) fail('offline interaction');
    await context.setOffline(false);

    mkdirSync(ARTIFACT_SHOTS, { recursive: true });
    mkdirSync(LOCAL_SHOTS, { recursive: true });
    const shots = [
      ['home', PREFIX + '/'],
      ['git-recovery', PREFIX + '/git-recovery/'],
      ['db-triage', PREFIX + '/db-triage/'],
      ['status-update', PREFIX + '/status-update/'],
    ];
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: width === 320 ? 720 : 800 });
      for (const [name, path] of shots) {
        await open(path);
        const file = name + '-' + width + '.png';
        const dest = join(ARTIFACT_SHOTS, file);
        await page.screenshot({ path: dest, fullPage: true });
        cpSync(dest, join(LOCAL_SHOTS, file));
      }
    }

    const axeContext = await browser.newContext({ bypassCSP: true });
    const axePage = await axeContext.newPage();
    const axePages = [PREFIX + '/', PREFIX + '/git-recovery/', PREFIX + '/db-triage/', PREFIX + '/status-update/', PREFIX + '/privacy.html'];
    let axeSerious = 0;
    for (const path of axePages) {
      await axePage.setViewportSize({ width: 1280, height: 800 });
      await axePage.goto(origin + path, { waitUntil: 'networkidle' });
      await axePage.addScriptTag({ content: axeSource });
      const results = await axePage.evaluate(async () => {
        return await window.axe.run(document, { resultTypes: ['violations'] });
      });
      const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      if (bad.length) {
        axeSerious += bad.length;
        for (const v of bad) fail('axe ' + path + ' ' + v.id + ' ' + v.impact);
      }
      console.log('axe ' + path + ' violations=' + results.violations.length + ' serious/critical=' + bad.length);
    }

    if (problems.length) {
      for (const item of problems) fail(item);
    } else {
      console.log('console/CSP/Trusted Types errors = 0');
    }
    if (external.length) {
      for (const item of external) fail('non-localhost request ' + item);
    } else {
      console.log('non-localhost network requests = 0');
    }

    await axeContext.close();
    await browser.close();
    if (process.exitCode) {
      console.error('SMOKE FAIL');
    } else {
      console.log('SMOKE PASS');
      console.log('axe serious/critical = ' + axeSerious);
      console.log('screenshots in ' + ARTIFACT_SHOTS);
    }
  } finally {
    py.kill('SIGTERM');
    rmSync(stage, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
