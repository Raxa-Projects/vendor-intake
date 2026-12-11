// Browser test of the built file in demo mode (browser private storage, no folder picker).
// Run: node build.mjs && node tests/e2e.mjs
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const html = readFileSync(new URL('../dist/vendor-intake.html', import.meta.url));
const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

let browser;
try { browser = await chromium.launch(); }
catch { browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }); }

const errors = [];
let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log('ok  ' + name); }

try {
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => { if (!r.url().startsWith(url)) errors.push('Unexpected network request: ' + r.url()); });

  await step('start screen offers folder and demo', async () => {
    await page.goto(url);
    await page.getByRole('button', { name: 'Try the demo' }).waitFor();
    assert.equal(await page.locator('#app').evaluate(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim() === 'null')), false);
  });

  await step('first-time setup validates and creates the records folder', async () => {
    await page.getByRole('button', { name: 'Try the demo' }).click();
    await page.getByRole('button', { name: 'Create records folder' }).click();
    await page.locator('.banner.bad').filter({ hasText: 'Enter the company name' }).waitFor();
    await page.fill('#company', 'Sample Facilities Co');
    await page.fill('#state', 'ca');
    await page.fill('#me-name', 'Pat Example');
    await page.fill('#me-title', 'Risk Manager');
    assert.equal(await page.isChecked('#fmcsa'), false, 'FMCSA lookups off by default');
    assert.equal(await page.isChecked('#track-all'), false, 'Track all policies off by default');
    await page.getByRole('button', { name: 'Create records folder' }).click();
    await page.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
    const tree = await page.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Vendor Records (demo)');
      const names = []; for await (const [n] of root.entries()) names.push(n);
      const s = JSON.parse(await (await (await root.getFileHandle('settings.json')).getFile()).text());
      return { names: names.sort(), state: s.company.state };
    });
    for (const n of ['1 New', '2 In Progress', '3 Failed', '4 Complete', '_locks', 'agreements', 'invites', 'rules', 'settings.json'])
      assert.ok(tree.names.includes(n), n);
    assert.equal(tree.state, 'CA');
  });

  await step('requirements show the notice, samples, sources and scores', async () => {
    await page.getByText('They are not insurance or legal advice').waitFor();
    assert.equal(await page.locator('#app').evaluate(el => el.innerText.trim().startsWith('null')), false, 'no stray null text');
    assert.equal(await page.inputValue('#t-cgl-each-occurrence'), '$1M');
    assert.ok(await page.locator('#editor .src a', { hasText: 'IU' }).count() > 0);
    await page.locator('#editor .score', { hasText: '7/10 Good' }).first().waitFor();
  });

  await step('home shows invites locked until requirements are decided', async () => {
    await page.click('nav button[data-view=home]');
    await page.locator('[data-gate=service-provider] .banner.warn', { hasText: 'Invites locked' }).waitFor();
    await page.locator('[data-gate=service-provider] button').click();
  });

  await step('accept Tier 1 samples as is saves version 1', async () => {
    await page.click('[data-group=service-provider-tier-1]');
    assert.equal(await page.textContent('#accept'), 'Accept samples as is');
    await page.click('#accept');
    await page.locator('.banner.ok', { hasText: 'Saved as version 1' }).waitFor();
    await page.locator('[data-group=service-provider-tier-1] .chip', { hasText: 'Accepted' }).waitFor();
  });

  await step('minimum above target blocks saving', async () => {
    await page.click('[data-group=service-provider-tier-2]');
    await page.fill('#m-cgl-each-occurrence', '3M'); await page.press('#m-cgl-each-occurrence', 'Tab');
    await page.locator('#problems', { hasText: 'minimum accepted is higher than the target' }).waitFor();
    assert.equal(await page.isDisabled('#accept'), true);
  });

  await step("edit Tier 2: Daniel's umbrella ask, $5M target and $1M minimum, saves as Edited", async () => {
    await page.fill('#m-cgl-each-occurrence', '1M'); await page.press('#m-cgl-each-occurrence', 'Tab');
    await page.selectOption('#req-umbrella', 'always');
    await page.fill('#t-umbrella-each-occurrence', '5M'); await page.press('#t-umbrella-each-occurrence', 'Tab');
    assert.equal(await page.inputValue('#m-umbrella-each-occurrence'), '$5M', 'minimum follows target by default');
    await page.fill('#m-umbrella-each-occurrence', '1m'); await page.press('#m-umbrella-each-occurrence', 'Tab');
    assert.equal(await page.textContent('#accept'), 'Save edits');
    await page.click('#accept');
    await page.locator('.banner.ok', { hasText: 'Saved as version 2' }).waitFor();
    await page.locator('[data-group=service-provider-tier-2] .chip', { hasText: 'Edited' }).waitFor();
    const umb = await page.evaluate(async () => {
      const d = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Vendor Records (demo)'))
        .getDirectoryHandle('rules')).getDirectoryHandle('insurance-requirements');
      const v = JSON.parse(await (await (await d.getFileHandle('v0002.json')).getFile()).text());
      const g = v.groups.find(x => x.id === 'service-provider-tier-2');
      return { lim: g.lines.find(l => l.id === 'umbrella').limits[0], who: g.decidedBy.name, prev: v.previousVersion };
    });
    assert.equal(umb.lim.target, 5000000); assert.equal(umb.lim.minimum, 1000000);
    assert.equal(umb.who, 'Pat Example'); assert.equal(umb.prev, 1);
  });

  await step('not required needs a reason, then Tier 3 unlocks service provider invites', async () => {
    await page.click('[data-group=service-provider-tier-3]');
    await page.click('#not-required');
    await page.locator('.banner.bad', { hasText: 'Give a reason' }).waitFor();
    await page.fill('#dec-reason', 'We do not hire high-hazard contractors.');
    await page.click('#not-required');
    await page.locator('.banner.ok', { hasText: 'Invites unlocked for service providers' }).waitFor();
    await page.click('nav button[data-view=home]');
    await page.locator('[data-gate=service-provider] .banner.ok', { hasText: 'Invites unlocked' }).waitFor();
    await page.locator('[data-gate=motor-carrier] .banner.warn', { hasText: 'Invites locked' }).waitFor();
  });

  await step('carrier "company sets" lines must be filled or marked not required', async () => {
    await page.locator('[data-gate=motor-carrier] button').click();
    await page.locator('#problems', { hasText: 'Pollution liability' }).waitFor();
    assert.equal(await page.isDisabled('#accept'), true);
    await page.selectOption('#req-pollution', 'not-required');
    assert.equal(await page.isDisabled('#accept'), false);
  });

  await step('reload reopens the same records and keeps decisions', async () => {
    page.once('dialog', d => d.accept());
    await page.goto(url + '?demo');
    await page.locator('h1', { hasText: 'Sample Facilities Co' }).waitFor();
    await page.locator('[data-gate=service-provider] .banner.ok').waitFor();
  });

  await step('settings save to settings.json', async () => {
    await page.click('nav button[data-view=settings]');
    await page.check('#s-second');
    await page.click('#save-settings');
    await page.locator('.banner.ok', { hasText: 'Settings saved' }).waitFor();
  });

  await step('page fits a laptop screen without sideways scrolling', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.click('nav button[data-view=requirements]');
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(over, false);
  });

  assert.deepEqual(errors, [], 'no page errors or network requests');
  console.log(`\n${passed} browser checks passed`);
} catch (e) {
  console.error('FAIL', e.message, errors.length ? '\nPage errors: ' + errors.join('\n') : '');
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
