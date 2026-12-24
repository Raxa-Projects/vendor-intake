// Retake the README pictures from the demo. Every name and number in them is made up.
// Run: npm run screenshots   (builds dist/ first, then writes assets/*.png and assets/features/*.png)
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'assets');
mkdirSync(join(out, 'features'), { recursive: true });

const files = {
  '/': ['dist/vendor-intake.html', 'text/html'],
  '/form.html': ['dist/vendor-form-sample.html', 'text/html'],
};
const server = createServer((req, res) => {
  const f = files[new URL(req.url, 'http://x').pathname];
  if (!f) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': f[1] + '; charset=utf-8' });
  res.end(readFileSync(join(root, f[0])));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const launch = async () => { try { return await chromium.launch(); } catch { return chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }); } };
const browser = await launch();
const shots = [];
const save = async (target, name) => { await target.screenshot({ path: join(out, name + '.png') }); shots.push(name); };

try {
  /* Reviewer app, demo records, five sample vendors. */
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, timezoneId: 'UTC' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  const p = await ctx.newPage();
  await p.goto(url + '?demo');
  await p.fill('#company', 'Sample Manufacturing Co');
  await p.fill('#me-name', 'Jane Doe');
  await p.fill('#me-title', 'Office Manager');
  await p.click('#create');
  await p.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
  await p.addStyleTag({ content: '.top { position: static !important; } :focus, :focus-visible { outline: none !important; }' });
  await p.click('[data-group=service-provider-tier-2]');
  await p.locator('#accept').waitFor();
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await save(p, 'features/requirements');
  /* Accept the samples so invites unlock, the way a company would after reading them. */
  for (const g of ['service-provider-tier-1', 'service-provider-tier-2', 'service-provider-tier-3', 'broker-forwarder', 'motor-carrier']) {
    await p.click('[data-group=' + g + ']');
    if (g === 'motor-carrier') await p.selectOption('#req-pollution', 'not-required');
    const ok = await p.click('#accept', { timeout: 4000 }).then(() => true, () => false);
    if (!ok) { console.log('skip ' + g + ': ' + (await p.locator('#problems').innerText().catch(() => '')).slice(0, 200)); continue; }
    await p.locator('[data-group=' + g + '] .chip', { hasText: /Accepted|Edited/ }).waitFor();
  }

  await p.click('nav button[data-view=home]');
  await p.click('#seed');
  await p.locator('.banner.ok', { hasText: 'five made-up vendors' }).waitFor();
  await p.evaluate(() => document.querySelectorAll('.banner.ok').forEach(b => b.remove()));
  await save(p, 'home');

  /* Picking a tier on the invite screen. */
  await p.click('nav button[data-view=invite]');
  await p.locator('#inv-tier-note').waitFor();
  await p.selectOption('#inv-group', 'service-provider-tier-2');
  await p.click('#inv-tier-compare summary');
  await save(p.locator('#inv-tier'), 'features/tiers');

  /* A vendor with a bank change: What's missing and the callback card. */
  await p.click('nav button[data-view=home]');
  await p.locator('[data-vendor=V-0001] button').first().click();
  await p.locator('#gaps').waitFor();
  await p.evaluate(() => window.scrollTo(0, 0));
  await save(p, 'features/vendor-screen');
  await save(p.locator('#bank-card'), 'features/bank-change');

  /* The high-hazard sample vendor: COI check, checklist, decision. */
  await p.click('nav button[data-view=home]');
  await p.click('[data-tab="2 In Progress"]');
  await p.locator('[data-vendor=V-0005] button').first().click();
  await p.locator('#review-checklist').waitFor();
  await save(p.locator('#review-checklist'), 'features/checklist');
  await save(p.locator('#coi-card'), 'features/coi-check');
  await p.click('#go-decision');
  await p.locator('h1', { hasText: 'Decision for V-0005' }).waitFor();
  await p.check('#dec-approve-exception');
  await p.locator('#dec-route li').first().waitFor();
  await p.fill('#ex-reason', 'Only licensed electrician the site can get this month.');
  await p.fill('#ex-conditions', 'New COI with $4M aggregate within 60 days.');
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await save(p.locator('h1', { hasText: 'Decision for V-0005' }).locator('xpath=ancestor::*[contains(@class,"card")][1]'), 'features/decision');

  /* Reviewer help with the sample certificate. */
  await p.click('nav button[data-view=help]');
  await p.getByRole('button', { name: 'Sample certificate', exact: true }).click();
  await p.waitForTimeout(300);
  await save(p, 'features/reviewer-help');
  await ctx.close();

  /* The vendor side on a phone. */
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await phone.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  const f = await phone.newPage();
  await f.goto(url + 'form.html');
  await f.locator('h1').first().waitFor();
  await save(f, 'features/vendor-form-phone');
  await f.click('#help-btn');
  await f.locator('dialog#help[open]').waitFor();
  await f.click('#help-sample');
  await f.locator('#help-title', { hasText: 'Sample certificate' }).waitFor();
  await save(f, 'features/vendor-sample-certificate');
  await phone.close();

  /* Banner, drawn from tools/banner.html around the decision screen. */
  const b = await browser.newContext({ viewport: { width: 1280, height: 440 }, deviceScaleFactor: 2 });
  const bp = await b.newPage();
  await bp.goto(pathToFileURL(join(root, 'tools', 'banner.html')).href);
  await bp.waitForLoadState('load');
  await bp.screenshot({ path: join(out, 'banner.png'), omitBackground: true });
  shots.push('banner');
  await b.close();

  console.log('Saved ' + shots.length + ' pictures to assets/: ' + shots.join(', '));
} finally {
  await browser.close();
  server.close();
}
